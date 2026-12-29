/**
 * 取件码识别引擎（浏览器 / Node 通用）
 *
 * 移植自开源项目 PickupCodeGrabber：
 *   https://github.com/O-kai/Xiaomi-HyperOs-pickup-code-grabber
 *   Copyright (c) 2026 O-kai — MIT License（见仓库根目录 THIRD_PARTY_NOTICES.md）
 *
 * 对应上游版本：v4.3.0 / 规则 v14（2026-12-01）
 * 移植内容：PickupExtractor 的四层判定（TierA 锚点 / TierB 凭字 / TierC 夹取 /
 *          TierD 评分兜底）+ 语义排除 + 地点三策略；规则数据来自上游 rules/rules.json。
 *
 * 未移植：Android 侧的规则热更新、用户自定义规则、通知 Hook（网页端不需要）。
 *
 * 用法：
 *   const codes = PickupParser.extractCodes(text);   // ["582462", ...]
 *   const place = PickupParser.extractPlace(text);   // "南区店" 或 "—"
 *   PickupParser.looksLikePickup(text);              // true / false
 *   PickupParser.detectPlatform(text);               // cainiao / jd / ...
 */
(function (global) {
  'use strict';

  // 规则数据：直接搬运上游 rules/rules.json（v14），只保留引擎使用到的字段。
  const RULES = {
    version: 14,
    description: '取件码提取规则集 v14',
    featureWords: [
      '驿站', '快递柜', '丰巢', '菜鸟', '包裹', '取件', '取货', '自提',
      '到站', '送达', '兔喜', '妈妈驿站', '中邮', '熊猫快收', '收发室', '快递', '代收',
      '欢猫驿站', '驿收发', '驿小哥', '快宝', '小兵驿站', '邻里驿站', '菜鸟驿站',
    ],
    extraFeatureWords: [],
    actionWords: ['领取', '取出', '凭', '取件', '取货', '及时', '尽快', '速取', '凭码', '出示'],
    keywordAnchors: [
      '取件码', '取货码', '提货码', '提取码', '自提码', '凭码', '动态取件码', '取件号', '凭取件码',
      '取货号', '提货号', '收货码', '取件密码',
    ],
    byWords: ['凭', '出示'],
    byLookaheadWords: ['到', '至', '去', '取', '领', '票', '免', '可', '即', '立', '自', '请', '务', '来'],
    dashPattern: '(?:[A-Za-z]{1,2}-\\d{1,6})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){0,3}|(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){1,3}|(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})(?:-[A-Za-z]{1,2})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){1,2}',
    alnumPattern: '(?:[A-Za-z]?\\d{3,9}|(?=[A-Za-z0-9]*\\d[A-Za-z]\\d)[A-Za-z0-9]{4,8})',
    placePrefixes: ['已到站[，,包到至\\s]*', '已到达', '到达', '已送达', '送达', '已到', '到', '在', '至'],
    placeSuffixes: [
      '店', '站', '柜', '点', '自提', '快递', '门面房', '小平房', '中心',
      '驿站', '服务', '广场', '速递', '格口', '门店',
    ],
    placeRejectWords: ['包裹', '快件', '您的', '取件码', '取货码', '找店员', '找工作人员', '找店长', '问店员', '咨询店员', '找店'],
    placeNoisePrefixes: ['请'],
    placeTailVerbs: ['领', '取', '出', '拿', '收', '寄'],
    placeGenericWords: ['店', '站', '柜', '点', '门店', '驿站', '站点', '快递', '快递点', '快递站', '服务点'],
    placeTailNoiseWords: ['号码保护', '已加密', '加密', '点击查看', '详情', '退订', '回复', '客服', '咨询', '如有疑问', '谢谢', '红包', '免单', '券', '详情页'],
    negativeKeywords: [
      '卡券', '话费券', '红包', '积分', '商城', '兑换', '充值', '话费', '流量',
      '账户', '余额', '验证码', '银行', '信用卡', '贷款',
      '骑手', '外卖', '闪购', '免单', '客服', '退订',
      '实验室', '激光共聚焦', '生物',
      '已超', '滞留', '损坏', '延期', '保管费',
    ],
    excludeTailWords: ['号', '栋', '楼', '室', '层', '格', '元', '折', '天', '小时', '分钟', '秒', '岁', '次', '个', '件', '单', '米', '折券'],
    excludeTailPhrases: ['暂未', '已发货', '已发出', '已寄出', '已揽收', '已签收', '派送中', '运输中'],
    excludeHeadWords: [
      '超', '满', '过', '低至', '高达', '第', '共', '计', '约', '近', '余', '剩',
      '单号', '订单号', '订单', '运单', '快递单', '尾号',
      '韵达', '中通', '圆通', '申通', '顺丰', '邮政', 'EMS', '极兔', '德邦',
      '京东', '百世', '天天', '优速', '宅急送', '丰网', '速尔', '全峰', '国通',
    ],
    notifyOnlyPhrases: [
      '商品待取件提醒', '订单发货通知', '商品派送通知',
      '订单签收提醒', '订单物流', '订单已送达',
      '包裹已寄出', '骑士正在配送', '骑士已接单', '商家已接单',
      '商品退货提醒', '上门取件',
      '在途快递', '物流状态已更新', '客户拒收', '退货退款',
    ],
  };

  const P_TIME = /\d{1,2}:\d{2}/;
  const P_PHONE = /1[3-9]\d{9}/;

  const words = (list) => list.join('|');

  const R = {
    feature: new RegExp(words(RULES.featureWords.concat(RULES.extraFeatureWords || []))),
    action: new RegExp(words(RULES.actionWords)),
    keyword: new RegExp(
      '(?:' + words(RULES.keywordAnchors) + ')[为是：:\\s]*["\'“”「」《》【】\\[\\]（）()\\s\\-—–]*'
      + '([A-Za-z0-9-]{3,20}(?:\\s*[,，、;；]\\s*[A-Za-z0-9-]{3,20})*)'
    ),
    by: new RegExp(
      '(?:' + words(RULES.byWords) + ')[\\s"\'“”「」《》【】\\[\\]]*'
      + '(' + codeAtom() + '(?:\\s*[,，、;；]\\s*' + codeAtom() + ')*)'
      + '(?=[\\s"\'“”「」《》【】\\[\\]，。,]|[等均都]|[' + lookaheadChars() + ']|$)'
    ),
    anyToken: new RegExp('(?<![A-Za-z0-9])(' + codeAtom() + ')(?![A-Za-z0-9-])', 'g'),
    codeToTake: new RegExp(
      '(?<![A-Za-z0-9-])(' + codeAtom() + ')(?![A-Za-z0-9-])[^，。；]{0,4}?(?:到|至)[^，。；]{2,30}?取'
    ),
    negative: new RegExp(words(RULES.negativeKeywords)),
    notifyOnly: new RegExp(words(RULES.notifyOnlyPhrases)),
    url: new RegExp('https?://\\S+', 'g'),
    maskedPhone: new RegExp('1[3-9]\\d\\*{2,}\\d{2,4}', 'g'),
    place: new RegExp('(?:已到达|到达|已到|到|至)([\\u4e00-\\u9fa5A-Za-z0-9]{2,30}?)(?=取|领取|取件|取货|，|。|,|$)'),
    placeFallback: new RegExp('(?:' + words(RULES.placePrefixes) + ')([\\u4e00-\\u9fa5A-Za-z0-9]{2,30}?(?:' + words(RULES.placeSuffixes) + '))'),
  };

  function codeAtom() {
    return '(?:' + RULES.dashPattern + '|' + RULES.alnumPattern + ')';
  }

  function lookaheadChars() {
    return (RULES.byLookaheadWords && RULES.byLookaheadWords.length
      ? RULES.byLookaheadWords.join('')
      : '到去取领取票至');
  }

  const dashShape = new RegExp('^(?:' + RULES.dashPattern + ')$');
  const alnumShape = new RegExp('^' + RULES.alnumPattern + '$');

  function containsAny(text, list) {
    if (!text || !list) return false;
    return list.some((w) => w && text.includes(w));
  }

  function validCode(tok) {
    if (!tok || tok.length > 20) return false;
    return dashShape.test(tok) || alnumShape.test(tok);
  }

  function isExcludedToken(tok, start, end, body) {
    // 1) URL 内的数字
    for (const m of body.matchAll(R.url)) {
      if (start >= m.index && start < m.index + m[0].length) return true;
    }
    // 2) 掩码手机号附近
    for (const m of body.matchAll(R.maskedPhone)) {
      if (start >= m.index - 2 && start <= m.index + m[0].length + 2) return true;
    }
    // 3) 后接量词/单位/时间
    const tail = body.slice(end, Math.min(body.length, end + 4));
    if (RULES.excludeTailWords.some((w) => w && tail.startsWith(w))) return true;
    // 3.5) 可分隔的尾词短语
    let p = end;
    while (p < body.length && ' \u3000,，、:：'.includes(body[p])) p += 1;
    const after = body.slice(p, Math.min(body.length, p + 6));
    if (RULES.excludeTailPhrases.some((ph) => ph && after.startsWith(ph))) return true;
    // 4) 前接修饰语/单号类
    const head = body.slice(Math.max(0, start - 6), start);
    if (RULES.excludeHeadWords.some((w) => w && head.endsWith(w))) return true;
    // 5) 时间形
    if (body[end] === ':') return true;
    // 6) 完整手机号
    if (tok.length === 11 && P_PHONE.test(tok)) return true;
    // 7) 紧邻 * 号
    if (start > 0 && body[start - 1] === '*') return true;
    return false;
  }

  function addIfValid(out, tok) {
    if (validCode(tok)) out.add(tok);
  }

  function addIfValidSemantic(out, tok, start, end, body) {
    if (!validCode(tok)) return;
    if (isExcludedToken(tok, start, end, body)) return;
    out.add(tok);
  }

  function addCluster(out, cluster, clusterStart, body) {
    if (!cluster) return;
    const from = Math.max(0, clusterStart);
    for (const tok of cluster.split(/[,，、;；\s]+/)) {
      if (!tok) continue;
      const idx = body.indexOf(tok, from);
      if (idx >= 0) {
        addIfValidSemantic(out, tok, idx, idx + tok.length, body);
      } else {
        addIfValid(out, tok);
      }
    }
  }

  function isAnchorCluster(cluster) {
    if (!cluster) return false;
    return cluster.split(/[,，、;；\s]+/).some((tok) => validCode(tok));
  }

  function isNotifyOnly(body) {
    if (!R.notifyOnly.test(body)) return false;
    for (const m of body.matchAll(new RegExp(R.keyword.source, 'g'))) {
      if (isAnchorCluster(m[1])) return false;
    }
    for (const m of body.matchAll(new RegExp(R.by.source, 'g'))) {
      if (isAnchorCluster(m[1])) return false;
    }
    return true;
  }

  function windowText(body, start, end, width) {
    return body.slice(Math.max(0, start - width), Math.min(body.length, end + width));
  }

  function extractCodes(body, sender) {
    const out = new Set();
    if (!body) return [];

    if (isNotifyOnly(body)) return [];
    if (!R.feature.test(body)) return [];

    // TierA：关键词锚定
    for (const m of body.matchAll(new RegExp(R.keyword.source, 'g'))) {
      const cluster = m[1];
      const start = m.index + m[0].length - cluster.length;
      addCluster(out, cluster, start, body);
    }

    // TierB：凭 / 出示 + 码
    for (const m of body.matchAll(new RegExp(R.by.source, 'g'))) {
      const cluster = m[1];
      if (!cluster) continue;
      const start = m.index + m[0].length - cluster.length;
      addCluster(out, cluster, start, body);
    }

    // TierC：码…到/至…取
    if (out.size === 0) {
      for (const m of body.matchAll(new RegExp(R.codeToTake.source, 'g'))) {
        addIfValid(out, m[1]);
      }
    }

    // TierD：弱兜底评分
    if (out.size === 0) {
      if (R.negative.test(body)) return [];
      for (const m of body.matchAll(R.anyToken)) {
        const tok = m[1];
        const start = m.index;
        const end = m.index + tok.length;
        if (!validCode(tok)) continue;
        if (isExcludedToken(tok, start, end, body)) continue;
        let score = 0;
        const win = windowText(body, start, end, 24);
        if (R.feature.test(win)) score += 2;
        if (R.action.test(win)) score += 2;
        if (dashShape.test(tok)) score += 1;
        if (/^\d{6,9}$/.test(tok)) score += 1;
        if (score >= 4) out.add(tok);
      }
    }

    return [...out];
  }

  function plausiblePlaceName(text) {
    if (!text) return false;
    const t = text.trim();
    if (t.length < 2 || t.length > 40) return false;
    if (containsAny(t, RULES.placeRejectWords)) return false;
    if (RULES.placeNoisePrefixes.some((p) => p && t.startsWith(p))) return false;

    let core = t;
    const verbChars = RULES.placeTailVerbs.join('').replace(/[\\\]^-]/g, '\\$&');
    if (verbChars) core = t.replace(new RegExp('[' + verbChars + ']+$'), '');
    if (core.length < 2) return false;
    if (RULES.placeGenericWords.includes(core)) return false;
    return true;
  }

  function looksLikePlace(tail) {
    if (containsAny(tail, RULES.placeTailNoiseWords)) return false;
    return RULES.placeSuffixes.some((suf) => suf && tail.includes(suf));
  }

  function extractPlace(body, sender) {
    if (!body) return '—';

    // 策略1：动词夹取（不合格继续找下一处）
    for (const m of body.matchAll(new RegExp(R.place.source, 'g'))) {
      const cand = m[1];
      if (cand && cand.length >= 2 && plausiblePlaceName(cand)) return cand;
    }

    // 策略2：前缀 + 后缀词表
    for (const m of body.matchAll(new RegExp(R.placeFallback.source, 'g'))) {
      const cand = m[1];
      if (cand && plausiblePlaceName(cand)) return cand;
    }

    // 策略3：最后一个合法码之后的尾段
    let lastEnd = -1;
    for (const m of body.matchAll(R.anyToken)) {
      if (validCode(m[1])) lastEnd = m.index + m[0].length;
    }
    if (lastEnd > 0 && lastEnd < body.length) {
      const tail = body
        .slice(lastEnd)
        .replace(/^[，,。；;、\s】》」）)\]]+/, '')
        .trim();
      if (tail.length >= 2 && tail.length <= 40 && plausiblePlaceName(tail) && looksLikePlace(tail)) {
        return tail;
      }
    }

    return '—';
  }

  function looksLikePickup(body) {
    if (!body) return false;
    if (isNotifyOnly(body)) return false;
    if (!R.feature.test(body)) return false;
    return new RegExp(R.anyToken.source).test(body);
  }

  function detectPlatform(text) {
    const s = String(text || '');
    if (/菜鸟|淘宝|天猫|裹裹/.test(s)) return 'cainiao';
    if (/京东|京喜/.test(s)) return 'jd';
    if (/丰巢/.test(s)) return 'fengchao';
    if (/顺丰/.test(s)) return 'sf';
    if (/拼多多/.test(s)) return 'pdd';
    if (/抖音/.test(s)) return 'douyin';
    return 'other';
  }

  const api = {
    extractCodes,
    extractPlace,
    looksLikePickup,
    detectPlatform,
    validCode: (tok) => validCode(tok),
    rulesVersion: RULES.version,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PickupParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);