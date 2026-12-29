import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8899;
const TOKEN = 'test-token-1234567890';
const base = `http://127.0.0.1:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'relay-test-'));

const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
  env: { ...process.env, PORT: String(PORT), RELAY_TOKEN: TOKEN, DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', () => {});
child.stderr.on('data', (d) => process.stderr.write(d));

async function waitForHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      // 还没起来
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('relay 未能启动');
}

async function postJson(body, token = TOKEN) {
  return fetch(`${base}/api/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

/** 从 SSE 流里读出下一个完整事件 */
async function readEvent(reader, state, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const index = state.buffer.indexOf('\n\n');
    if (index >= 0) {
      const block = state.buffer.slice(0, index);
      state.buffer = state.buffer.slice(index + 2);
      if (!block.trim() || block.startsWith(':')) continue;
      const dataLine = /^data: (.+)$/m.exec(block);
      if (!dataLine) continue; // retry: / 心跳等控制行
      const event = /^event: (.+)$/m.exec(block)?.[1] || 'message';
      return { event, data: JSON.parse(dataLine[1]) };
    }
    const { value, done } = await reader.read();
    if (done) throw new Error('SSE 流提前结束');
    state.buffer += new TextDecoder().decode(value);
  }
  throw new Error('等待 SSE 事件超时');
}

try {
  await waitForHealth();

  // 1. 未授权
  const unauth = await fetch(`${base}/api/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(unauth.status, 401, '未带 token 应返回 401');

  // 2. 错误 token
  const bad = await postJson({ items: [] }, 'wrong-token-000000000');
  assert.equal(bad.status, 401, '错误 token 应返回 401');

  // 3. JSON 写入
  const first = await postJson({
    items: [{
      code: '582462',
      source: '菜鸟驿站',
      place: '南区店',
      receivedAt: 1763000000000,
      status: 'PENDING',
    }],
  });
  const firstBody = await first.json();
  assert.equal(first.status, 200);
  assert.equal(firstBody.accepted, 1);
  assert.equal(firstBody.total, 1);

  // 4. 重复写入去重
  const dup = await postJson({
    items: [{ code: '582462', source: '菜鸟驿站', place: '南区店', receivedAt: 1763000000000 }],
  });
  const dupBody = await dup.json();
  assert.equal(dupBody.accepted, 0);
  assert.equal(dupBody.duplicates, 1);
  assert.equal(dupBody.total, 1);

  // 5. 行格式写入
  const lines = await fetch(`${base}/api/ingest?format=lines`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', Authorization: `Bearer ${TOKEN}` },
    body: '1|A88123|京东|北区快递柜|1763000001000|PENDING\n2|H-01485|丰巢|1 号柜|1763000002000|PENDING\n',
  });
  const linesBody = await lines.json();
  assert.equal(linesBody.accepted, 2);
  assert.equal(linesBody.total, 3);

  // 5.5 原文模式：整条通知文本交给服务端解析（iOS 快捷指令用）
  const raw = await fetch(`${base}/api/ingest?format=text`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', Authorization: `Bearer ${TOKEN}` },
    body: '【丰巢】凭22-2-3579到华润万家旁丰巢柜取件',
  });
  const rawBody = await raw.json();
  assert.equal(rawBody.accepted, 1);
  assert.deepEqual(rawBody.added, ['22-2-3579']);
  assert.equal(rawBody.total, 4);

  // 6. SSE：先收 snapshot，再收新推送
  const ac = new AbortController();
  const stream = await fetch(`${base}/api/stream?token=${encodeURIComponent(TOKEN)}`, {
    signal: ac.signal,
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.getReader();
  const state = { buffer: '' };

  const snapshot = await readEvent(reader, state);
  assert.equal(snapshot.event, 'snapshot');
  assert.equal(snapshot.data.records.length, 4);

  const pushed = await postJson({
    items: [{ code: 'M-2-5341', source: '京东', place: '北区快递柜', receivedAt: 1763000003000 }],
  });
  assert.equal((await pushed.json()).accepted, 1);

  const live = await readEvent(reader, state);
  assert.equal(live.event, 'pickup');
  assert.equal(live.data.record.code, 'M-2-5341');

  ac.abort();

  // 7. CORS 预检
  const pre = await fetch(`${base}/api/ingest`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://qkb111.github.io',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://qkb111.github.io');

  // 8. 持久化文件已写入
  const { readFileSync } = await import('node:fs');
  const saved = JSON.parse(readFileSync(path.join(dataDir, 'records.json'), 'utf8'));
  assert.equal(saved.length, 5);

  console.log('relay smoke test: 9/9 passed');
} finally {
  child.kill();
  rmSync(dataDir, { recursive: true, force: true });
}