import type { HotSourceItem } from "@/lib/hotSources";

export const HOT_RULE_VERSION = "2026-11-30-v1";
export const HOT_SNAPSHOT_AT = "2026-11-30T12:05:00+08:00";

export function formatShanghaiTimestamp(now = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}:${read("second")}+08:00`;
}

export type HotZone = "zh" | "en";

export interface ScoreBreakdown {
  H: number;
  F: number;
  W: number;
  G: number;
  T: number;
  R: number;
}

export interface RecommendCard {
  topic_id: string;
  title: string;
  zone: HotZone;
  cross_zone: boolean;
  related_topic_id?: string;
  rank_sources: string[];
  heat_display: string;
  platform_tag?: string;
  english_priority_tags: string[];
  url: string;
  url_type: NonNullable<HotSourceItem["url_type"]>;
  published_at?: string;
  score: number;
  score_breakdown: ScoreBreakdown;
  why: string;
  suggested_angle: string;
  risk_flags: string[];
  battlefield: string;
  content_mode_hint: "X 长文";
  benchmark_ref?: string;
  rule_version: typeof HOT_RULE_VERSION;
  snapshot_at: string;
}

export interface FilteredHotTopic {
  title: string;
  zone: HotZone;
  reason:
    | "entertainment"
    | "sports"
    | "low_writability"
    | "high_politics"
    | "accusation"
    | "unverified"
    | "no_url"
    | "caution_no_benchmark"
    | "below_threshold";
  detail: string;
}

export interface HotRecommendResult {
  rule_version: typeof HOT_RULE_VERSION;
  snapshot_at: string;
  zh: RecommendCard[];
  en: RecommendCard[];
  filtered: FilteredHotTopic[];
}

type FilterReason = FilteredHotTopic["reason"];

interface Profile {
  id: string;
  label: string;
  w: number;
  g: number;
  t: number;
  r: number;
  angle: string;
  gap: string;
  fit: string;
  risk: string;
  filter?: FilterReason;
  filterDetail?: string;
}

const PROFILES: Record<string, Profile> = {
  shenzhou: {
    id: "shenzhou",
    label: "神舟二十三号返回与出舱细节",
    w: 4,
    g: 4,
    t: 4,
    r: 0,
    angle: "用一条可核对的细节（出舱、返回窗口或恢复周期）把流程讲清楚",
    gap: "出舱、返回后恢复和换船这些细节还没写成一条时间线",
    fit: "适合写成中文 X 长文里的细节时间线，不当成英文区题目",
    risk: "无",
  },
  "tv-ads": {
    id: "tv-ads",
    label: "小米、海信、海尔回应电视仍有开机广告",
    w: 4,
    g: 4,
    t: 4,
    r: 0,
    angle: "对照三家公开回应，把用户实际能关掉的路径写清楚",
    gap: "开机广告能不能关、三家口径差在哪，还是旧题新热",
    fit: "适合写成中文 X 长文，需标明热度来自中文平台",
    risk: "无",
  },
  crosswalk: {
    id: "crosswalk",
    label: "34 米人行横道绿灯仅 12 秒：如何确定更合理的行人通行时间",
    w: 5,
    g: 4,
    t: 5,
    r: 0.5,
    angle: "过街时间应怎么计算、现有规定缺哪一步",
    gap: "信息差在通行时间怎么计算，不在重复案情",
    fit: "适合把个案写成规则，并明确这不是英文区默认题",
    risk: "涉及伤亡，不写消费悲剧",
  },
  weather: {
    id: "weather",
    label: "暖冬 / 「坏回暖」，南方多省或达 30℃",
    w: 3,
    g: 3,
    t: 3,
    r: 0,
    angle: "这轮回暖会持续多久、对出行和供暖意味着什么，用可核对的预报",
    gap: "可核对的预报和持续天数，而不是空泛气候评论",
    fit: "适合短解释加生活影响",
    risk: "无",
  },
  industry: {
    id: "industry",
    label: "阿斯麦「卖老设备保代差」与张朝阳称庆幸没做大模型",
    w: 5,
    g: 4,
    t: 5,
    r: 0.5,
    angle: "把表态还原成可反驳的命题，不写禁运内幕",
    gap: "代差逻辑是否成立、大模型投入边界在哪",
    fit: "适合中文 X 长文里的产业问答，英文区不自动入库",
    risk: "出口管制细节不可臆测",
  },
  inbox: {
    id: "inbox",
    label: "Why I can't sell you a €1 email inbox",
    w: 5,
    g: 4,
    t: 4,
    r: 0,
    angle: "从滥用、成本与基础设施解释便宜通信为什么规模化不了",
    gap: "1 欧元邮箱卖不成的成本结构还没被写成可反驳判断",
    fit: "适合行业新闻长贴，未命中英文优先标签",
    risk: "无",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic 理论密码分析进展，以及 AI 科研/数学边界",
    w: 5,
    g: 5,
    t: 4,
    r: 0.5,
    angle: "把能力进展和动机指控分开",
    gap: "突破到底改了哪条边界，还没和指控分开",
    fit: "适合写成可反驳的英文 X 长文",
    risk: "写作前要找可核对的一手表述，不得写成已证实蓄意破坏",
  },
  dwarf: {
    id: "dwarf",
    label: "Claude and I found a dwarf planet candidate",
    w: 5,
    g: 4,
    t: 4,
    r: 0,
    angle: "明确工具做了哪一步、人做了哪一步",
    gap: "发现流程里工具和人的分工还容易被写成能力神话",
    fit: "适合写成工具边界清楚的英文解释长贴",
    risk: "无",
  },
  sports: {
    id: "sports",
    label: "中国男篮加时不敌黎巴嫩",
    w: 2,
    g: 1,
    t: 2,
    r: 0,
    angle: "待细化",
    gap: "赛后情绪之外没有新的规则信息",
    fit: "最多短复盘，不当英文 X 主线",
    risk: "无",
    filter: "sports",
    filterDetail: "赛后情绪盘，不进默认前 8，也不当英文 X 主线",
  },
  daigou: {
    id: "daigou",
    label: "05 后女大学生反向代购月入 6 万多",
    w: 1,
    g: 1,
    t: 1,
    r: 0.5,
    angle: "待细化",
    gap: "收入数字未经核对",
    fit: "单源猎奇，热度不能单独决定推荐",
    risk: "数字未经核对，容易滑向炫耀或灰产",
    filter: "low_writability",
    filterDetail: "单源猎奇，热度不能单独决定推荐",
  },
  default: {
    id: "default",
    label: "",
    w: 2,
    g: 2,
    t: 2,
    r: 0,
    angle: "待细化",
    gap: "目前只看到标题，还没有可核对的机制",
    fit: "先观察，不因为在榜就写成主线",
    risk: "无",
  },
};

const VETO: Array<{ test: RegExp; reason: FilterReason; detail: string }> = [
  {
    test: /霍家|伊能静|何洁|恋情|饭圈|儿媳|综艺/,
    reason: "entertainment",
    detail: "纯娱乐八卦、恋情或饭圈，不进推荐",
  },
  { test: /金正恩/, reason: "high_politics", detail: "时政高层默认不进前 8" },
  { test: /间谍|婚外情/, reason: "accusation", detail: "指控性标题不能当钩子" },
  { test: /被曝|出兵了/, reason: "unverified", detail: "未核实指控或易误导标题，不进推荐" },
  {
    test: /黄仁勋|Jensen Huang|Huang hearing/i,
    reason: "caution_no_benchmark",
    detail: "黄仁勋复职行情需要先有合格英文长文对标，短讯和指控标题都不能当标杆",
  },
];

function topicOf(title: string): { key: string; profile: Profile } | null {
  if (/男篮|黎巴嫩|杨鸣|郭士强/.test(title)) return { key: "sports", profile: PROFILES.sports };
  if (/月入|反向代购|05后|05 后/.test(title)) return { key: "daigou", profile: PROFILES.daigou };
  if (/人行横道|绿灯|通行时间|过街/.test(title)) return { key: "crosswalk", profile: PROFILES.crosswalk };
  if (/阿斯麦|张朝阳|代差|没做大模型/.test(title)) return { key: "industry", profile: PROFILES.industry };
  if (/开机广告/.test(title)) return { key: "tv-ads", profile: PROFILES["tv-ads"] };
  if (/神舟|航天员|出舱|在轨/.test(title)) return { key: "shenzhou", profile: PROFILES.shenzhou };
  if (/暖冬|回暖|前冬/.test(title)) return { key: "weather", profile: PROFILES.weather };
  if (/dwarf planet|矮行星/i.test(title)) return { key: "dwarf", profile: PROFILES.dwarf };
  if (/email inbox|€1|eur1/i.test(title)) return { key: "inbox", profile: PROFILES.inbox };
  if (/anthropic|cryptanalysis|密码分析|数学边界/i.test(title)) {
    return { key: "anthropic", profile: PROFILES.anthropic };
  }
  return null;
}

function classify(title: string): { key: string; profile: Profile; veto?: (typeof VETO)[number] } {
  const topic = topicOf(title);
  const veto = VETO.find((item) => item.test.test(title));
  if (topic) return { ...topic, veto };
  if (veto) {
    return {
      key: `veto:${veto.reason}:${normalizeTitle(title).slice(0, 24)}`,
      profile: PROFILES.default,
      veto,
    };
  }
  return { key: normalizeTitle(title), profile: PROFILES.default };
}

function normalizeTitle(title: string): string {
  return title
    .replace(/如何评价|怎么看|圆满成功！?/g, "")
    .replace(/[#＃「」“”"'‘’《》【】［\]（）()，。！？、,.!?:：\s]/g, "")
    .toLowerCase()
    .slice(0, 48);
}

export function zoneForSource(source: string): HotZone | null {
  if (source === "Hacker News" || source === "Google News 英文") return "en";
  if (
    source === "微博热搜" ||
    source === "百度热搜" ||
    source === "知乎热榜" ||
    source === "Google News 中文"
  ) {
    return "zh";
  }
  return null;
}

function priorityTags(title: string): string[] {
  const tags: string[] = [];
  if (/lean|riemann|黎曼|cryptanalysis|密码分析|数学边界/i.test(title)) tags.push("RH-Lean验证边界");
  if (/superintelligence|超级智能|cryptanalysis|密码分析|anthropic/i.test(title)) {
    tags.push("超级智能是否到来");
  }
  if (/claude code|codex|paste this prompt|可粘贴/i.test(title)) tags.push("可粘贴Agent提示词");
  if (/plastic ui|agent design|设计会露馅/i.test(title)) tags.push("Agent做设计会露馅");
  if (/diagram is not|可视化≠|不是定理/i.test(title)) tags.push("证明可视化≠数学本身");
  if (/gta\s?6/i.test(title)) tags.push("GTA6与AI产能");
  return tags;
}

function roundScore(breakdown: ScoreBreakdown): number {
  const milli =
    200 * breakdown.H +
    200 * breakdown.F +
    250 * breakdown.W +
    150 * breakdown.G +
    200 * breakdown.T -
    Math.round(breakdown.R * 1000);
  return Math.round(milli / 100) / 10;
}

function hasHeat(hit: HotSourceItem): boolean {
  return Boolean(hit.heat && hit.heat.trim());
}

function numericHeat(hit: HotSourceItem): number | null {
  if (!hit.heat) return null;
  const matched = hit.heat.replace(/,/g, "").match(/\d+(\.\d+)?/);
  if (!matched) return null;
  return Number(matched[0]);
}

function scoreH(hits: HotSourceItem[]): number {
  const best = new Map<string, HotSourceItem>();
  for (const hit of hits) {
    const prev = best.get(hit.source);
    if (!prev || (hit.rank ?? 99) < (prev.rank ?? 99)) best.set(hit.source, hit);
  }
  const ranked = [...best.values()];
  const top10 = ranked.filter((hit) => (hit.rank ?? 99) <= 10);
  if (ranked.length >= 3 && top10.length >= 1) return 5;
  if (ranked.length >= 2) return 4;
  const only = ranked[0];
  if (!only) return 0;
  const rank = only.rank ?? 99;
  if (ranked.length === 1 && only.source === "知乎热榜" && rank === 1 && hasHeat(only)) return 3;
  if (ranked.length === 1 && rank === 1 && hasHeat(only)) return 4;
  const points = only.source === "Hacker News" ? numericHeat(only) : null;
  if (points != null && points >= 300 && rank <= 10) return 4;
  if (rank <= 10) return 3;
  if (rank <= 20) return 2;
  return 1;
}

function hoursBefore(published: string, snapshot: string): number | null {
  const left = Date.parse(published);
  const right = Date.parse(snapshot);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  return (right - left) / 36e5;
}

function scoreF(hits: HotSourceItem[], profile: Profile, snapshotAt: string): number {
  if (profile.id === "sports") return 1;
  if (hits.some((hit) => hit.tag === "新")) return 5;
  const sources = new Set(hits.map((hit) => hit.source));
  if (sources.size >= 2) return 4;
  if (hits.some((hit) => hit.rank === 1 && hasHeat(hit))) return 4;
  if (hits.some((hit) => {
    if (!hit.published_at) return false;
    const hours = hoursBefore(hit.published_at, snapshotAt);
    return hours != null && hours >= -1 && hours <= 24;
  })) {
    return 4;
  }
  const best = Math.min(...hits.map((hit) => hit.rank ?? 99));
  if (best <= 10) return 3;
  if (best <= 20) return 2;
  return 1;
}

function platformName(source: string): string {
  if (source === "微博热搜") return "微博";
  if (source === "百度热搜") return "百度";
  if (source === "知乎热榜") return "知乎";
  if (source === "Google News 中文") return "中文新闻";
  if (source === "Hacker News") return "HN";
  return "英文新闻";
}

function heatDisplay(hits: HotSourceItem[]): string {
  const ordered = [...hits].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const withHeat = ordered.find((hit) => hasHeat(hit));
  if (!withHeat) {
    const rank = ordered[0]?.rank;
    return rank ? `无数值热度，榜位第 ${rank}` : "无数值热度";
  }
  if (withHeat.source === "Hacker News") {
    const comments = withHeat.comments != null ? ` / ${withHeat.comments} 评` : "";
    return `${withHeat.heat} 分${comments}`;
  }
  if (withHeat.source === "百度热搜") return `无数值热度，榜位第 ${withHeat.rank ?? "—"}`;
  return withHeat.heat || "无数值热度";
}

function freshText(score: number): string {
  if (score >= 5) return "带「新」标签，当天刚上来";
  if (score >= 4) return "今天仍在前排，或 24 小时内出现";
  if (score >= 3) return "已在榜上一段时间，热度还在前段";
  if (score >= 2) return "名次靠后，热度在回落";
  return "已过峰，没有新信息";
}

function buildWhy(input: {
  zone: HotZone;
  hits: HotSourceItem[];
  breakdown: ScoreBreakdown;
  profile: Profile;
  tags: string[];
  crossZone: boolean;
  battlefield: string;
}): string {
  const facts = [...input.hits]
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.source.localeCompare(b.source, "zh"))
    .slice(0, 3)
    .map((hit) => `${hit.source}第${hit.rank ?? "—"}${hit.heat ? `（${hit.heat}）` : ""}`)
    .join("、");
  const tagText = input.tags.length ? `，命中「${input.tags.join("」「")}」` : "";
  const cross = input.crossZone ? "中文主战场不在 X，英文区需单独判断。" : "";
  return [
    `推荐这条，因为：${facts}同时在榜；热度 ${input.breakdown.H}/5；${freshText(input.breakdown.F)}；`,
    `可写点是${input.profile.angle}；还能补的信息差是${input.profile.gap}；`,
    `类型上${input.profile.fit}${tagText}。`,
    input.battlefield,
    cross,
    `风险：${input.breakdown.R > 0 ? input.profile.risk : "无"}。建议切入：${input.profile.angle}。`,
  ]
    .filter(Boolean)
    .join("");
}

interface GroupHit extends HotSourceItem {
  veto?: (typeof VETO)[number];
}

interface Group {
  key: string;
  profile: Profile;
  hits: GroupHit[];
}

export function scoreHotSnapshot(
  items: HotSourceItem[],
  snapshotAt = HOT_SNAPSHOT_AT
): HotRecommendResult {
  const filtered: FilteredHotTopic[] = [];
  const groups = new Map<string, Group>();
  for (const item of items) {
    const zone = zoneForSource(item.source);
    if (!zone || !item.title.trim()) continue;
    if (!item.url) {
      filtered.push({
        title: item.title,
        zone,
        reason: "no_url",
        detail: "没有可点开的链接",
      });
      continue;
    }
    const classified = classify(item.title);
    const group = groups.get(classified.key) ?? {
      key: classified.key,
      profile: classified.profile,
      hits: [],
    };
    group.hits.push({ ...item, veto: classified.veto });
    groups.set(classified.key, group);
  }

  const cards: RecommendCard[] = [];
  const groupList = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  for (const group of groupList) {
    const byZone = new Map<HotZone, GroupHit[]>();
    for (const hit of group.hits) {
      const zone = zoneForSource(hit.source);
      if (!zone) continue;
      byZone.set(zone, [...(byZone.get(zone) ?? []), hit]);
    }
    const cross = byZone.size > 1;
    for (const zone of ["zh", "en"] as const) {
      const zoneHits = byZone.get(zone);
      if (!zoneHits?.length) continue;
      const title =
        group.profile.label ||
        [...zoneHits].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0].title;
      const veto = zoneHits.find((hit) => hit.veto)?.veto;
      const hits = zoneHits.filter((hit) => !hit.veto);
      if (veto && hits.length === 0) {
        filtered.push({ title, zone, reason: veto.reason, detail: veto.detail });
        continue;
      }
      if (group.profile.filter) {
        filtered.push({
          title,
          zone,
          reason: group.profile.filter,
          detail: group.profile.filterDetail || group.profile.fit,
        });
        continue;
      }
      const tags = zone === "en" ? priorityTags(hits.map((hit) => hit.title).join("\n") + title) : [];
      const breakdown: ScoreBreakdown = {
        H: scoreH(hits),
        F: scoreF(hits, group.profile, snapshotAt),
        W: group.profile.w,
        G: group.profile.g,
        T: zone === "en" ? Math.min(5, group.profile.t + (tags.length ? 1 : 0)) : group.profile.t,
        R: group.profile.r,
      };
      const platforms = [...new Set(hits.map((hit) => platformName(hit.source)))];
      const battlefield =
        zone === "zh"
          ? `中文主战场不在 X（${platforms.join(" / ")}）。`
          : "英文区按 X 长文单独判断（HN / 英文新闻）。";
      const primary = [...hits].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
      const why = buildWhy({ zone, hits, breakdown, profile: group.profile, tags, crossZone: cross, battlefield });
      if (!why.trim()) continue;
      const topicId = `${zone}:${group.key}`;
      cards.push({
        topic_id: topicId,
        title,
        zone,
        cross_zone: cross,
        related_topic_id: cross ? `${zone === "zh" ? "en" : "zh"}:${group.key}` : undefined,
        rank_sources: [...hits]
          .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
          .slice(0, 3)
          .map((hit) => `${hit.source}第${hit.rank ?? "—"}`),
        heat_display: heatDisplay(hits),
        platform_tag: hits.find((hit) => hit.tag)?.tag,
        english_priority_tags: tags,
        url: primary.url || "",
        url_type: primary.url_type || "article",
        published_at: hits.find((hit) => hit.published_at)?.published_at,
        score: Math.max(0, roundScore(breakdown)),
        score_breakdown: breakdown,
        why,
        suggested_angle: group.profile.angle,
        risk_flags: breakdown.R > 0 ? [group.profile.risk] : [],
        battlefield,
        content_mode_hint: "X 长文",
        benchmark_ref: zone === "en" ? "暂无合格英文长文对标" : undefined,
        rule_version: HOT_RULE_VERSION,
        snapshot_at: snapshotAt,
      });
    }
  }

  const recommend = cards.filter((card) => card.score >= 2.5 && card.why.trim());
  for (const card of cards) {
    if (card.score < 2.5) {
      filtered.push({
        title: card.title,
        zone: card.zone,
        reason: "below_threshold",
        detail: "推荐分低于 2.5，不进默认推荐",
      });
    }
  }
  const sortCards = (list: RecommendCard[]) =>
    [...list].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aSources = new Set(a.rank_sources.map((item) => item.replace(/第\d+$/, ""))).size;
      const bSources = new Set(b.rank_sources.map((item) => item.replace(/第\d+$/, ""))).size;
      if (bSources !== aSources) return bSources - aSources;
      if (b.score_breakdown.W !== a.score_breakdown.W) return b.score_breakdown.W - a.score_breakdown.W;
      if (b.score_breakdown.F !== a.score_breakdown.F) return b.score_breakdown.F - a.score_breakdown.F;
      const aRank = Math.min(...a.rank_sources.map((item) => Number(item.match(/第(\d+)$/)?.[1] ?? 99)));
      const bRank = Math.min(...b.rank_sources.map((item) => Number(item.match(/第(\d+)$/)?.[1] ?? 99)));
      if (aRank !== bRank) return aRank - bRank;
      return a.title.localeCompare(b.title, "zh");
    });

  return {
    rule_version: HOT_RULE_VERSION,
    snapshot_at: snapshotAt,
    zh: sortCards(recommend.filter((card) => card.zone === "zh")).slice(0, 8),
    en: sortCards(recommend.filter((card) => card.zone === "en")).slice(0, 8),
    filtered,
  };
}
