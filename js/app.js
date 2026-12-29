/* 快拿快递主线应用：一屏完成票夹（取件码）、货架定位、身份码。
   数据来源与旧版兼容：localStorage 的 packages / relay 配置不变，
   取件码来自粘贴识别（pickup-parser）或手机通知中继（SSE）。 */
(() => {
  'use strict';
  const RELAY_KEY = 'campus-express:relay';
  const PACKAGES_KEY = 'campus-express:packages';
  const PLATFORM_NAMES = { cainiao: '菜鸟驿站', jd: '京东', sf: '顺丰速运', fengchao: '丰巢', pdd: '拼多多', douyin: '抖音', other: '快递包裹' };
  const PLATFORM_SOURCE = { cainiao: '菜鸟驿站', jd: '京东', sf: '顺丰', fengchao: '丰巢', pdd: '拼多多', douyin: '抖音', other: '通知同步' };

  /* 大库真实货架（源自原 main-station 货架图数据），按区排布 */
  const MAIN_ZONES = [
    { name: '上排', racks: [24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,46,47,51,52,53,54,55] },
    { name: '左侧长架', racks: [17,18,19,20,21,22,23] },
    { name: '下排', racks: [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,45,48,50] },
  ];
  const RACK_ZONE = {};
  for (const zone of MAIN_ZONES) for (const rack of zone.racks) RACK_ZONE[rack] = zone.name;
  /* 小库 = 周边站点总览（源自原 map 页） */
  const ANNEX_STATIONS = ['顺丰一号仓', '顺丰二号仓', '302–314', '315–328', '329–340', '341–352'];

  const $ = (id) => document.getElementById(id);
  const state = {
    warehouse: 'main',
    selectedId: null,
    browseRack: null,      // 手动浏览的货架（不改变已选包裹）
    browseStation: null,   // 小库手动浏览的站点
    zoomed: false,
    source: null,
  };

  function readJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function loadPackages() { const list = readJson(PACKAGES_KEY, []); return Array.isArray(list) ? list.filter((p) => p && p.code) : []; }
  function ts(value) { const n = Number(value); return Number.isFinite(n) ? n : (Date.parse(value) || 0); }
  function savePackages(list) { localStorage.setItem(PACKAGES_KEY, JSON.stringify(list)); }
  function pendingParcels() {
    return loadPackages()
      .filter((p) => p.status !== 'picked')
      .sort((a, b) => ts(b.updatedAt) - ts(a.updatedAt));
  }
  function selectedParcel() {
    const list = pendingParcels();
    return list.find((p) => p.id === state.selectedId) || list[0] || null;
  }
  function escapeHtml(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  }
  function platformName(key) { return PLATFORM_NAMES[key] || PLATFORM_NAMES.other; }
  function formatTime(ms) {
    if (!ms) return '';
    try {
      return new Date(ms).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }
  let toastTimer;
  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2400);
  }

  /* ---------- 数据合并（保留本地货架/层数/已取状态） ---------- */
  function mergeRecords(records) {
    if (!Array.isArray(records) || !records.length) return 0;
    const all = loadPackages();
    const byId = new Map(all.map((p) => [p.id, p]));
    let added = 0;
    for (const record of records) {
      if (!record || !record.code) continue;
      const platform = record.platform || 'other';
      const id = `notify:${platform}:${record.code}`;
      const prev = byId.get(id);
      const incoming = {
        id, platform, code: record.code,
        station: record.place || (prev && prev.station) || '',
        shelf: (prev && prev.shelf) || '',
        layer: (prev && prev.layer) || '',
        status: record.status === 'PICKED_UP' ? 'picked' : 'pending',
        source: 'notification',
        updatedAt: ts(record.updatedAt) || ts(record.receivedAt) || ts(prev && prev.updatedAt),
        receivedAt: ts(record.receivedAt) || ts(prev && prev.receivedAt),
      };
      if (prev && prev.status === 'picked' && incoming.status === 'pending') {
        if (incoming.receivedAt > ts(prev.updatedAt)) {
          // 取件码被新包裹复用：当作新的一件，旧位置不继承
          incoming.shelf = '';
          incoming.layer = '';
        } else {
          incoming.status = 'picked';
          incoming.updatedAt = prev.updatedAt;
        }
      }
      if (!prev) added += 1;
      byId.set(id, incoming);
    }
    savePackages([...byId.values()]);
    return added;
  }
  function updateParcel(id, patch) {
    const all = loadPackages();
    const item = all.find((p) => p.id === id);
    if (!item) return;
    Object.assign(item, patch, { updatedAt: Date.now() });
    savePackages(all);
  }

  /* ---------- 票夹 ---------- */
  function parcelLocationText(parcel) {
    if (parcel.shelf) return `大库 · ${parcel.shelf} 号架${parcel.layer ? ` · 第 ${parcel.layer} 层` : ''}`;
    return parcel.station || '地点待确认';
  }
  function renderTickets() {
    const list = pendingParcels();
    const selected = selectedParcel();
    if (selected) state.selectedId = selected.id;
    $('parcelCount').textContent = list.length ? `${list.length} 件` : '';
    $('emptyWallet').hidden = list.length > 0;
    const container = $('ticketList');
    container.innerHTML = '';
    list.forEach((parcel, index) => {
      const isSelected = selected && parcel.id === selected.id;
      const ticket = document.createElement('div');
      ticket.className = `ticket tone-${index % 4}${isSelected ? ' selected' : ''}`;
      const meta = isSelected
        ? `⌖ ${parcelLocationText(parcel)}`
        : `${platformName(parcel.platform)} · ${parcelLocationText(parcel)}`;
      ticket.innerHTML = `
        <button class="ticket-main" type="button" aria-pressed="${isSelected}" aria-label="选择包裹 ${escapeHtml(parcel.code)}">
          <span class="ticket-carrier">▦ ${escapeHtml(platformName(parcel.platform))}${formatTime(parcel.receivedAt || parcel.updatedAt) ? ` · ${escapeHtml(formatTime(parcel.receivedAt || parcel.updatedAt))}` : ''}</span>
          <span class="ticket-code">${escapeHtml(parcel.code)}</span>
          <span class="ticket-meta">${escapeHtml(meta)}</span>
          ${isSelected ? '<span class="ticket-actions"><span data-action="picked">已取到，移出票夹</span></span>' : ''}
        </button>
        <button class="ticket-stub" type="button" aria-label="复制取件码 ${escapeHtml(parcel.code)}">
          <span class="copy-icon">⧉</span><span>复制</span>
        </button>`;
      ticket.querySelector('.ticket-main').addEventListener('click', (event) => {
        if (event.target.closest('[data-action="picked"]')) {
          updateParcel(parcel.id, { status: 'picked' });
          state.selectedId = null;
          showToast('已移出票夹');
          renderAll();
          return;
        }
        state.selectedId = parcel.id;
        state.browseRack = null;
        if (parcel.shelf) state.warehouse = 'main';
        renderAll();
      });
      ticket.querySelector('.ticket-stub').addEventListener('click', () => copyCode(parcel));
      container.appendChild(ticket);
    });
  }
  async function copyCode(parcel) {
    try {
      await navigator.clipboard.writeText(parcel.code);
      showToast('取件码已复制');
      return;
    } catch { /* 走备用复制 */ }
    const area = document.createElement('textarea');
    area.value = parcel.code;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    area.remove();
    showToast(copied ? '取件码已复制' : `取件码 ${parcel.code}`);
    if (!copied) window.prompt('复制取件码', parcel.code);
  }

  /* ---------- 定位卡 + 地图 ---------- */
  function currentRack(parcel) {
    if (state.browseRack) return state.browseRack;
    if (parcel && parcel.shelf) return Number(parcel.shelf);
    return null;
  }
  function renderShelfFigure(layer) {
    const layers = $('shelfLayers');
    const box = $('shelfBox');
    layers.innerHTML = '';
    box.innerHTML = '';
    const boxes = [['parcel-box', 'parcel-box small'], ['parcel-box small', 'parcel-box'], ['parcel-box tall', 'parcel-box small'], ['parcel-box small']];
    for (let i = 1; i <= 4; i += 1) {
      const label = document.createElement('span');
      label.textContent = `${i}层`;
      if (layer === i) label.className = 'active';
      layers.appendChild(label);
      const row = document.createElement('span');
      row.className = `shelf-row${layer === i ? ' active' : ''}`;
      row.innerHTML = boxes[i - 1].map((cls) => `<i class="${cls}"></i>`).join('');
      box.appendChild(row);
    }
  }
  function renderLocation() {
    const parcel = selectedParcel();
    const isMain = state.warehouse === 'main';
    $('warehouseMain').classList.toggle('active', isMain);
    $('warehouseMain').setAttribute('aria-pressed', String(isMain));
    $('warehouseAnnex').classList.toggle('active', !isMain);
    $('warehouseAnnex').setAttribute('aria-pressed', String(!isMain));
    const actions = $('locationActions');
    actions.innerHTML = '';

    if (isMain) {
      const rack = currentRack(parcel);
      const layer = parcel && parcel.shelf && Number(parcel.shelf) === rack && parcel.layer ? Number(parcel.layer) : null;
      $('locationZone').textContent = rack ? `⌖ 大库 · ${RACK_ZONE[rack] || ''}` : '⌖ 大库';
      $('locationRack').innerHTML = rack ? `${rack} <small>号架</small>` : '点选货架';
      $('locationLayer').textContent = layer ? `第 ${layer} 层` : '';
      $('locationNote').textContent = !parcel
        ? '先加入一件包裹，再点地图上的货架定位。'
        : parcel.shelf
          ? (state.browseRack && state.browseRack !== Number(parcel.shelf)
            ? `正在浏览 ${state.browseRack} 号架，已选包裹在 ${parcel.shelf} 号架。`
            : `已选包裹 ${parcel.code} 在这里。`)
          : '这件包裹还没标货架：在地图点选货架后，设为它的位置。';
      renderShelfFigure(layer);
      if (parcel && rack && Number(parcel.shelf || 0) !== rack) {
        const assign = document.createElement('button');
        assign.className = 'chip-button';
        assign.type = 'button';
        assign.textContent = `设为 ${parcel.code} 的货架`;
        assign.addEventListener('click', () => {
          updateParcel(parcel.id, { shelf: String(rack), layer: '' });
          state.browseRack = null;
          showToast(`已定位到 ${rack} 号架`);
          renderAll();
        });
        actions.appendChild(assign);
      }
      if (parcel && parcel.shelf && state.browseRack && state.browseRack !== Number(parcel.shelf)) {
        const back = document.createElement('button');
        back.className = 'chip-button';
        back.type = 'button';
        back.textContent = `返回 ${parcel.shelf} 号架`;
        back.addEventListener('click', () => { state.browseRack = null; renderAll(); });
        actions.appendChild(back);
      }
      $('routeDirection').textContent = rack ? `⌖ 入口 → ${rack} 号架（${RACK_ZONE[rack] || '大库'}）` : '⌖ 入口在下方';
    } else {
      $('locationZone').textContent = '⌖ 小库 · 周边站点';
      $('locationRack').textContent = state.browseStation || '选一个站点';
      $('locationLayer').textContent = '';
      $('locationNote').textContent = '顺丰仓与 302–352 号站点在这里总览；大驿站货架在大库。';
      renderShelfFigure(null);
      $('routeDirection').textContent = '⌖ 站点总览 · 非等比例';
    }
    renderPlanMap(parcel);
  }
  function renderPlanMap(parcel) {
    const inner = $('planInner');
    inner.innerHTML = '';
    $('planMap').classList.toggle('zoomed', state.zoomed);
    $('mapToggle').textContent = state.zoomed ? '查看全图 ⤡' : '放大地图 ⤢';
    if (state.warehouse === 'main') {
      const rack = currentRack(parcel);
      for (const zone of MAIN_ZONES) {
        const title = document.createElement('p');
        title.className = 'plan-zone';
        title.textContent = zone.name;
        inner.appendChild(title);
        const row = document.createElement('div');
        row.className = 'plan-row';
        for (const number of zone.racks) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = `rack-button${number === rack ? ' active' : ''}`;
          button.textContent = number;
          button.dataset.rack = number;
          button.setAttribute('aria-label', `${number} 号货架，${zone.name}`);
          button.setAttribute('aria-pressed', String(number === rack));
          button.addEventListener('click', () => {
            state.browseRack = number;
            renderAll();
          });
          row.appendChild(button);
        }
        inner.appendChild(row);
      }
      drawRoute(inner, rack);
    } else {
      const title = document.createElement('p');
      title.className = 'plan-zone';
      title.textContent = '周边站点';
      inner.appendChild(title);
      const row = document.createElement('div');
      row.className = 'plan-row';
      for (const station of ANNEX_STATIONS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `station-button${station === state.browseStation ? ' active' : ''}`;
        button.textContent = station;
        button.addEventListener('click', () => { state.browseStation = station; renderAll(); });
        row.appendChild(button);
      }
      inner.appendChild(row);
    }
  }
  function drawRoute(inner, rack) {
    requestAnimationFrame(() => {
      if (state.warehouse !== 'main' || !inner.isConnected) return;
      inner.querySelector('.route-svg')?.remove();
      if (!rack) return;
      const target = inner.querySelector(`[data-rack="${rack}"]`);
      if (!target) return;
      const innerRect = inner.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const x = targetRect.left - innerRect.left + targetRect.width / 2;
      const y = targetRect.bottom - innerRect.top;
      const entranceX = innerRect.width / 2;
      const entranceY = innerRect.height + 14;
      const midY = Math.min(entranceY - 8, y + 22);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'route-svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = `<path d="M ${entranceX} ${entranceY} V ${midY} H ${x} V ${y + 4}" fill="none" stroke="#d3c2f7" stroke-width="2" stroke-dasharray="5 5" stroke-linecap="round"/><circle cx="${x}" cy="${y + 4}" r="3.5" fill="#d3c2f7"/>`;
      inner.appendChild(svg);
    });
  }

  /* ---------- 抽屉 ---------- */
  const SHEETS = ['identitySheet', 'moreSheet', 'rackSheet'];
  function openSheet(id) {
    for (const sheetId of SHEETS) $(sheetId).hidden = sheetId !== id;
    $('sheetBackdrop').hidden = false;
  }
  function closeSheets() {
    for (const sheetId of SHEETS) $(sheetId).hidden = true;
    $('sheetBackdrop').hidden = true;
  }
  function renderRackSheet() {
    const parcel = selectedParcel();
    const rack = currentRack(parcel);
    $('rackSheetTitle').textContent = rack ? `${rack} 号架 · ${RACK_ZONE[rack] || '大库'}` : '货架详情';
    $('rackSheetNote').textContent = parcel
      ? `已选包裹：${platformName(parcel.platform)} ${parcel.code}${parcel.station ? ` · ${parcel.station}` : ''}。点层数可标到这件包裹上。`
      : '还没有待取包裹，先在票夹加入一件。';
    const layer = parcel && parcel.layer ? Number(parcel.layer) : null;
    $('rackSheetLayer').textContent = layer ? `第 ${layer} 层` : '未标层数';
    const picker = $('layerPicker');
    picker.innerHTML = '';
    for (let i = 1; i <= 4; i += 1) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${i}层`;
      button.className = layer === i ? 'active' : '';
      button.addEventListener('click', () => {
        if (!parcel) { showToast('先加入一件包裹'); return; }
        updateParcel(parcel.id, { layer: String(i), shelf: rack ? String(rack) : parcel.shelf });
        state.browseRack = null;
        renderAll();
        renderRackSheet();
      });
      picker.appendChild(button);
    }
  }
  function stepParcel(delta) {
    const list = pendingParcels();
    if (!list.length) return;
    const current = selectedParcel();
    const index = Math.max(0, list.findIndex((p) => current && p.id === current.id));
    const next = list[(index + delta + list.length) % list.length];
    state.selectedId = next.id;
    state.browseRack = null;
    if (next.shelf) state.warehouse = 'main';
    renderAll();
    renderRackSheet();
  }

  /* ---------- 中继同步 ---------- */
  function setSourceState(text) { $('sourceState').textContent = text; }
  function setRelayStatus(text) { $('relayStatus').textContent = text; }
  function connectRelay() {
    if (state.source) { state.source.close(); state.source = null; }
    const config = readJson(RELAY_KEY, null);
    if (!config || !config.url || !config.token) {
      setSourceState('本地数据');
      setRelayStatus('未连接。配置中继后，手机通知里的取件码会自动进票夹。');
      return false;
    }
    $('relayUrl').value = config.url;
    $('relayToken').value = config.token;
    if (window.location.protocol === 'https:' && /^http:\/\//i.test(config.url)) {
      setSourceState('中继需 HTTPS');
      setRelayStatus('当前页面是 HTTPS，中继地址也必须是 HTTPS。');
      return false;
    }
    let source;
    try {
      source = new EventSource(`${config.url.replace(/\/+$/, '')}/api/stream?token=${encodeURIComponent(config.token)}`);
    } catch {
      setRelayStatus('中继地址格式不正确。');
      return false;
    }
    state.source = source;
    setSourceState('连接中…');
    source.addEventListener('open', () => { setSourceState('已同步'); setRelayStatus('已连接，等待手机推送。'); });
    source.addEventListener('snapshot', (event) => {
      try { mergeRecords(JSON.parse(event.data).records); renderAll(); } catch { /* 忽略坏数据 */ }
    });
    source.addEventListener('pickup', (event) => {
      try {
        const added = mergeRecords([JSON.parse(event.data).record]);
        renderAll();
        if (added) showToast('收到新的取件码');
      } catch { /* 忽略坏数据 */ }
    });
    source.addEventListener('error', () => { setSourceState('同步断开'); setRelayStatus('连接断开，正在自动重试…'); });
    return true;
  }
  function pushToRelay(records) {
    const config = readJson(RELAY_KEY, null);
    if (!config || !config.url || !config.token) return;
    fetch(`${config.url.replace(/\/+$/, '')}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
      body: JSON.stringify({ items: records }),
    }).catch(() => { /* 中继离线时保留本地记录 */ });
  }

  /* ---------- 事件 ---------- */
  function renderAll() { renderTickets(); renderLocation(); }
  $('warehouseMain').addEventListener('click', () => { state.warehouse = 'main'; renderAll(); });
  $('warehouseAnnex').addEventListener('click', () => { state.warehouse = 'annex'; renderAll(); });
  $('moreButton').addEventListener('click', () => openSheet('moreSheet'));
  $('emptyAdd').addEventListener('click', () => openSheet('moreSheet'));
  $('identityButton').addEventListener('click', () => openSheet('identitySheet'));
  $('shelfFigure').addEventListener('click', () => { renderRackSheet(); openSheet('rackSheet'); });
  $('prevParcel').addEventListener('click', () => stepParcel(-1));
  $('nextParcel').addEventListener('click', () => stepParcel(1));
  $('mapToggle').addEventListener('click', () => { state.zoomed = !state.zoomed; renderAll(); });
  $('sheetBackdrop').addEventListener('click', closeSheets);
  document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', closeSheets));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeSheets(); });
  window.addEventListener('resize', () => renderLocation());

  $('refreshButton').addEventListener('click', () => {
    const button = $('refreshButton');
    button.disabled = true;
    const connected = connectRelay();
    renderAll();
    showToast(connected ? '正在同步…' : '本地已刷新；连接手机通知可自动同步');
    setTimeout(() => { button.disabled = false; }, 600);
  });
  $('parsePickup').addEventListener('click', () => {
    const text = $('pickupText').value.trim();
    if (!text) { showToast('先粘贴一段通知文本'); return; }
    if (!window.PickupParser) { showToast('识别引擎未加载'); return; }
    const codes = window.PickupParser.extractCodes(text);
    if (!codes.length) { showToast('没有识别到取件码'); return; }
    const platform = window.PickupParser.detectPlatform(text);
    const place = window.PickupParser.extractPlace(text);
    const now = Date.now();
    const records = codes.map((code, index) => ({
      code, platform, place: place === '—' ? '' : place, status: 'PENDING',
      source: PLATFORM_SOURCE[platform] || PLATFORM_SOURCE.other,
      receivedAt: now + index, updatedAt: now + index,
    }));
    mergeRecords(records);
    pushToRelay(records);
    $('pickupText').value = '';
    closeSheets();
    renderAll();
    showToast(`识别到 ${codes.length} 个取件码，已进票夹`);
  });
  $('relaySave').addEventListener('click', () => {
    const url = $('relayUrl').value.trim();
    const token = $('relayToken').value.trim();
    if (!url || !token) { showToast('请填写中继地址和令牌'); return; }
    localStorage.setItem(RELAY_KEY, JSON.stringify({ url, token }));
    if (connectRelay()) showToast('正在连接中继…');
  });

  renderAll();
  connectRelay();
  if (window.location.hash === '#identity') openSheet('identitySheet');
  if (window.location.hash === '#more') openSheet('moreSheet');
})();
