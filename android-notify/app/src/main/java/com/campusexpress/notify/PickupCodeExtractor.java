package com.campusexpress.notify;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 取件码识别引擎（纯 Java，无 Android 依赖，可在 JVM 上单测）。
 *
 * 移植自开源项目 PickupCodeGrabber（MIT）：
 *   https://github.com/O-kai/Xiaomi-HyperOs-pickup-code-grabber
 *   Copyright (c) 2026 O-kai
 * 规则版本：v14（2026-12-01）
 *
 * 与网页端 js/pickup-parser.js 保持同一套判定：
 *   TierA 锚点 / TierB 凭字 / TierC 夹取 / TierD 评分兜底 + 语义排除 + 地点三策略。
 * 已移除：Android Context、规则热更新、用户自定义规则、通知 Hook。
 */
public final class PickupCodeExtractor {

    private static final List<String> FEATURE_WORDS = Arrays.asList(
            "驿站", "快递柜", "丰巢", "菜鸟", "包裹", "取件", "取货", "自提",
            "到站", "送达", "兔喜", "妈妈驿站", "中邮", "熊猫快收", "收发室", "快递", "代收",
            "欢猫驿站", "驿收发", "驿小哥", "快宝", "小兵驿站", "邻里驿站", "菜鸟驿站");

    private static final List<String> ACTION_WORDS = Arrays.asList(
            "领取", "取出", "凭", "取件", "取货", "及时", "尽快", "速取", "凭码", "出示");

    private static final List<String> KEYWORD_ANCHORS = Arrays.asList(
            "取件码", "取货码", "提货码", "提取码", "自提码", "凭码", "动态取件码", "取件号", "凭取件码",
            "取货号", "提货号", "收货码", "取件密码");

    private static final List<String> BY_WORDS = Arrays.asList("凭", "出示");

    private static final List<String> BY_LOOKAHEAD_WORDS = Arrays.asList(
            "到", "至", "去", "取", "领", "票", "免", "可", "即", "立", "自", "请", "务", "来");

    private static final String DASH =
            "(?:[A-Za-z]{1,2}-\\d{1,6})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){0,3}"
            + "|(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){1,3}"
            + "|(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})(?:-[A-Za-z]{1,2})(?:-(?:[A-Za-z]{1,2}-\\d{1,6}|[A-Za-z]{0,2}\\d{1,6})){1,2}";

    private static final String ALNUM =
            "(?:[A-Za-z]?\\d{3,9}|(?=[A-Za-z0-9]*\\d[A-Za-z]\\d)[A-Za-z0-9]{4,8})";

    private static final String CODE_ATOM = "(?:" + DASH + "|" + ALNUM + ")";

    private static final List<String> PLACE_PREFIXES = Arrays.asList(
            "已到站[，,包到至\\s]*", "已到达", "到达", "已送达", "送达", "已到", "到", "在", "至");

    private static final List<String> PLACE_SUFFIXES = Arrays.asList(
            "店", "站", "柜", "点", "自提", "快递", "门面房", "小平房", "中心",
            "驿站", "服务", "广场", "速递", "格口", "门店");

    private static final List<String> PLACE_REJECT_WORDS = Arrays.asList(
            "包裹", "快件", "您的", "取件码", "取货码",
            "找店员", "找工作人员", "找店长", "问店员", "咨询店员", "找店");

    private static final List<String> PLACE_NOISE_PREFIXES = Arrays.asList("请");

    private static final List<String> PLACE_TAIL_VERBS = Arrays.asList("领", "取", "出", "拿", "收", "寄");

    private static final List<String> PLACE_GENERIC_WORDS = Arrays.asList(
            "店", "站", "柜", "点", "门店", "驿站", "站点",
            "快递", "快递点", "快递站", "服务点");

    private static final List<String> PLACE_TAIL_NOISE_WORDS = Arrays.asList(
            "号码保护", "已加密", "加密", "点击查看", "详情", "退订", "回复",
            "客服", "咨询", "如有疑问", "谢谢", "红包", "免单", "券", "详情页");

    private static final List<String> NEGATIVE_KEYWORDS = Arrays.asList(
            "卡券", "话费券", "红包", "积分", "商城", "兑换", "充值", "话费", "流量",
            "账户", "余额", "验证码", "银行", "信用卡", "贷款",
            "骑手", "外卖", "闪购", "免单", "客服", "退订",
            "实验室", "激光共聚焦", "生物",
            "已超", "滞留", "损坏", "延期", "保管费");

