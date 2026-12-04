// ==UserScript==
// @name         校园取件 · 本机同步
// @namespace    https://qkb111.github.io/kuaidi-project/
// @version      0.1.0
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
  const ttl = 180_000;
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
      if (selected && !/待取/.test(selected.innerText)) return;
      if (!/(?:追踪中|已签收|已退回)/u.test(text)) continue;
      if (!view.codes.length && !(view.empty && view.total === 0)) continue;
      const signature = JSON.stringify(view);
      stable = signature === last ? stable + 1 : 0;
      last = signature;
      if (stable < 2) continue;
      if (expected !== null && view.total !== null && view.total !== expected) {
        seen.clear();
        repeated = false;
      }
      if (view.total !== null) expected = view.total;
      for (const code of view.codes) seen.add(code);
      if (new Set(view.codes).size < view.codes.length) repeated = true;
      const matched = expected !== null && seen.size === expected && !repeated;
      state.campusResult = { id, codes: [...seen], total: expected, matched, at: Date.now() };
      await save(state);
      if (matched) return;
      nextScreen();
      await sleep(2200);
    }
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
    const login = element('button', '查看菜鸟登录或列表状态', 'soft-action');
    const badge = document.querySelector('.header-status');
    if (badge) badge.textContent = '本机同步';
    main.replaceChildren(back, heading, status, rows, refresh, login);

    let source, active;
    const close = () => { if (source && !source.closed) source.close(); source = null; };
    login.onclick = () => {
      if (typeof source?.focus === 'function') source.focus();
      else status.textContent = '请在浏览器标签列表切换到刚打开的菜鸟页面，再返回本页。';
    };
    window.addEventListener('pagehide', () => { active = null; close(); });

    async function sync() {
      close();
      const request = { id: crypto.randomUUID(), start: Date.now() };
      active = request.id;
      rows.replaceChildren();
      refresh.disabled = true;
      login.hidden = false;
      status.textContent = '正在读取本机菜鸟待取列表。首次使用时，可点下方按钮在官方页面登录。';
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
              rows.replaceChildren(...result.codes.map(code => element('p', code, 'detail-card')));
              status.textContent = result.matched
                ? '菜鸟显示待取 ' + result.total + ' 件，本次读取 ' + result.codes.length + ' 个码。'
                : '已读到 ' + result.codes.length + ' 个码，' +
                  (result.total === null ? '页面总数未知。' : '页面标注待取 ' + result.total + ' 件。') +
                  '完整性待核对，可打开菜鸟标签向下滚动。';
            }
            if (result.matched) return;
          }
          if (source?.closed) break;
          await sleep(600);
        }
        if (active === request.id && !gotRows) status.textContent = '没有取得可核对的列表。请确认同一浏览器的菜鸟页已登录，并显示「待取件」，再点刷新。';
      } catch {
        status.textContent = '浏览器组件未能完成同步，请重新打开本页。';
      } finally {
        if (active === request.id) {
          active = null;
          close();
          const state = (await ownTab()) || {};
          delete state.campusRequest;
          await save(state);
          login.hidden = true;
          refresh.disabled = false;
        }
      }
    }
    refresh.onclick = e => { if (e.isTrusted) sync(); };
    // The home card supplies a one-use, same-origin intent for automatic loading.
    const start = Number(sessionStorage.getItem('campusPickupClick'));
    sessionStorage.removeItem('campusPickupClick');
    if (start > Date.now() - 30_000 && start <= Date.now()) await sync();
    else { login.hidden = true; status.textContent = '点刷新，查看当前账号的待取件码。'; }
  }

  if (location.origin !== site) { readOfficialPage(); return; }
  if (location.pathname.endsWith('/pickup.html')) { showPickup(); return; }
  document.addEventListener('click', e => {
    const link = e.target.closest?.('a[href]');
    if (e.isTrusted && link?.href === site + '/kuaidi-project/pickup.html')
      sessionStorage.setItem('campusPickupClick', String(Date.now()));
  }, true);
})();
