(() => {
  const path = '/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home';
  if (location.origin !== 'https://pages-fast.m.taobao.com' || location.pathname !== path) return null;
  const text = document.body?.innerText?.normalize('NFKC') || '';
  if (/您需要登录才能继续访问|请补全本机号码后登录|本机号码一键登录/u.test(text)) return {login: true};
  const heading = text.match(/(?:^|\n)\s*待取件[ \t]*(?:\n[ \t]*)?\(?(\d+)\)?(?=\s|追踪中|已签收|$)/u);
  const selected = document.querySelector('[role="tab"][aria-selected="true"]');
  if (selected && /追踪中|已签收|已退回/.test(selected.innerText)) return null;
  const codes = [];
  for (const row of text.split(/\r?\n/)) {
    const match = row.trim().match(/^(?:取件码\s*:?\s*)?(\d{1,3}\s*[-－–]\s*\d{1,2}\s*[-－–]\s*\d{4,5})$/u);
    if (match) codes.push(match[1].replace(/\s/g, '').replace(/[－–]/g, '-'));
  }
  const empty = /暂无待取(?:件|包裹)|没有待取(?:件|包裹)/u.test(text);
  if (!heading && !(empty || (codes.length && text.includes('待取件')))) return null;
  return {total: heading ? Number(heading[1]) : (empty ? 0 : -1), codes, empty};
})()