    private static final List<String> EXCLUDE_TAIL_WORDS = Arrays.asList(
            "号", "栋", "楼", "室", "层", "格", "元", "折", "天", "小时", "分钟", "秒",
            "岁", "次", "个", "件", "单", "米", "折券");

    private static final List<String> EXCLUDE_TAIL_PHRASES = Arrays.asList(
            "暂未", "已发货", "已发出", "已寄出", "已揽收", "已签收", "派送中", "运输中");

    private static final List<String> EXCLUDE_HEAD_WORDS = Arrays.asList(
            "超", "满", "过", "低至", "高达", "第", "共", "计", "约", "近", "余", "剩",
            "单号", "订单号", "订单", "运单", "快递单", "尾号",
            "韵达", "中通", "圆通", "申通", "顺丰", "邮政", "EMS", "极兔", "德邦",
            "京东", "百世", "天天", "优速", "宅急送", "丰网", "速尔", "全峰", "国通");

    private static final List<String> NOTIFY_ONLY_PHRASES = Arrays.asList(
            "商品待取件提醒", "订单发货通知", "商品派送通知",
            "订单签收提醒", "订单物流", "订单已送达",
            "包裹已寄出", "骑士正在配送", "骑士已接单", "商家已接单",
            "商品退货提醒", "上门取件",
            "在途快递", "物流状态已更新", "客户拒收", "退货退款");

    private static final Pattern FEATURE = Pattern.compile(join(FEATURE_WORDS));
    private static final Pattern ACTION = Pattern.compile(join(ACTION_WORDS));

    private static final Pattern KEYWORD = Pattern.compile(
            "(?:" + join(KEYWORD_ANCHORS) + ")[为是：:\\s]*[\"'“”「」《》【】\\[\\]（）()\\s\\-—–]*"
            + "([A-Za-z0-9-]{3,20}(?:\\s*[,，、;；]\\s*[A-Za-z0-9-]{3,20})*)");

    private static final Pattern BY = Pattern.compile(
            "(?:" + join(BY_WORDS) + ")[\\s\"'“”「」《》【】\\[\\]]*"
            + "(" + CODE_ATOM + "(?:\\s*[,，、;；]\\s*" + CODE_ATOM + ")*)"
            + "(?=[\\s\"'“”「」《》【】\\[\\]，。,]|[等均都]|[" + String.join("", BY_LOOKAHEAD_WORDS) + "]|$)");

    private static final Pattern ANY_TOKEN = Pattern.compile(
            "(?<![A-Za-z0-9])(" + CODE_ATOM + ")(?![A-Za-z0-9-])");

    private static final Pattern CODE_TO_TAKE = Pattern.compile(
            "(?<![A-Za-z0-9-])(" + CODE_ATOM + ")(?![A-Za-z0-9-])[^，。；]{0,4}?(?:到|至)[^，。；]{2,30}?取");

    private static final Pattern PLACE = Pattern.compile(
            "(?:已到达|到达|已到|到|至)([\\u4e00-\\u9fa5A-Za-z0-9]{2,30}?)(?=取|领取|取件|取货|，|。|,|$)");

    private static final Pattern PLACE_FALLBACK = Pattern.compile(
            "(?:" + join(PLACE_PREFIXES) + ")([\\u4e00-\\u9fa5A-Za-z0-9]{2,30}?(?:" + join(PLACE_SUFFIXES) + "))");

    private static final Pattern PLACE_TAIL_VERB = Pattern.compile("[领取出拿收寄]+$");
    private static final Pattern NEGATIVE = Pattern.compile(join(NEGATIVE_KEYWORDS));
    private static final Pattern NOTIFY_ONLY = Pattern.compile(join(NOTIFY_ONLY_PHRASES));
    private static final Pattern URL = Pattern.compile("https?://\\S+");
    private static final Pattern MASKED_PHONE = Pattern.compile("1[3-9]\\d\\*{2,}\\d{2,4}");
    private static final Pattern PHONE = Pattern.compile("1[3-9]\\d{9}");
    private static final Pattern DASH_SHAPE = Pattern.compile(DASH);
    private static final Pattern ALNUM_SHAPE = Pattern.compile(ALNUM);

