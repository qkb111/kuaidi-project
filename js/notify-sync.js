/* 通知同步客户端：连接 relay 的 SSE，把取件码合并进本地存储并渲染。 */
(() => {
  const RELAY_KEY = 'campus-express:relay';
  const PACKAGES_KEY = 'campus-express:packages';

  const PLATFORM_NAMES = {
    cainiao: '菜鸟',
    jd: '京东',
    sf: '顺丰',
    fengchao: '丰巢',
    pdd: '拼多多',
    douyin: '抖音',
    other: '其他',
  };

  const dot = document.getElementById('notifyDot');
  const statusEl = document.getElementById('notifyStatus');
  const form = document.getElementById('notifyForm');
  const toggle = document.getElementById('notifyToggle');
  const listEl = document.getElementById('notifyList');
  const emptyEl = document.getElementById('notifyEmpty');
  const urlInput = document.getElementById('relayUrl');
  const tokenInput = document.getElementById('relayToken');
  const textInput = document.getElementById('pickupText');
  const parseButton = document.getElementById('parsePickup');

  let source = null;

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function setStatus(text, state) {
    statusEl.textContent = text;
    dot.dataset.state = state;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function platformName(key) {
    return PLATFORM_NAMES[key] || PLATFORM_NAMES.other;
  }

  function formatTime(ms) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  function toPackage(record) {
    if (!record || !record.code) return null;
    const platform = record.platform || 'other';
    return {
      id: `notify:${platform}:${record.code}`,
      platform,
      code: record.code,
      station: record.place || '',
      shelf: '',
      layer: '',
      status: record.status === 'PICKED_UP' ? 'picked' : 'pending',
      source: 'notification',
      updatedAt: record.updatedAt || Date.now(),
      receivedAt: record.receivedAt || 0,
    };
  }

  function mergeRecords(records) {
    if (!Array.isArray(records)) return;
    const all = readJson(PACKAGES_KEY, []);
    const byId = new Map(all.map((p) => [p.id, p]));
    for (const record of records) {
      const item = toPackage(record);
      if (!item) continue;
      byId.set(item.id, { ...(byId.get(item.id) || {}), ...item });
    }
    const merged = [...byId.values()];
    localStorage.setItem(PACKAGES_KEY, JSON.stringify(merged));
    render(merged);
  }

  function render(all) {
    const items = all
      .filter((p) => p && p.source === 'notification')
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 20);

    listEl.querySelectorAll('.notify-item').forEach((el) => el.remove());

    if (!items.length) {
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    for (const item of items) {
      const el = document.createElement('div');
      el.className = 'notify-item';
      const meta = [item.station || '地点未识别', platformName(item.platform), formatTime(item.receivedAt || item.updatedAt)]
        .filter(Boolean)
        .join(' · ');
      el.innerHTML = `
        <div class="notify-item-head">
          <span class="notify-code">${escapeHtml(item.code)}</span>
          <span class="notify-badge ${item.status === 'picked' ? 'picked' : 'pending'}">${item.status === 'picked' ? '已取' : '待取'}</span>
        </div>
        <div class="notify-meta">${escapeHtml(meta)}</div>`;
      listEl.appendChild(el);
    }
  }

  function connect() {
    if (source) {
      source.close();
      source = null;
    }

    const config = readJson(RELAY_KEY, null);
    if (!config || !config.url || !config.token) {
      setStatus('未配置', 'idle');
      form.hidden = false;
      toggle.textContent = '收起';
      return;
    }

    urlInput.value = config.url;
    tokenInput.value = config.token;
    form.hidden = true;
    toggle.textContent = '连接设置';

    if (window.location.protocol === 'https:' && /^http:\/\//i.test(config.url)) {
      setStatus('需要 HTTPS 中继（当前页面是 HTTPS）', 'offline');
      return;
    }

    setStatus('连接中…', 'connecting');
    const endpoint = `${config.url.replace(/\/+$/, '')}/api/stream?token=${encodeURIComponent(config.token)}`;

    try {
      source = new EventSource(endpoint);
    } catch {
      setStatus('地址格式不正确', 'offline');
      return;
    }

    source.addEventListener('open', () => setStatus('已连接，等待手机推送', 'online'));
    source.addEventListener('snapshot', (event) => {
      try {
        mergeRecords(JSON.parse(event.data).records);
      } catch {
        /* 忽略坏数据 */
      }
    });
    source.addEventListener('pickup', (event) => {
      try {
        const payload = JSON.parse(event.data);
        mergeRecords([payload.record]);
      } catch {
        /* 忽略坏数据 */
      }
    });
    source.addEventListener('error', () => {
      setStatus('连接断开，正在重试…', 'offline');
    });
  }

  toggle.addEventListener('click', () => {
    form.hidden = !form.hidden;
    toggle.textContent = form.hidden ? '连接设置' : '收起';
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = urlInput.value.trim();
    const token = tokenInput.value.trim();
    if (!url || !token) {
      setStatus('请填写地址和令牌', 'idle');
      return;
    }
    localStorage.setItem(RELAY_KEY, JSON.stringify({ url, token }));
    connect();
  });

  const PLATFORM_SOURCE = {
    cainiao: '菜鸟驿站',
    jd: '京东',
    sf: '顺丰',
    fengchao: '丰巢',
    pdd: '拼多多',
    douyin: '抖音',
    other: '通知同步',
  };

  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('visible'), 2200);
  }

  function pushToRelay(records) {
    const config = readJson(RELAY_KEY, null);
    if (!config || !config.url || !config.token) return;
    fetch(`${config.url.replace(/\/+$/, '')}/api/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({ items: records }),
    }).catch(() => {
      /* 中继离线时保留本地记录，下次可再识别 */
    });
  }

  function handleManualParse() {
    const text = (textInput?.value || '').trim();
    if (!text) {
      showToast('先粘贴一段通知文本');
      return;
    }
    if (!window.PickupParser) {
      showToast('识别引擎未加载');
      return;
    }

    const codes = window.PickupParser.extractCodes(text);
    if (!codes.length) {
      showToast('没有识别到取件码');
      return;
    }

    const platform = window.PickupParser.detectPlatform(text);
    const place = window.PickupParser.extractPlace(text);
    const now = Date.now();
    const records = codes.map((code, index) => ({
      code,
      platform,
      place: place === '—' ? '' : place,
      status: 'PENDING',
      source: PLATFORM_SOURCE[platform] || PLATFORM_SOURCE.other,
      receivedAt: now + index,
      updatedAt: now + index,
    }));

    mergeRecords(records);
    pushToRelay(records);
    showToast(`识别到 ${codes.length} 个取件码`);
    if (textInput) textInput.value = '';
  }

  parseButton?.addEventListener('click', handleManualParse);

  render(readJson(PACKAGES_KEY, []));
  connect();
})();