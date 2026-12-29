/**
 * 取件码通知中继（relay）
 *
 * 手机端（PickupCodeGrabber 的本地 SQLite）→ POST /api/ingest
 * 网页端 ← GET /api/stream（SSE 实时推送）
 *
 * 零依赖，Node 18+。
 * 环境变量：
 *   RELAY_TOKEN        必填，写入 token
 *   PORT               默认 8787
 *   DATA_DIR           默认 ./relay-data
 *   ALLOWED_ORIGINS    逗号分隔，默认 GitHub Pages + 本地
 *   MAX_RECORDS        最多保留条数，默认 500
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// 与网页共用同一份识别引擎（移植自 PickupCodeGrabber，MIT）
const pickupParser = require('../js/pickup-parser.js');

const here = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.RELAY_TOKEN || '';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, 'relay-data'));
const RECORDS_FILE = path.join(DATA_DIR, 'records.json');
const MAX_RECORDS = Math.max(50, Number(process.env.MAX_RECORDS || 500));
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS
  || 'https://qkb111.github.io,http://localhost:8000,http://127.0.0.1:8000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (!TOKEN || TOKEN.length < 16) {
  console.error('[relay] RELAY_TOKEN 未设置或长度不足 16，拒绝启动');
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true });

/** @typedef {{ key: string, code: string, source: string, place: string, platform: string, receivedAt: number, status: string, updatedAt: number }} Record */

/** @type {Map<string, Record>} */
const records = new Map();
/** @type {Set<import('node:http').ServerResponse>} */
const clients = new Set();

function platformOf(source) {
  const s = String(source || '');
  if (/菜鸟|淘宝|天猫|裹裹/.test(s)) return 'cainiao';
  if (/京东|京喜/.test(s)) return 'jd';
  if (/顺丰|丰巢/.test(s)) return /丰巢/.test(s) ? 'fengchao' : 'sf';
  if (/拼多多/.test(s)) return 'pdd';
  if (/抖音/.test(s)) return 'douyin';
  return 'other';
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(RECORDS_FILE, 'utf8'));
    if (Array.isArray(raw)) {
      for (const r of raw) if (r && r.key && r.code) records.set(r.key, r);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[relay] 读取历史失败:', err.message);
  }
}

function persist() {
  const sorted = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const trimmed = sorted.slice(0, MAX_RECORDS);
  if (trimmed.length !== records.size) {
    records.clear();
    for (const r of trimmed) records.set(r.key, r);
  }
  const tmp = `${RECORDS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(trimmed));
  fs.renameSync(tmp, RECORDS_FILE);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function authorized(req, url) {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const fromQuery = url.searchParams.get('token') || '';
  return safeEqual(bearer || fromQuery, TOKEN);
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

function normalize(raw) {
  const code = cleanText(raw.code, 24);
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,23}$/.test(code)) return null;
  const source = cleanText(raw.source, 40) || '未标注';
  const place = cleanText(raw.place, 80);
  const receivedAt = Number(raw.receivedAt) > 0 ? Number(raw.receivedAt) : Date.now();
  const status = raw.status === 'PICKED_UP' ? 'PICKED_UP' : 'PENDING';
  return {
    key: `${source}|${code}|${place}`,
    code,
    source,
    place,
    platform: platformOf(source),
    receivedAt,
    status,
    updatedAt: Date.now(),
  };
}

const PLATFORM_SOURCE = {
  cainiao: '菜鸟驿站',
  jd: '京东',
  sf: '顺丰',
  fengchao: '丰巢',
  pdd: '拼多多',
  douyin: '抖音',
  other: '通知文本',
};

function parseItems(body, contentType, format) {
  // 原文模式：iOS 快捷指令把整条通知文本发过来，服务端用同一套引擎解析
  if (format === 'text') {
    const codes = pickupParser.extractCodes(body);
    if (!codes.length) return [];
    const platform = pickupParser.detectPlatform(body);
    const place = pickupParser.extractPlace(body);
    const now = Date.now();
    return codes.map((code, index) => ({
      code,
      source: PLATFORM_SOURCE[platform] || PLATFORM_SOURCE.other,
      place: place === '—' ? '' : place,
      receivedAt: now + index,
      status: 'PENDING',
    }));
  }

  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(body);
      return Array.isArray(parsed) ? parsed : (parsed.items || []);
    } catch {
      return null;
    }
  }
  // text/plain 行格式：id|code|source|place|received_at|status
  return body
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const parts = line.split('|');
      if (parts.length < 5) return null;
      const [id, code, source, place, receivedAt, status] = parts;
      return { id, code, source, place, receivedAt, status };
    })
    .filter(Boolean);
}

function broadcast(record) {
  const payload = `event: pickup\ndata: ${JSON.stringify({ type: 'pickup', record })}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function handleIngest(req, res, url) {
  return readBody(req)
    .then((body) => {
      const items = parseItems(body, String(req.headers['content-type'] || ''), url.searchParams.get('format'));
      if (items === null) return sendJson(res, 400, { ok: false, error: '无法解析请求体' });

      let accepted = 0;
      let duplicates = 0;
      const added = [];

      for (const item of items) {
        const record = normalize(item);
        if (!record) continue;
        const existing = records.get(record.key);
        if (existing) {
          const statusChanged = record.status === 'PICKED_UP' && existing.status !== 'PICKED_UP';
          existing.receivedAt = Math.max(existing.receivedAt, record.receivedAt);
          existing.status = record.status === 'PICKED_UP' ? 'PICKED_UP' : existing.status;
          existing.updatedAt = Date.now();
          if (statusChanged) broadcast(existing);
          duplicates += 1;
        } else {
          records.set(record.key, record);
          broadcast(record);
          accepted += 1;
          added.push(record);
        }
      }

      if (accepted) persist();
      sendJson(res, 200, {
        ok: true,
        accepted,
        duplicates,
        total: records.size,
        added: added.map((r) => r.code),
      });
    })
    .catch((err) => {
      if (!res.headersSent) sendJson(res, err.status || 400, { ok: false, error: err.message });
    });
}

function handleStream(req, res, url) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  res.write(`event: snapshot\ndata: ${JSON.stringify({ type: 'snapshot', records: [...records.values()] })}\n\n`);

  clients.add(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 25_000);

  function cleanup() {
    clearInterval(heartbeat);
    clients.delete(res);
  }
  req.on('close', cleanup);
  res.on('error', cleanup);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  cors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, records: records.size, clients: clients.size });
  }

  if (!authorized(req, url)) {
    return sendJson(res, 401, { ok: false, error: 'token 无效' });
  }

  if (url.pathname === '/api/ingest' && req.method === 'POST') {
    return handleIngest(req, res, url);
  }

  if (url.pathname === '/api/stream' && req.method === 'GET') {
    return handleStream(req, res, url);
  }

  if (url.pathname === '/api/records' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, records: [...records.values()] });
  }

  return sendJson(res, 404, { ok: false, error: 'not found' });
});

load();
server.listen(PORT, () => {
  console.log(`[relay] listening on :${PORT}, records=${records.size}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`[relay] ${signal}, closing`);
    for (const res of clients) res.end();
    server.close(() => process.exit(0));
  });
}