    private PickupCodeExtractor() {
    }

    private static String join(List<String> words) {
        return String.join("|", words);
    }

    /** 提取全部取件码（保持出现顺序、自动去重） */
    public static List<String> extractCodes(String body) {
        Set<String> out = new LinkedHashSet<>();
        if (body == null || body.isEmpty()) return new ArrayList<>();

        if (isNotifyOnly(body)) return new ArrayList<>(out);
        if (!FEATURE.matcher(body).find()) return new ArrayList<>(out);

        // TierA：关键词锚定
        Matcher a = KEYWORD.matcher(body);
        while (a.find()) {
            addCluster(out, a.group(1), a.start(1), body);
        }

        // TierB：凭 / 出示 + 码
        Matcher b = BY.matcher(body);
        while (b.find()) {
            String cluster = b.group(1);
            if (cluster != null) addCluster(out, cluster, b.start(1), body);
        }

        // TierC：码…到/至…取
        if (out.isEmpty()) {
            Matcher c = CODE_TO_TAKE.matcher(body);
            while (c.find()) {
                addIfValid(out, c.group(1));
            }
        }

        // TierD：弱兜底评分
        if (out.isEmpty()) {
            if (NEGATIVE.matcher(body).find()) return new ArrayList<>(out);

            Matcher d = ANY_TOKEN.matcher(body);
            while (d.find()) {
                String tok = d.group(1);
                int start = d.start();
                int end = d.end();
                if (!validCode(tok)) continue;
                if (isExcludedToken(tok, start, end, body)) continue;

                int score = 0;
                String win = window(body, start, end, 24);
                if (FEATURE.matcher(win).find()) score += 2;
                if (ACTION.matcher(win).find()) score += 2;
                if (DASH_SHAPE.matcher(tok).matches()) score += 1;
                if (tok.matches("\\d{6,9}")) score += 1;
                if (score >= 4) out.add(tok);
            }
        }

        return new ArrayList<>(out);
    }

    private static void addCluster(Set<String> out, String cluster, int clusterStart, String body) {
        if (cluster == null) return;
        int from = Math.max(0, clusterStart);
        for (String tok : cluster.split("[,，、;；\\s]+")) {
            if (tok.isEmpty()) continue;
            int idx = body.indexOf(tok, from);
            if (idx >= 0) {
                addIfValidSemantic(out, tok, idx, idx + tok.length(), body);
            } else {
                addIfValid(out, tok);
            }
        }
    }

    private static void addIfValid(Set<String> out, String tok) {
        if (tok != null && validCode(tok)) out.add(tok);
    }

    private static void addIfValidSemantic(Set<String> out, String tok, int start, int end, String body) {
        if (tok == null || !validCode(tok)) return;
        if (isExcludedToken(tok, start, end, body)) return;
        out.add(tok);
    }

    private static boolean validCode(String tok) {
        if (tok == null || tok.isEmpty() || tok.length() > 20) return false;
        return DASH_SHAPE.matcher(tok).matches() || ALNUM_SHAPE.matcher(tok).matches();
    }

    private static boolean isExcludedToken(String tok, int start, int end, String body) {
        Matcher um = URL.matcher(body);
        while (um.find()) {
            if (start >= um.start() && start < um.end()) return true;
        }

        Matcher pm = MASKED_PHONE.matcher(body);
        while (pm.find()) {
            if (start >= pm.start() - 2 && start <= pm.end() + 2) return true;
        }

        String tail = body.substring(end, Math.min(body.length(), end + 4));
        for (String w : EXCLUDE_TAIL_WORDS) {
            if (!w.isEmpty() && tail.startsWith(w)) return true;
        }

        int p = end;
        while (p < body.length() && " \u3000,，、:：".indexOf(body.charAt(p)) >= 0) p++;
        String after = body.substring(p, Math.min(body.length(), p + 6));
        for (String ph : EXCLUDE_TAIL_PHRASES) {
            if (ph != null && !ph.isEmpty() && after.startsWith(ph)) return true;
        }

        String head = body.substring(Math.max(0, start - 6), start);
        for (String w : EXCLUDE_HEAD_WORDS) {
            if (!w.isEmpty() && head.endsWith(w)) return true;
        }

        if (end < body.length() && body.charAt(end) == ':') return true;
        if (tok.length() == 11 && PHONE.matcher(tok).matches()) return true;
        return start > 0 && body.charAt(start - 1) == '*';
    }

