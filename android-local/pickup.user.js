// ==UserScript==
// @name         校园取件 · 本机同步
// @namespace    https://qkb111.github.io/kuaidi-project/
// @version      0.2.0
// @description  从本机浏览器中的菜鸟待取页读取已显示的货架码，回到校园取件助手查看。
// @match        https://qkb111.github.io/kuaidi-project/pickup.html
// @match        https://qkb111.github.io/kuaidi-project/
// @match        https://qkb111.github.io/kuaidi-project/index.html
// @match        https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home*
// @grant        GM_openInTab
// @grant        GM_getTab
// @grant        GM_getTabs
// @grant        GM_saveTab
// @noframes
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';
  const site = 'https://qkb111.github.io';
  const listPath = '/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home';
  const listUrl = 'https://pages-fast.m.taobao.com' + listPath;
  const ttl = 300_000;
  const foregroundAfter = 6500;
  const pickupUrl = site + '/kuaidi-project/pickup.html';
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const ownTab = () => new Promise(resolve => GM_getTab(resolve));
  const tabs = () => new Promise(resolve => GM_getTabs(resolve));
  const save = tab => new Promise(resolve => GM_saveTab(tab, resolve));

  function extract(text) {
    const label = text.normalize('NFKC').match(/(?:^|\n)\s*待取件[ \t]*(?:\n[ \t]*)?\(?(\d+)\)?(?=[ \t]*(?:\n|追踪中|已签收|$))/u);
    const codes = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.normalize('NFKC').trim();
      const m = line.match(/^(?:取件码\s*:?\s*)?(\d{1,3}\s*[-‐‑–]\s*\d{1,2}\s*[-‐‑–]\s*\d{4,5})$/u);
      if (m) codes.push(m[1].replace(/\s/g, '').replace(/[‐‑–]/g, '-'));
    }
    return { codes, total: label ? Number(label[1]) : null,
      empty: /暂无待取(?:件|包裹)|没有待取(?:件|包裹)/u.test(text) };
  }

  function nextScreen() {
    const root = document.scrollingElement;
    if (!root) return false;
    const containers = [root, ...document.querySelectorAll('main, section, ul, div')];
    const box = containers.find(el => el.clientHeight > 100 &&
      el.scrollHeight - el.clientHeight - el.scrollTop > 4 &&
      (el === root || /auto|scroll/.test(getComputedStyle(el).overflowY)));
    if (!box) return false;
    box.scrollTop += Math.max(100, Math.floor(box.clientHeight * 0.8));
    return true;
  }

  async function readOfficialPage() {
    if (location.pathname !== listPath) return;
    const state = (await ownTab()) || {};
    const invite = new URLSearchParams(location.hash.slice(1)).get('campusSync');
    const id = invite || state.campusSource;
    if (!id) return;
    const waiting = Object.values(await tabs()).find(t => t.campusRequest?.id === id);
    if (!waiting || Date.now() - waiting.campusRequest.start >= ttl) return;
    state.campusSource = id;
    await save(state);
    const end = waiting.campusRequest.start + ttl;
    const returnHere = state.campusForeground === id && state.campusRequest?.id === id;
    const returnToSite = () => location.replace(pickupUrl + '#local-result');
    let lastProgress = Date.now();
    let last = '', stable = 0;
    let expected = null;
    const seen = new Set();
    let repeated = false;
    while (Date.now() < end) {
      await sleep(900);
      const text = document.body.innerText;
      if (!/待取件|待取包裹/u.test(text)) continue;
      const view = extract(text);
      const selected = document.querySelector('[role="tab"][aria-selected="true"]');
      if (selected && /追踪中|已签收|已退回/.test(selected.innerText)) continue;
      if (!view.codes.length && !(view.empty && (view.total === 0 || view.total === null))) continue;
      if (view.empty && !view.codes.length && view.total === null) view.total = 0;
      const signature = JSON.stringify(view);
      stable = signature === last ? stable + 1 : 0;
      last = signature;
      if (stable < 2) continue;
      if (expected !== null && view.total !== null && view.total !== expected) {
        seen.clear();
        repeated = false;
      }
      if (view.total !== null) expected = view.total;
      const before = seen.size;
      for (const code of view.codes) seen.add(code);
      if (before !== seen.size) lastProgress = Date.now();
      if (new Set(view.codes).size < view.codes.length) repeated = true;
      const matched = expected !== null && seen.size === expected && !repeated;
      state.campusResult = { id, codes: [...seen], total: expected, matched, at: Date.now() };
      await save(state);
      if (matched || (returnHere && Date.now() - lastProgress >= 15000)) {
        if (returnHere) returnToSite();
        return;
      }
      nextScreen();
      await sleep(2200);
    }
    if (returnHere) returnToSite();
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  async function showPickup() {
    const main = document.querySelector('main');
    if (!main) return;
    const back = element('a', '‹ 返回首页');
    back.href = 'index.html';
    const heading = element('h1', '我的待取件码');
    const status = element('p', '准备同步…');
    status.setAttribute('role', 'status');
    const rows = element('section', '');
    const refresh = element('button', '刷新取件码', 'wide-action');
    const badge = document.querySelector('.header-status');
    if (badge) badge.textContent = '本机同步';
    main.replaceChildren(back, heading, status, rows, refresh);

    let source, active;
    const close = () => { if (source && !source.closed) source.close(); source = null; };
    function render(result) {
      rows.replaceChildren(...result.codes.map(code => element('p', code, 'detail-card')));
      status.textContent = result.matched
        ? '菜鸟显示待取 ' + result.total + ' 件，本次读取 ' + result.codes.length + ' 个码。'
        : '本次读到 ' + result.codes.length + ' 个码，' +
          (result.total === null ? '菜鸟页面未显示总数。' : '菜鸟标注待取 ' + result.total + ' 件。') +
          '完整性待核对。';
    }
    window.addEventListener('pagehide', () => { active = null; close(); });

    async function sync() {
      close();
      const request = { id: crypto.randomUUID(), start: Date.now() };
      active = request.id;
      rows.replaceChildren();
      refresh.disabled = true;
      refresh.textContent = '正在读取…';
      status.textContent = '正在读取待取件。后台没有返回时会自动打开菜鸟，读取后回到本页。';
      let continuing = false;
      try {
        const state = (await ownTab()) || {};
        state.campusRequest = request;
        await save(state);
        if (active !== request.id) return;
        source = GM_openInTab(listUrl + '#campusSync=' + request.id, { active: false, setParent: true });
        let previous = '', gotRows = false;
        while (Date.now() - request.start < ttl && active === request.id) {
          const result = Object.values(await tabs()).map(t => t.campusResult)
            .find(r => r?.id === request.id && r.at >= request.start);
          if (result) {
            const key = JSON.stringify([result.codes, result.total, result.matched]);
            if (key !== previous) {
              previous = key;
              gotRows = true;
              render(result);
            }
            if (result.matched) return;
          }
          if (!document.hidden && (source?.closed || Date.now() - request.start >= foregroundAfter)) {
            close();
            state.campusForeground = request.id;
            state.campusSource = request.id;
            delete state.campusResult;
            await save(state);
            location.assign(listUrl + '#campusSync=' + request.id);
            continuing = true;
            return;
          }
          await sleep(600);
        }
        if (active === request.id && !gotRows) status.textContent = '没有取得可核对的列表。请确认同一浏览器的菜鸟页已登录，并显示「待取件」，再点刷新。';
      } catch {
        status.textContent = '浏览器组件未能完成同步，请重新打开本页。';
      } finally {
        if (!continuing && active === request.id) {
          active = null;
          close();
          const state = (await ownTab()) || {};
          delete state.campusRequest;
          await save(state);
          refresh.textContent = '刷新取件码';
          refresh.disabled = false;
        }
      }
    }
    refresh.onclick = e => { if (e.isTrusted) sync(); };
    if (location.hash === '#local-result') {
      const state = (await ownTab()) || {};
      const result = state.campusResult;
      if (result && result.id === state.campusForeground &&
          result.id === state.campusRequest?.id && Date.now() - result.at < ttl) render(result);
      else status.textContent = '本次没有读到待取列表。可以重新刷新。';
      for (const key of ['campusRequest', 'campusSource', 'campusForeground', 'campusResult']) delete state[key];
      await save(state);
      history.replaceState(null, '', pickupUrl);
      return;
    }
    // The home card supplies a one-use, same-origin intent for automatic loading.
    const start = Number(sessionStorage.getItem('campusPickupClick'));
    sessionStorage.removeItem('campusPickupClick');
    if (start > Date.now() - 30_000 && start <= Date.now()) await sync();
    else { status.textContent = '点刷新，查看当前账号的待取件码。'; }
  }

  if (location.origin !== site) { readOfficialPage(); return; }
  if (location.pathname.endsWith('/pickup.html')) { showPickup(); return; }
  document.addEventListener('click', e => {
    const link = e.target.closest?.('a[href]');
    if (e.isTrusted && link?.href === site + '/kuaidi-project/pickup.html')
      sessionStorage.setItem('campusPickupClick', String(Date.now()));
  }, true);
})();