    private static boolean isNotifyOnly(String body) {
        if (!NOTIFY_ONLY.matcher(body).find()) return false;

        Matcher a = KEYWORD.matcher(body);
        while (a.find()) {
            if (isAnchorCluster(a.group(1))) return false;
        }
        Matcher b = BY.matcher(body);
        while (b.find()) {
            if (isAnchorCluster(b.group(1))) return false;
        }
        return true;
    }

    private static boolean isAnchorCluster(String cluster) {
        if (cluster == null) return false;
        for (String tok : cluster.split("[,，、;；\\s]+")) {
            if (validCode(tok)) return true;
        }
        return false;
    }

    private static String window(String s, int start, int end, int w) {
        int from = Math.max(0, start - w);
        int to = Math.min(s.length(), end + w);
        return s.substring(from, to);
    }

    /** 地点三策略：动词夹取 → 前后缀词表 → 最后一个码之后的尾段 */
    public static String extractPlace(String body) {
        if (body == null || body.isEmpty()) return "—";

        Matcher m1 = PLACE.matcher(body);
        while (m1.find()) {
            String cand = m1.group(1);
            if (cand != null && cand.length() >= 2 && plausiblePlaceName(cand)) return cand;
        }

        Matcher m2 = PLACE_FALLBACK.matcher(body);
        while (m2.find()) {
            String cand = m2.group(1);
            if (cand != null && plausiblePlaceName(cand)) return cand;
        }

        int lastEnd = -1;
        Matcher m3 = ANY_TOKEN.matcher(body);
        while (m3.find()) {
            if (validCode(m3.group(1))) lastEnd = m3.end();
        }
        if (lastEnd > 0 && lastEnd < body.length()) {
            String tail = body.substring(lastEnd)
                    .replaceFirst("^[，,。；;、\\s】》」）)\\]]+", "")
                    .trim();
            if (tail.length() >= 2 && tail.length() <= 40
                    && plausiblePlaceName(tail) && looksLikePlace(tail)) {
                return tail;
            }
        }
        return "—";
    }

    private static boolean plausiblePlaceName(String s) {
        if (s == null) return false;
        String t = s.trim();
        if (t.length() < 2 || t.length() > 40) return false;
        if (containsAny(t, PLACE_REJECT_WORDS)) return false;

        for (String p : PLACE_NOISE_PREFIXES) {
            if (p != null && !p.isEmpty() && t.startsWith(p)) return false;
        }

        String core = PLACE_TAIL_VERB.matcher(t).replaceAll("");
        if (core.length() < 2) return false;
        return !PLACE_GENERIC_WORDS.contains(core);
    }

    private static boolean containsAny(String s, List<String> words) {
        if (s == null) return false;
        for (String w : words) {
            if (w != null && !w.isEmpty() && s.contains(w)) return true;
        }
        return false;
    }

    private static boolean looksLikePlace(String tail) {
        if (containsAny(tail, PLACE_TAIL_NOISE_WORDS)) return false;
        for (String suf : PLACE_SUFFIXES) {
            if (!suf.isEmpty() && tail.contains(suf)) return true;
        }
        return false;
    }

    /** 快速预检：是否像取件通知（用于调试/测试） */
    public static boolean looksLikePickup(String body) {
        if (body == null || body.isEmpty()) return false;
        if (isNotifyOnly(body)) return false;
        if (!FEATURE.matcher(body).find()) return false;
        return ANY_TOKEN.matcher(body).find();
    }

    /** 根据通知文本猜测平台（与网页端 detectPlatform 一致） */
    public static String detectPlatform(String text) {
        String s = text == null ? "" : text;
        if (s.matches("(?s).*(菜鸟|淘宝|天猫|裹裹).*")) return "cainiao";
        if (s.matches("(?s).*(京东|京喜).*")) return "jd";
        if (s.matches("(?s).*丰巢.*")) return "fengchao";
        if (s.matches("(?s).*顺丰.*")) return "sf";
        if (s.matches("(?s).*拼多多.*")) return "pdd";
        if (s.matches("(?s).*抖音.*")) return "douyin";
        return "other";
    }
}