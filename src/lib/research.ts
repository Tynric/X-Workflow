import type {
  AngleOption,
  ArticleProject,
  AuthorProfile,
  ContentMode,
  FormatSuggestion,
  HotTopic,
  IntelItem,
  TrendChannel,
} from "@/types/workflow";
import { PLACEHOLDER_DRAFT_MARK } from "@/lib/publishing";
import {
  DEFAULT_VOICE_RULES_EN,
  DEFAULT_VOICE_RULES_ZH,
  LEGACY_DEFAULT_VOICE_RULES,
  sanitizeVoiceText,
} from "@/lib/styleRules";
import {
  DRAFT_PROMPT_EN,
  DRAFT_PROMPT_ZH,
  scriptRuleFor,
} from "@/lib/promptPacks";
import { convertToTraditional } from "@/lib/scriptConvert";
import { getContentModeMeta } from "@/lib/templates";

export interface DraftParagraph {
  id: string;
  text: string;
  zhGloss?: string;
  imageCaption?: string;
}

export interface GeneratedDraftPayload {
  titleCandidates: string[];
  activeTitle: string;
  intro: string;
  introParagraphs?: DraftParagraph[];
  sections: Array<{
    heading: string;
    headingZhGloss?: string;
    content: string;
    imageCaption?: string;
    zhGloss?: string;
    paragraphs?: DraftParagraph[];
  }>;
  cta: string;
  ctaParagraphs?: DraftParagraph[];
  firstReplyLinks?: string[];
  coverTitle?: string;
  coverSubtitle?: string;
  titleZhGloss?: string;
  introZhGloss?: string;
  ctaZhGloss?: string;
}

export const QUICK_HOTSPOT_TAGS = [
  "AI 模型",
  "时政",
  "股市财经",
  "软件工具",
  "Skill / Agent",
  "硬件科技",
  "开源生态",
];

export function parseRssItems(
  xml: string,
  limit = 6
): Array<{
  title: string;
  link: string;
  summary?: string;
  pubDate?: string;
  source?: string;
}> {
  const items: Array<{
    title: string;
    link: string;
    summary?: string;
    pubDate?: string;
    source?: string;
  }> = [];

  const decode = (str: string) =>
    str
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#8217;/g, "'")
      .replace(/&#8220;|&#8221;/g, '"')
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const rssRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = rssRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch = block.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    const dateMatch = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const title = titleMatch ? decode(titleMatch[1]) : "";
    const link = linkMatch ? decode(linkMatch[1]) : "";
    if (!title) continue;

    items.push({
      title,
      link,
      summary: descMatch ? decode(descMatch[1]) : undefined,
      pubDate: dateMatch ? decode(dateMatch[1]) : undefined,
      source: sourceMatch ? decode(sourceMatch[1]) : undefined,
    });
  }

  if (items.length === 0) {
    const atomRegex = /<entry>([\s\S]*?)<\/entry>/gi;
    while ((match = atomRegex.exec(xml)) !== null && items.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const linkHrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      const summaryMatch =
        block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) ||
        block.match(/<content[^>]*>([\s\S]*?)<\/content>/i);
      const dateMatch =
        block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) ||
        block.match(/<published[^>]*>([\s\S]*?)<\/published>/i);

      const title = titleMatch ? decode(titleMatch[1]) : "";
      const link = linkHrefMatch ? linkHrefMatch[1].trim() : "";
      if (!title) continue;

      items.push({
        title,
        link,
        summary: summaryMatch ? decode(summaryMatch[1]) : undefined,
        pubDate: dateMatch ? decode(dateMatch[1]) : undefined,
      });
    }
  }

  return items;
}

export function clipTopicLabel(text: string, max = 32): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const slice = clean.slice(0, max);
  const breakAt = Math.max(
    slice.lastIndexOf(" "),
    slice.lastIndexOf("，"),
    slice.lastIndexOf("、"),
    slice.lastIndexOf("："),
    slice.lastIndexOf(":")
  );
  const cut =
    breakAt >= Math.floor(max * 0.45) ? slice.slice(0, breakAt) : slice;
  return `${cut.trim()}…`;
}

const INSTRUCTIONAL_SUMMARY = /就写这个选题|不会改换成别的热点|选中后按你输入/;

export function preferChineseTopicLabel(
  title: string,
  zhSummary?: string
): string {
  const topic = title.trim();
  if (/[\u4e00-\u9fa5]/.test(topic)) return topic;
  const zh = (zhSummary || "").trim();
  if (
    zh &&
    /[\u4e00-\u9fa5]{4,}/.test(zh) &&
    zh !== topic &&
    !INSTRUCTIONAL_SUMMARY.test(zh)
  ) {
    return zh.split(/[。！？.!?]/)[0].trim();
  }
  return topic;
}

export const QUALITY_TEST_TOPIC =
  "How Gemini's latest models are changing the developer toolchain";

export function buildTopicRefinements(title: string, summary?: string): string[] {
  const clean = title.trim();
  if (!clean) return [];
  const gist = (summary || "")
    .replace(/就写这个选题[\s\S]*$/, "")
    .trim();
  const stake = gist && !/[\u4e00-\u9fa5]/.test(gist)
    ? `The stake: ${gist.split(/[.。]/)[0]}`.slice(0, 180)
    : `What changes for developers: ${clean}`;
  return Array.from(
    new Set([clean, stake, `The part people are missing about ${clean}`].map((item) => item.trim()))
  ).slice(0, 3);
}

export function buildQueryTopic(query: string): HotTopic {
  const title = query.trim();
  return {
    id: `hot-query-${title.toLowerCase().slice(0, 48)}`,
    title,
    zhSummary: "就写这个选题。选中后按你输入的原题写长文，不会改换成别的热点。",
    summary: `用户指定选题：${title}`,
    recommendScore: 99,
    tag: "我的选题",
    source: "你的选题",
    channel: "chinese",
    heat: "就写这篇",
  };
}

export function mergeTrendResults(params: {
  query: string;
  live: HotTopic[];
  fallback: HotTopic[];
  channel?: TrendChannel;
  limit?: number;
}): HotTopic[] {
  const limit = params.limit ?? 18;
  const channel = params.channel ?? "all";
  const query = params.query.trim();
  const qLower = query.toLowerCase();
  const user = query ? buildQueryTopic(query) : null;

  const matchesQuery = (topic: HotTopic) => {
    if (!qLower) return true;
    // Live feeds stamp `tag` with the raw search, so tag must not count as a match.
    const hay = `${topic.title} ${topic.zhSummary} ${topic.summary} ${topic.source}`.toLowerCase();
    return hay.includes(qLower);
  };

  const allowChannel = (topic: HotTopic) =>
    channel === "all" ||
    topic.channel === channel ||
    topic.source === "你的选题";

  const seen = new Set<string>();
  const out: HotTopic[] = [];
  const push = (topic: HotTopic) => {
    if (out.length >= limit || !allowChannel(topic)) return;
    const key = topic.title.toLowerCase().trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(topic);
  };

  if (user) push(user);
  const relevantLive = query ? params.live.filter(matchesQuery) : params.live;
  // Fallback topics are already narrowed by getDefaultHotTopics (tag or title).
  // Do not run them through the same filter: a tag such as「AI 模型」often is not in the title.
  for (const topic of [...relevantLive, ...params.fallback]) push(topic);

  return out.sort((a, b) => b.recommendScore - a.recommendScore);
}

const GENERIC_RESEARCH_TOKENS = new Set([
  "影响",
  "最新",
  "动态",
  "关于",
  "如何",
  "什么",
  "这个",
  "我们",
  "可以",
  "进行",
  "以及",
  "对于",
  "一个",
  "没有",
  "不是",
  "就是",
  "自己",
  "今天",
  "the",
  "and",
  "for",
  "with",
]);

export function isResearchSnippetRelevant(
  title: string,
  snippet: string,
  url: string | undefined,
  topic: string
): boolean {
  const latin = (topic.toLowerCase().match(/[a-z0-9][a-z0-9.+-]{2,}/g) ?? []).filter(
    (token) => !GENERIC_RESEARCH_TOKENS.has(token)
  );
  const chunks = topic.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const longCjk: string[] = [];
  const bigrams: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length >= 3 && chunk.length <= 8 && !GENERIC_RESEARCH_TOKENS.has(chunk)) {
      longCjk.push(chunk);
    }
    for (let size = 3; size <= 4; size++) {
      for (let i = 0; i <= chunk.length - size; i++) {
        const piece = chunk.slice(i, i + size);
        if (!GENERIC_RESEARCH_TOKENS.has(piece)) longCjk.push(piece);
      }
    }
    for (let i = 0; i <= chunk.length - 2; i++) {
      const piece = chunk.slice(i, i + 2);
      if (!GENERIC_RESEARCH_TOKENS.has(piece)) bigrams.push(piece);
    }
  }
  if (latin.length === 0 && longCjk.length === 0 && bigrams.length === 0) {
    return true;
  }
  const hay = `${title} ${snippet} ${url || ""}`.toLowerCase();
  if (latin.some((token) => hay.includes(token))) return true;
  if (longCjk.some((token) => hay.includes(token))) return true;
  const bigramHits = new Set(bigrams.filter((token) => hay.includes(token)));
  return bigramHits.size >= 2;
}

export function isPlaceholderIntel(item: Pick<IntelItem, "snippet">): boolean {
  return /未从公开源直接匹配|可点击「Grok X 扒料」/.test(item.snippet);
}

const GENERIC_TOPIC_TOKENS = new Set([
  "latest",
  "models",
  "model",
  "changing",
  "change",
  "using",
  "about",
  "their",
  "there",
  "which",
  "would",
  "could",
  "these",
  "those",
  "where",
  "while",
  "today",
  "world",
]);

export function selectOnTopicIntel(items: IntelItem[], topic: string): IntelItem[] {
  const needles = (topic.toLowerCase().match(/[a-z0-9][a-z0-9.+-]{4,}/g) ?? []).filter(
    (token) => !GENERIC_TOPIC_TOKENS.has(token)
  );
  const uniqueNeedles = Array.from(new Set(needles));
  return items.filter((item) => {
    if (isPlaceholderIntel(item)) return false;
    if (uniqueNeedles.length === 0) return true;
    const hay = `${item.title} ${item.snippet} ${item.url || ""}`.toLowerCase();
    return uniqueNeedles.some((needle) => hay.includes(needle));
  });
}

export function buildAngleOptions(topicTitle: string): AngleOption[] {
  const clean = clipTopicLabel(topicTitle.trim() || "该主题", 28);
  return [
    {
      id: "angle-praise",
      type: "praise",
      typeLabel: "推荐 看好",
      title: `力挺与推荐 为什么「${clean}」值得立刻关注`,
      description: `正面拆解核心突破与真实红利，把最值得用的点讲透。`,
    },
    {
      id: "angle-oppose",
      type: "oppose",
      typeLabel: "对立 质疑",
      title: `反方泼冷水 拆穿「${clean}」背后的隐患与泡沫`,
      description: `站在多数人的对立面，指出大家忽略的硬伤、代价或风险。`,
    },
    {
      id: "angle-review",
      type: "review",
      typeLabel: "测评 对比 教程",
      title: `深度实测与横向对比 把「${clean}」拆明白`,
      description: `拿真实数据、竞品表现或完整实操步骤做硬核拆解。`,
    },
    {
      id: "angle-life",
      type: "life",
      typeLabel: "结合生活 个人影响",
      title: `落到普通人生活 「${clean}」会怎么影响你我`,
      description: `不谈宏观空话，直接讲清对普通人工作、钱包和日常习惯的真实冲击。`,
    },
  ];
}

export function buildDefaultFormatSuggestions(
  topicTitle: string
): FormatSuggestion[] {
  const short = clipTopicLabel(topicTitle.trim() || "该主题", 24);
  return [
    {
      id: "fmt-news",
      mode: "industry-news",
      title: "热点深度长文（高流量主推）",
      description: `围绕「${short}」写一篇 1800 字以上的深度长文，正反观点齐全，自带传播争论点。`,
    },
    {
      id: "fmt-review",
      mode: "tool-review",
      title: "硬核测评 / 对比教程",
      description: `结合真实截图、榜单数据与分步体验，给出明确结论和避坑建议。`,
    },
    {
      id: "fmt-rewrite",
      mode: "rewrite",
      title: "爆款翻写 / 尖锐短评",
      description: `提炼一手核心事实，用强观点和留白钩子打出高转发短长贴。`,
    },
    {
      id: "fmt-agent",
      mode: "agent-review",
      title: "Agent / Skill 实操拆解",
      description: `拆解具体工具或 Skill 的真实能力边界、适用场景与上手姿势。`,
    },
  ];
}

export function getDefaultHotTopics(query = ""): HotTopic[] {
  const q = query.trim().toLowerCase();
  const curated: HotTopic[] = [
    {
      id: "hot-openai-agents",
      title: "OpenAI 与 Anthropic 争夺桌面 Agent 入口 谁先把浏览器和本地文件接顺",
      zhSummary: "两大头部模型厂同步押注桌面级 Agent，直接接管浏览器和本地文件，第三方壳产品面临生死线。",
      summary: "官方更新频次明显加快，真正决定留存的不是跑分而是日常任务稳定性",
      recommendScore: 96,
      tag: "AI 模型",
      source: "OpenAI",
      channel: "english",
      url: "https://openai.com/news/",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-chip-policy",
      title: "Nvidia hits pause on chip shipments to Southeast Asia",
      zhSummary: "英伟达暂停部分东南亚地区 AI 芯片出货，涉及算力合规审查与供应链重组，直接牵动全球算力股与云厂成本。",
      summary: "英伟达芯片出口合规审查升级，东南亚数据中心建设节奏与算力供给受冲击",
      recommendScore: 94,
      tag: "时政",
      source: "Reuters Technology",
      channel: "english",
      url: "https://www.reuters.com/technology/",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-x-grok-hot",
      title: "X 英文区热议 AI 编程从补全进入后台自主交付时代",
      zhSummary: "X 上大量独立开发者晒出后台 Agent 自动跑通全流程的实测，争论焦点集中在代码质量失控与初级岗位缩水。",
      summary: "Grok 实时监测到 X 上关于自主 Agent 替代外包与初级开发的正反大讨论",
      recommendScore: 92,
      tag: "Skill / Agent",
      source: "X-Grok 热点",
      channel: "x-grok",
      url: "https://grok.com",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-lmarena-rank",
      title: "LMArena 盲测榜与 Artificial Analysis 性价比榜出现明显分叉",
      zhSummary: "盲测口碑第一的模型与速度/价格最优模型不再重合，实测榜单数据直接打脸多家厂商的发布会宣传。",
      summary: "体感第一的模型未必是速度最快的模型，实测数据打脸不少营销宣传",
      recommendScore: 90,
      tag: "AI 模型",
      source: "Artificial Analysis",
      channel: "leaderboards",
      url: "https://artificialanalysis.ai/",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-stock-ai-capex",
      title: "美股科技巨头 AI 资本开支再创新高 华尔街开始追问真实回报率",
      zhSummary: "微软、谷歌、Meta 持续砸钱买卡建机房，但软件订阅收入增速放缓，股市对纯算力叙事出现分歧。",
      summary: "算力投入与商业化变现的时间差成为本季度科技股最大博弈点",
      recommendScore: 89,
      tag: "股市财经",
      source: "TechCrunch AI",
      channel: "english",
      url: "https://techcrunch.com/category/artificial-intelligence/",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-betteropc",
      title: "BetterOPC 中文区热议 一人公司如何靠固定信源与 Skill 稳定日更",
      zhSummary: "中文区创作者实测分享：决定账号涨粉的不是换最强模型，而是把找料、核查、去 AI 腔做成固定流水线。",
      summary: "中文社区真实实操反馈，省时间的关键是把信源和写作流程固定下来",
      recommendScore: 88,
      tag: "Skill / Agent",
      source: "BetterOPC",
      channel: "chinese",
      url: "https://betteropc.com",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-youtube-review",
      title: "YouTube 头部科技频道深度横评 2026 主流本地 AI 工具与隐私边界",
      zhSummary: "多位百万粉科技博主实测本地优先软件与云端订阅工具的真实差距，评论区集中吐槽 SaaS 订阅通胀。",
      summary: "视频实测对比本地部署与云端工具的延迟、成本与数据控制权",
      recommendScore: 86,
      tag: "软件工具",
      source: "YouTube 科技",
      channel: "youtube",
      url: "https://www.youtube.com/results?search_query=AI+local+first+tools+review",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-reddit-localllama",
      title: "Reddit r/LocalLLaMA 爆帖 开源小模型量化后在消费级 Mac 上跑出惊喜效果",
      zhSummary: "Reddit 开源社区实测最新量化权重在普通 MacBook 上的推理速度，引发关于还要不要付月费订阅的大讨论。",
      summary: "社区实测数据与避坑配置汇总，正反观点非常集中",
      recommendScore: 85,
      tag: "开源生态",
      source: "Reddit",
      channel: "reddit",
      url: "https://www.reddit.com/r/LocalLLaMA/",
      heat: "示例",
      offline: true,
    },
    {
      id: "hot-verge-hardware",
      title: "The Verge 关注 端侧 AI 硬件新一轮混战 手机与眼镜谁能成为默认入口",
      zhSummary: "系统级硬件厂商正试图绕过第三方 App 直接承接用户意图，硬件形态之争直接影响软件生态分发权。",
      summary: "手机厂商和操作系统方都在抢默认助手位置，第三方 App 生存空间被挤压",
      recommendScore: 83,
      tag: "硬件科技",
      source: "The Verge AI",
      channel: "english",
      url: "https://www.theverge.com/ai-artificial-intelligence",
      heat: "示例",
      offline: true,
    },
  ];

  const sorted = [...curated].sort((a, b) => b.recommendScore - a.recommendScore);
  if (!q) return sorted;
  const matched = sorted.filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.zhSummary.toLowerCase().includes(q) ||
      t.tag.toLowerCase().includes(q) ||
      t.source.toLowerCase().includes(q)
  );
  if (matched.length > 0) return matched;
  return [buildQueryTopic(query)];
}

export function buildIntelPrompt(params: {
  topic: string;
  angle: string;
  mode: ContentMode;
  providerName: string;
}): string {
  return [
    `帮我围绕以下选题做全面情报搜集（适配 ${params.providerName}）：`,
    `主题：${params.topic}`,
    `方向：${params.angle || "直接找出最有争议或最严重的变化"}`,
    `形态：${getContentModeMeta(params.mode).name}`,
    "",
    "请按以下 5 个维度搜集真实可核实资料（绝不编造）：",
    "1. 原文核心内容与官方出处链接",
    "2. X (Twitter) 正方支持观点与代表性讨论",
    "3. X (Twitter) 反方质疑 / 泼冷水观点",
    "4. Reddit 社区真实用户反馈与吐槽",
    "5. 可核查的数据数字、YouTube 视频或值得截真实图的页面链接",
    "",
    "请按下面的格式返回，方便粘贴回写作工具。每条之间空一行，没有真实链接就省略链接行，绝不要编造 URL：",
    "1. [新闻资讯] 一句话标题",
    "具体事实或观点",
    "https://真实链接",
    "",
    "2. [X 反方] 一句话标题",
    "反对意见",
    "https://真实链接",
  ].join("\n");
}

export function voiceRulesForAudience(
  audience: "zh-CN" | "zh-TW" | "en" | undefined,
  savedRules: string
): string {
  const saved = savedRules.trim();
  const legacy =
    !saved ||
    saved === LEGACY_DEFAULT_VOICE_RULES.trim() ||
    saved === DEFAULT_VOICE_RULES_ZH.trim() ||
    /代笔一位|中文 X 科技博主/.test(saved);
  const looksEnglish = /Write only what you have verified/.test(saved);
  if (audience === "en") {
    if (legacy || !looksEnglish) return DEFAULT_VOICE_RULES_EN;
    return saved;
  }
  if (legacy || looksEnglish) return DEFAULT_VOICE_RULES_ZH;
  return saved;
}

function fillPrompt(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce(
    (out, [key, value]) => out.replaceAll(`{{${key}}}`, value),
    template
  );
}

function buildEnglishLongformPrompt(input: {
  topic: string;
  angle: string;
  modeName: string;
  intel: string;
  rules: string;
}): string {
  return fillPrompt(DRAFT_PROMPT_EN, {
    VOICE_RULES_EN: input.rules,
    TOPIC: input.topic,
    ANGLE: input.angle,
    MODE_NAME: input.modeName,
    INTEL: input.intel,
  });
}

export function buildDraftPrompt(params: {
  project: ArticleProject;
  author: AuthorProfile;
}): string {
  const { project, author } = params;
  const modeMeta = getContentModeMeta(project.mode);
  const topic =
    project.selectedHotTopic?.title ||
    project.topicKeyword ||
    project.activeTitle ||
    "最新热点";
  const angle =
    project.selectedAngle ||
    project.angleInput ||
    "直接下鲜明判断，把最严重或最有用的点说透";
  const intel =
    compileIntelToReference(project.intelItems ?? []) ||
    project.referenceInput ||
    "无额外素材，严格只写已知的真实公开事实，不要编造体验或数字。";

  const audience = project.targetAudience ?? "zh-CN";
  const rules = voiceRulesForAudience(audience, author.voiceRules || "");
  if (audience === "en") {
    return buildEnglishLongformPrompt({ topic, angle, modeName: modeMeta.name, intel, rules });
  }
  return fillPrompt(DRAFT_PROMPT_ZH, {
    SCRIPT_RULE: scriptRuleFor(audience === "zh-TW" ? "zh-TW" : "zh-CN"),
    VOICE_RULES_ZH: rules,
    TOPIC: topic,
    ANGLE: angle,
    MODE_NAME: modeMeta.name,
    INTEL: intel,
  });
}

export interface DraftParseSuccess {
  ok: true;
  draft: GeneratedDraftPayload;
}

export interface DraftParseFailure {
  ok: false;
  raw: string;
  reason: string;
}

export type DraftParseResult = DraftParseSuccess | DraftParseFailure;

/** Long-form generation often exceeds 45s. Two minutes leaves room for a 1500–2500 character article. */
export const AI_GENERATE_TIMEOUT_MS = 120_000;

export function isCompleteParsedDraft(draft: GeneratedDraftPayload): boolean {
  const title = draft.activeTitle.trim();
  if (!title || title === "未命名草稿") return false;
  if (!draft.intro.trim() || !draft.cta.trim()) return false;
  const filled = draft.sections.filter((section) => section.content.trim().length > 0);
  return filled.length >= 3 && filled.length <= 8;
}

export function alignDraftSources<T extends { firstReplyLinks?: string[] }>(
  draft: T,
  brief: string
): T {
  const allowed = [...brief.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)].map((match) =>
    match[0].replace(/[.,，。]+$/, "")
  );
  const kept: string[] = [];
  for (const raw of draft.firstReplyLinks ?? []) {
    const url = raw.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const listed = allowed.length === 0 || allowed.some((item) => item === url || url.startsWith(item) || item.startsWith(url));
    if (!listed || kept.includes(url)) continue;
    kept.push(url);
    if (kept.length >= 3) break;
  }
  return { ...draft, firstReplyLinks: kept };
}

export function stripAuthorGloss(draft: GeneratedDraftPayload): GeneratedDraftPayload {
  const drop = (paragraphs?: DraftParagraph[]) =>
    paragraphs?.map((paragraph) => ({ ...paragraph, zhGloss: undefined }));
  return {
    ...draft,
    titleZhGloss: undefined,
    introZhGloss: undefined,
    ctaZhGloss: undefined,
    introParagraphs: drop(draft.introParagraphs),
    ctaParagraphs: drop(draft.ctaParagraphs),
    sections: draft.sections.map((section) => ({
      ...section,
      zhGloss: undefined,
      headingZhGloss: undefined,
      paragraphs: drop(section.paragraphs),
    })),
  };
}

export function parseDraftFromAIResponse(raw: string): DraftParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, raw, reason: "内容为空，未写入文稿。" };
  }

  const fromJson = parseDraftJson(trimmed);
  if (fromJson && isCompleteParsedDraft(fromJson)) {
    return { ok: true, draft: fromJson };
  }

  const labeled = parseLabeledDraft(trimmed);
  if (labeled && isCompleteParsedDraft(labeled)) {
    return { ok: true, draft: labeled };
  }

  return {
    ok: false,
    raw: trimmed,
    reason: "解析不完整：没有可用的正文段落。原文已保留，未覆盖当前稿。",
  };
}

export function httpStatusForDraftParse(result: DraftParseResult): 200 | 502 {
  return result.ok ? 200 : 502;
}

function stripJsonNoise(text: string): string {
  return normalizeTypographicJson(text.replace(/^\uFEFF/, "")).replace(/,\s*([}\]])/g, "$1");
}

/** Turn curly quotes into JSON quotes. Quotes inside a value are escaped. */
function normalizeTypographicJson(text: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) {
        out += ch;
        esc = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = false;
        out += ch;
        continue;
      }
      if (ch === "“" || ch === "”" || ch === "‘" || ch === "’") {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j += 1;
        const next = text[j] ?? "";
        const closes = (ch === "”" || ch === "’") && /[,}\]:]/.test(next);
        if (closes) {
          inStr = false;
          out += '"';
        } else {
          out += '\\"';
        }
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === "“" || ch === "”" || ch === "‘" || ch === "’") {
      inStr = true;
      out += '"';
      continue;
    }
    out += ch;
  }
  return out;
}

function extractBalanced(source: string, open: "{" | "["): string | null {
  const close = open === "{" ? "}" : "]";
  const start = source.indexOf(open);
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

function jsonChunks(raw: string): string[] {
  const chunks: string[] = [];
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(raw)) !== null) {
    chunks.push(match[1]);
  }
  chunks.push(raw);
  return chunks;
}

function asCleanText(value: unknown): string {
  return String(value ?? "").trim();
}

function readParagraphBlock(
  value: unknown,
  idPrefix: string
): {
  text: string;
  gloss?: string;
  imageCaption?: string;
  paragraphs: DraftParagraph[];
} {
  if (typeof value === "string" || value == null) {
    const text = asCleanText(value);
    return {
      text,
      paragraphs: text ? [{ id: `${idPrefix}-1`, text }] : [],
    };
  }
  if (typeof value !== "object") return { text: "", paragraphs: [] };
  const obj = value as Record<string, unknown>;
  const rows = Array.isArray(obj.paragraphs) ? obj.paragraphs : null;
  if (!rows) {
    const text = asCleanText(obj.en ?? obj.text ?? obj.content ?? "");
    const gloss = asCleanText(obj.zhGloss);
    return {
      text,
      gloss: gloss || undefined,
      imageCaption: obj.imageCaption ? asCleanText(obj.imageCaption) : undefined,
      paragraphs: text
        ? [{ id: asCleanText(obj.id) || `${idPrefix}-1`, text, zhGloss: gloss || undefined }]
        : [],
    };
  }
  const paragraphs: DraftParagraph[] = [];
  rows.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const item = row as Record<string, unknown>;
    const text = asCleanText(item.en ?? item.text ?? item.content ?? "");
    if (!text) return;
    const gloss = asCleanText(item.zhGloss);
    paragraphs.push({
      id: asCleanText(item.id) || `${idPrefix}-${index + 1}`,
      text,
      zhGloss: gloss || undefined,
      imageCaption: item.imageCaption ? asCleanText(item.imageCaption) : undefined,
    });
  });
  return {
    text: paragraphs.map((paragraph) => paragraph.text).join("\n\n"),
    gloss: paragraphs.map((paragraph) => paragraph.zhGloss).filter(Boolean).join("\n") || undefined,
    imageCaption: paragraphs.find((paragraph) => paragraph.imageCaption)?.imageCaption,
    paragraphs,
  };
}

function normalizeDraftRecord(
  parsed: Record<string, unknown>
): GeneratedDraftPayload | null {
  const sectionSource = Array.isArray(parsed.sections) ? parsed.sections : [];
  const sections = sectionSource
    .map((row, index) => {
      if (!row || typeof row !== "object") return null;
      const item = row as Record<string, unknown>;
      const heading = asCleanText(item.heading ?? item.title ?? "");
      const block = Array.isArray(item.paragraphs)
        ? readParagraphBlock({ paragraphs: item.paragraphs }, `p-s${index + 1}`)
        : readParagraphBlock(item.content ?? item.body ?? item.text ?? "", `p-s${index + 1}`);
      if (!heading && !block.text) return null;
      const headingZhGloss = asCleanText(item.headingZhGloss);
      return {
        heading,
        headingZhGloss: headingZhGloss || undefined,
        content: block.text,
        imageCaption: block.imageCaption || (item.imageCaption ? asCleanText(item.imageCaption) : undefined),
        zhGloss: block.gloss || asCleanText(item.zhGloss) || undefined,
        paragraphs: block.paragraphs,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  const candidateSource = Array.isArray(parsed.titleCandidates)
    ? parsed.titleCandidates
    : Array.isArray(parsed.candidates)
    ? parsed.candidates
    : [];
  const titleCandidates = candidateSource.map((item) => asCleanText(item)).filter(Boolean);
  const activeTitle = asCleanText(parsed.activeTitle ?? parsed.title ?? titleCandidates[0] ?? "");
  const introBlock = readParagraphBlock(parsed.intro ?? parsed.introduction ?? "", "p-intro");
  const ctaBlock = readParagraphBlock(parsed.cta ?? parsed.ending ?? parsed.conclusion ?? "", "p-cta");
  if (!activeTitle && sections.length === 0 && !introBlock.text && !ctaBlock.text) return null;

  const sourceRows = Array.isArray(parsed.sources) ? parsed.sources : [];
  const sourceLinks = sourceRows
    .map((row) => {
      if (!row || typeof row !== "object") return "";
      return asCleanText((row as { url?: unknown }).url);
    })
    .filter((item) => /^https?:\/\//i.test(item));
  const linkSource = Array.isArray(parsed.firstReplyLinks)
    ? parsed.firstReplyLinks
    : Array.isArray(parsed.links)
    ? parsed.links
    : [];
  const replyLinks = linkSource
    .map((item) => String(item).trim())
    .filter((item) => /^https?:\/\//i.test(item));
  const hasSources = Array.isArray(parsed.sources);
  const firstReplyLinks = hasSources ? sourceLinks : replyLinks;
  const title = activeTitle || titleCandidates[0] || "未命名草稿";
  const gloss = (value: unknown) => {
    const text = asCleanText(value);
    return text || undefined;
  };

  return {
    titleCandidates: titleCandidates.length > 0 ? titleCandidates : [title],
    activeTitle: title,
    titleZhGloss: gloss(parsed.titleZhGloss),
    intro: introBlock.text,
    introZhGloss: introBlock.gloss || gloss(parsed.introZhGloss),
    introParagraphs: introBlock.paragraphs,
    sections,
    cta: ctaBlock.text,
    ctaZhGloss: ctaBlock.gloss || gloss(parsed.ctaZhGloss),
    ctaParagraphs: ctaBlock.paragraphs,
    firstReplyLinks,
    coverTitle: parsed.coverTitle ? asCleanText(parsed.coverTitle) : undefined,
    coverSubtitle: parsed.coverSubtitle ? asCleanText(parsed.coverSubtitle) : undefined,
  };
}

function parseDraftJson(raw: string): GeneratedDraftPayload | null {
  for (const chunk of jsonChunks(raw)) {
    const objectText = extractBalanced(stripJsonNoise(chunk), "{");
    if (!objectText) continue;
    try {
      const parsed = JSON.parse(objectText) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const draft = normalizeDraftRecord(parsed as Record<string, unknown>);
      if (draft && (draft.activeTitle !== "未命名草稿" || draft.sections.some((s) => s.heading || s.content))) {
        return draft;
      }
    } catch {
      // try the next chunk
    }
  }
  return null;
}

type DraftField =
  | "pre"
  | "candidates"
  | "intro"
  | "cta"
  | "coverTitle"
  | "coverSubtitle"
  | "links"
  | "section"
  | "paraGloss"
  | "titleGloss"
  | "headingGloss";

const DRAFT_LABELS: Record<string, DraftField | "title"> = {
  标题: "title",
  主标题: "title",
  备选标题: "candidates",
  标题候选: "candidates",
  引言: "intro",
  开头: "intro",
  结尾: "cta",
  结论: "cta",
  封面标题: "coverTitle",
  封面副标题: "coverSubtitle",
  参考链接: "links",
  首评链接: "links",
  小标题: "section",
  章节: "section",
  "Alternative titles": "candidates",
  "Cover subtitle": "coverSubtitle",
  "Cover title": "coverTitle",
  Title: "title",
  Headline: "title",
  Intro: "intro",
  Lede: "intro",
  Ending: "cta",
  Sources: "links",
  References: "links",
  zhGloss: "paraGloss",
  Gloss: "paraGloss",
  概要: "paraGloss",
  中文概要: "paraGloss",
  段落概要: "paraGloss",
  titleZhGloss: "titleGloss",
  "Title gloss": "titleGloss",
  标题概要: "titleGloss",
  headingZhGloss: "headingGloss",
  "Heading gloss": "headingGloss",
  章节概要: "headingGloss",
};

const DRAFT_LABEL_KEYS = Object.keys(DRAFT_LABELS).sort(
  (a, b) => b.length - a.length
);

function matchDraftLabel(line: string): { key: string; rest: string } | null {
  const trimmed = line.trim();
  const lower = trimmed.toLowerCase();
  for (const key of DRAFT_LABEL_KEYS) {
    const keyLower = key.toLowerCase();
    if (
      lower === keyLower ||
      lower.startsWith(`${keyLower}:`) ||
      lower.startsWith(`${keyLower}：`)
    ) {
      return {
        key,
        rest: trimmed.slice(key.length).replace(/^[\s:：]+/, ""),
      };
    }
  }
  return null;
}

function preprocessDraftText(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").replace(/[﹕︰]/g, "：");
  return normalized
    .split("\n")
    .flatMap((line) => splitLabelLine(line))
    .join("\n");
}

function splitLabelLine(line: string): string[] {
  const hits: Array<{ index: number; key: string }> = [];
  for (const key of DRAFT_LABEL_KEYS) {
    let from = 0;
    while (from <= line.length - key.length) {
      const idx = line.indexOf(key, from);
      if (idx < 0) break;
      const after = line.slice(idx + key.length);
      const insideLonger = DRAFT_LABEL_KEYS.some(
        (other) =>
          other.length > key.length &&
          other.endsWith(key) &&
          idx >= other.length - key.length &&
          line.slice(idx - (other.length - key.length), idx + key.length) === other
      );
      if (!insideLonger && (/^\s*[:：]/.test(after) || after.trim() === "")) {
        hits.push({ index: idx, key });
      }
      from = idx + key.length;
    }
  }
  if (hits.length === 0) return [line];
  hits.sort((a, b) => a.index - b.index || b.key.length - a.key.length);
  const picked: Array<{ index: number; key: string }> = [];
  for (const hit of hits) {
    const prev = picked[picked.length - 1];
    if (prev && hit.index < prev.index + prev.key.length) continue;
    picked.push(hit);
  }
  if (picked.length === 1 && picked[0].index === 0) return [line];
  const parts: string[] = [];
  if (picked[0].index > 0) parts.push(line.slice(0, picked[0].index).trimEnd());
  for (let i = 0; i < picked.length; i++) {
    const start = picked[i].index;
    const end = i + 1 < picked.length ? picked[i + 1].index : line.length;
    const part = line.slice(start, end).trim();
    if (part) parts.push(part);
  }
  return parts.length > 0 ? parts : [line];
}

function paragraphsFromLabeledLines(
  lines: string[],
  idPrefix: string
): { text: string; gloss?: string; paragraphs: DraftParagraph[] } {
  const paragraphs: DraftParagraph[] = [];
  let buf: string[] = [];
  let pendingGloss: string | undefined;
  const flush = (gloss?: string) => {
    const text = buf.join("\n").trim();
    buf = [];
    if (!text) return;
    paragraphs.push({
      id: `${idPrefix}-${paragraphs.length + 1}`,
      text,
      zhGloss: gloss || pendingGloss,
    });
    pendingGloss = undefined;
  };
  for (const line of lines) {
    if (line.startsWith("\0GLOSS:")) {
      const gloss = line.slice("\0GLOSS:".length).trim();
      if (buf.some((item) => item.trim())) flush(gloss);
      else if (paragraphs.length > 0) {
        const last = paragraphs[paragraphs.length - 1];
        last.zhGloss = last.zhGloss ? `${last.zhGloss}\n${gloss}` : gloss;
      } else pendingGloss = gloss;
      continue;
    }
    buf.push(line);
  }
  flush();
  return {
    text: paragraphs.map((paragraph) => paragraph.text).join("\n\n"),
    gloss: paragraphs.map((paragraph) => paragraph.zhGloss).filter(Boolean).join("\n") || undefined,
    paragraphs,
  };
}

function parseLabeledDraft(raw: string): GeneratedDraftPayload | null {
  const lines = preprocessDraftText(raw).split("\n");
  let title = "";
  const candidates: string[] = [];
  const intro: string[] = [];
  const cta: string[] = [];
  const coverTitle: string[] = [];
  const coverSubtitle: string[] = [];
  const links: string[] = [];
  const sections: Array<{ heading: string; headingZhGloss?: string; lines: string[] }> = [];
  let titleZhGloss = "";
  let section: { heading: string; headingZhGloss?: string; lines: string[] } | null = null;
  let field: DraftField = "pre";
  let sawStructure = false;

  const flushSection = () => {
    if (!section) return;
    sections.push({
      heading: section.heading.trim(),
      headingZhGloss: section.headingZhGloss,
      lines: section.lines,
    });
    section = null;
  };

  const pushLoose = (bucket: string[], line: string) => {
    bucket.push(line);
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,3})\s+(.+?)\s*$/);
    const englishLabel = matchDraftLabel(line);
    const labelMatch = englishLabel
      ? null
      : line.match(/^([^:：]{1,12})\s*[:：]\s*(.*)$/);
    const labelKey = englishLabel?.key || (labelMatch ? labelMatch[1].trim() : "");
    const mapped = englishLabel
      ? DRAFT_LABELS[englishLabel.key]
      : DRAFT_LABELS[labelKey];

    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (level === 1 && !title) {
        title = text;
        field = "intro";
        sawStructure = true;
        continue;
      }
      flushSection();
      section = { heading: text, lines: [] };
      field = "section";
      sawStructure = true;
      continue;
    }

    if (mapped) {
      sawStructure = true;
      const rest = (englishLabel?.rest || labelMatch?.[2] || "").trim();
      if (mapped === "title") {
        if (rest) title = rest;
        field = "pre";
        continue;
      }
      if (mapped === "titleGloss") {
        if (rest) titleZhGloss = rest;
        continue;
      }
      if (mapped === "headingGloss") {
        if (section && rest) section.headingZhGloss = rest;
        continue;
      }
      if (mapped === "paraGloss") {
        const marker = `\0GLOSS:${rest}`;
        if (field === "intro") intro.push(marker);
        else if (field === "cta") cta.push(marker);
        else if (field === "section" && section) section.lines.push(marker);
        continue;
      }
      if (mapped === "section") {
        flushSection();
        section = { heading: rest, lines: [] };
        field = "section";
        continue;
      }
      if (mapped === "candidates") {
        field = "candidates";
        if (rest) candidates.push(rest.replace(/^[-*•]\s*/, ""));
        continue;
      }
      if (mapped === "intro") {
        flushSection();
        field = "intro";
        if (rest) intro.push(rest);
        continue;
      }
      if (mapped === "cta") {
        flushSection();
        field = "cta";
        if (rest) cta.push(rest);
        continue;
      }
      if (mapped === "coverTitle") {
        field = "coverTitle";
        if (rest) coverTitle.push(rest);
        continue;
      }
      if (mapped === "coverSubtitle") {
        field = "coverSubtitle";
        if (rest) coverSubtitle.push(rest);
        continue;
      }
      field = "links";
      const inlineUrl = rest.match(/https?:\/\/\S+/);
      if (inlineUrl) links.push(inlineUrl[0].replace(/[),，。]+$/, ""));
      continue;
    }

    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)/);
    if (field === "candidates") {
      const text = (bullet?.[1] || line).trim();
      if (text) candidates.push(text);
      continue;
    }
    if (field === "links") {
      const url = line.match(/https?:\/\/\S+/);
      if (url) links.push(url[0].replace(/[),，。]+$/, ""));
      continue;
    }
    if (field === "intro") {
      pushLoose(intro, line);
      continue;
    }
    if (field === "cta") {
      pushLoose(cta, line);
      continue;
    }
    if (field === "coverTitle") {
      if (line.trim()) coverTitle.push(line.trim());
      continue;
    }
    if (field === "coverSubtitle") {
      if (line.trim()) coverSubtitle.push(line.trim());
      continue;
    }
    if (field === "section" && section) {
      section.lines.push(line);
    }
  }
  flushSection();

  if (!sawStructure) return null;
  const activeTitle = (title || candidates[0] || "").trim();
  const cleanedCandidates = [activeTitle, ...candidates.map((item) => item.trim())]
    .map((item) => item.trim())
    .filter(Boolean);
  const uniqueCandidates = Array.from(new Set(cleanedCandidates));
  if (!activeTitle && uniqueCandidates.length === 0 && sections.length === 0 && intro.join("").trim() === "") {
    return null;
  }
  const introBlock = paragraphsFromLabeledLines(intro, "p-intro");
  const ctaBlock = paragraphsFromLabeledLines(cta, "p-cta");
  const usableSections = sections
    .map((item, index) => {
      const block = paragraphsFromLabeledLines(item.lines, `p-s${index + 1}`);
      return {
        heading: item.heading,
        headingZhGloss: item.headingZhGloss,
        content: block.text,
        zhGloss: block.gloss,
        paragraphs: block.paragraphs,
      };
    })
    .filter((section) => section.content.trim().length > 0);
  if (usableSections.length === 0) return null;
  const finalTitle = activeTitle || uniqueCandidates[0] || "未命名草稿";
  return {
    titleCandidates: uniqueCandidates.length > 0 ? uniqueCandidates : [finalTitle],
    activeTitle: finalTitle,
    titleZhGloss: titleZhGloss.trim() || undefined,
    intro: introBlock.text,
    introZhGloss: introBlock.gloss,
    introParagraphs: introBlock.paragraphs,
    sections: usableSections,
    cta: ctaBlock.text,
    ctaZhGloss: ctaBlock.gloss,
    ctaParagraphs: ctaBlock.paragraphs,
    firstReplyLinks: Array.from(new Set(links)),
    coverTitle: coverTitle.length ? coverTitle.join(" ").trim() : undefined,
    coverSubtitle: coverSubtitle.length ? coverSubtitle.join(" ").trim() : undefined,
  };
}

const INTEL_SOURCE_MAP: Record<string, IntelItem["source"]> = {
  新闻资讯: "新闻资讯",
  新闻: "新闻资讯",
  原文: "新闻资讯",
  "Hacker News": "Hacker News",
  HN: "Hacker News",
  GitHub: "GitHub",
  Reddit: "Reddit",
  YouTube: "YouTube",
  "X 正方": "X 正方",
  正方: "X 正方",
  "X 反方": "X 反方",
  反方: "X 反方",
  数据资料: "数据资料",
  数据: "数据资料",
  网页剪藏: "网页剪藏",
  "AI 整理": "AI 整理",
};

export function parseIntelFromAIResponse(raw: string): IntelItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  for (const chunk of jsonChunks(trimmed)) {
    const arrayText = extractBalanced(stripJsonNoise(chunk), "[");
    if (!arrayText) continue;
    try {
      const parsed = JSON.parse(arrayText) as unknown;
      if (!Array.isArray(parsed)) continue;
      const items = parsed
        .map((row, idx) => intelFromRecord(row, idx))
        .filter((item): item is IntelItem => Boolean(item));
      if (items.length > 0) return items;
    } catch {
      // fall through to plain text
    }
  }

  const blocks = trimmed
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  const pieces = blocks.length > 1 ? blocks : splitNumberedIntel(trimmed);
  return pieces
    .map((block, idx) => intelFromBlock(block, idx))
    .filter((item): item is IntelItem => Boolean(item));
}

function splitNumberedIntel(raw: string): string[] {
  const parts = raw
    .split(/\n(?=\s*\d+[.)]\s+)/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : [raw];
}

function intelFromRecord(row: unknown, idx: number): IntelItem | null {
  if (!row || typeof row !== "object") return null;
  const item = row as Record<string, unknown>;
  const title = String(item.title || item.heading || "").replace(/·/g, " ").trim();
  const snippet = String(item.snippet || item.content || item.summary || "")
    .replace(/·/g, " ")
    .trim();
  if (!title && !snippet) return null;
  const url = String(item.url || item.link || "").trim();
  const source = resolveIntelSource(String(item.source || item.kind || ""));
  return {
    id: `intel-paste-${idx + 1}`,
    source,
    title: title || snippet.slice(0, 42),
    snippet: snippet || title,
    url: /^https?:\/\//i.test(url) ? url : undefined,
    selected: true,
  };
}

function intelFromBlock(block: string, idx: number): IntelItem | null {
  const lines = block
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  let source: IntelItem["source"] = "网页剪藏";
  let first = lines[0].replace(/^\d+[.)]\s*/, "").replace(/^[-*•]\s*/, "");
  const tagged = first.match(/^[\[【]([^\]】]+)[\]】]\s*(.*)$/);
  if (tagged) {
    source = resolveIntelSource(tagged[1]);
    first = tagged[2].trim() || first;
  }
  const urlLine = lines.find((line) => /https?:\/\//i.test(line));
  const url = urlLine?.match(/https?:\/\/\S+/)?.[0].replace(/[),，。]+$/, "");
  const snippet = lines
    .slice(1)
    .filter((line) => line !== urlLine)
    .join("\n")
    .replace(/·/g, " ")
    .trim();
  const title = first.replace(/·/g, " ").trim();
  if (!title && !snippet) return null;
  return {
    id: `intel-paste-${idx + 1}`,
    source,
    title: title || snippet.slice(0, 42),
    snippet: snippet || title,
    url,
    selected: true,
  };
}

function resolveIntelSource(raw: string): IntelItem["source"] {
  const key = raw.trim();
  if (INTEL_SOURCE_MAP[key]) return INTEL_SOURCE_MAP[key];
  if (/反/.test(key)) return "X 反方";
  if (/正/.test(key)) return "X 正方";
  if (/reddit/i.test(key)) return "Reddit";
  if (/youtube/i.test(key)) return "YouTube";
  return "网页剪藏";
}

export function compileIntelToReference(items: IntelItem[]): string {
  const selected = items.filter((item) => item.selected);
  if (selected.length === 0) return "";
  return selected
    .map(
      (item, idx) =>
        `[${idx + 1}] (${item.source}${item.meta ? ` ${item.meta}` : ""}) ${
          item.title
        }\n${item.snippet}${item.url ? `\n出处：${item.url}` : ""}`
    )
    .join("\n\n");
}

export function buildAutoFilledDraft(
  project: ArticleProject
): GeneratedDraftPayload {
  const hot = project.selectedHotTopic;
  const rawTopic = hot?.title || project.topicKeyword || "最新热点追踪";
  const hasZhInRaw = /[\u4e00-\u9fa5]/.test(rawTopic);
  const summaryCore =
    hot?.zhSummary &&
    /[\u4e00-\u9fa5]/.test(hot.zhSummary) &&
    !INSTRUCTIONAL_SUMMARY.test(hot.zhSummary)
      ? hot.zhSummary.split(/[。！？]/)[0]
      : "";
  const zhCore = (
    summaryCore
      ? summaryCore
      : hasZhInRaw
      ? rawTopic
      : `关于「${clipTopicLabel(rawTopic, 36)}」的最新一线动态`
  )
    .replace(/^英文一手热点（[^）]+）：/, "")
    .replace(/^中文热点快讯（[^）]+）：/, "")
    .replace(/·/g, " ")
    .trim();

  const shortCore = clipTopicLabel(zhCore, 28).replace(/…$/, "");
  const angle = (project.selectedAngle || project.angleInput || "").replace(
    /·/g,
    " "
  );

  const selectedIntel = (project.intelItems ?? []).filter(
    (item) => item.selected && !isPlaceholderIntel(item)
  );
  const proIntel = selectedIntel.filter(
    (i) => i.source === "X 正方" || i.source === "新闻资讯" || i.source === "Hacker News"
  );
  const conIntel = selectedIntel.filter(
    (i) => i.source === "X 反方" || i.source === "Reddit"
  );
  const extraIntel = selectedIntel.filter(
    (i) => !proIntel.includes(i) && !conIntel.includes(i)
  );

  const titleCandidates = [
    `${shortCore} 这事比表面严重得多`,
    `别只看热闹 ${shortCore} 背后真正变天的是什么`,
    `我扒完一手出处后对「${clipTopicLabel(shortCore, 16)}」的真实判断`,
    `${shortCore} 对普通人和行业到底意味着什么`,
  ].map(sanitizeVoiceText);

  const hasIntel = selectedIntel.length > 0;
  const intro = sanitizeVoiceText(
    hasIntel
      ? `${zhCore}。${
          angle
            ? `我顺着「${angle}」把一手出处和社区讨论翻了一遍，`
            : "我把一手出处和正反讨论翻了一遍，"
        }结论很明确：这不是一次常规更新，而是格局直接改写的信号。`
      : `${zhCore}。判断先写在这里：值得发的不是复述标题，而是这件事到底改变了谁的做法。下面先留出结构，等核实过的全文贴回来再整篇替换。`
  );

  const formatIntelLines = (list: IntelItem[], fallback: string) =>
    list.length > 0
      ? list
          .slice(0, 3)
          .map((item) => `${item.title}：${item.snippet}`)
          .join("\n\n")
      : fallback;

  const sections: GeneratedDraftPayload["sections"] = [
    {
      heading: "先看核实过的一手事实",
      content: sanitizeVoiceText(
        formatIntelLines(
          proIntel.length > 0 ? proIntel : selectedIntel,
          `围绕「${shortCore}」，手头还没有可以引用的一手出处。这一段先留着：发生了什么、谁说的、链接在哪。没有核实过的数字不要往里填。`
        )
      ),
      imageCaption: hot?.source ? `建议截取 ${hot.source} 原文关键段落或数据图` : "建议配一手原文截图",
    },
    {
      heading: "社区正反交锋 反对者到底在担心什么",
      content: sanitizeVoiceText(
        formatIntelLines(
          conIntel,
          hasIntel
            ? `支持者看到的是效率与先发红利，但反对声音集中在落地成本、合规风险以及短期过度炒作。把两边论据放一起看，真正的分歧在于谁来承担试错代价。`
            : `正反两边都还没贴回来。支持的人通常会强调省下来的时间，反对的人会盯质量、成本和谁来背锅。等搜集结果贴进来，再写成具体交锋。`
        )
      ),
      imageCaption: "建议截取 X 或 Reddit 高赞正反评论合图",
    },
    {
      heading: "落到具体场景 对你我的真实影响",
      content: sanitizeVoiceText(
        formatIntelLines(
          extraIntel,
          hasIntel
            ? `放到日常工作流和真实决策里看，这件事最直接的影响不是多了一个新名词，而是旧做法的性价比开始快速掉队。提前把信源和工具链换掉的人会先拿到红利。`
            : `落到具体工作流之前，先别下「已经变天」这种结论。等正文换成带出处的版本，再写它改变了哪一步操作。`
        )
      ),
      imageCaption: "建议配真实实测或对比数据截图",
    },
  ];

  const cta = sanitizeVoiceText(
    "风向已经变了，继续按老一套观望只会越落越远。"
  );

  const links = Array.from(
    new Set(
      [
        hot?.url,
        ...selectedIntel.map((i) => i.url),
        ...(project.firstReplyLinks ?? []),
      ].filter((u): u is string => Boolean(u))
    )
  );

  const rawPayload: GeneratedDraftPayload = {
    titleCandidates,
    activeTitle: titleCandidates[0],
    intro,
    sections,
    cta,
    firstReplyLinks: links,
    coverTitle: shortCore.slice(0, 16),
    coverSubtitle: angle ? angle.slice(0, 24) : "一手出处核查与真实判断",
  };

  const withMark = (payload: GeneratedDraftPayload): GeneratedDraftPayload => ({
    ...payload,
    intro: payload.intro.startsWith(PLACEHOLDER_DRAFT_MARK)
      ? payload.intro
      : `${PLACEHOLDER_DRAFT_MARK}${payload.intro}`,
  });

  if (project.targetAudience === "zh-TW") {
    return withMark({
      ...rawPayload,
      titleCandidates: rawPayload.titleCandidates.map(convertToTraditional),
      activeTitle: convertToTraditional(rawPayload.activeTitle),
      intro: convertToTraditional(rawPayload.intro),
      sections: rawPayload.sections.map((s) => ({
        heading: convertToTraditional(s.heading),
        content: convertToTraditional(s.content),
        imageCaption: s.imageCaption
          ? convertToTraditional(s.imageCaption)
          : undefined,
      })),
      cta: convertToTraditional(rawPayload.cta),
      coverTitle: rawPayload.coverTitle
        ? convertToTraditional(rawPayload.coverTitle)
        : undefined,
      coverSubtitle: rawPayload.coverSubtitle
        ? convertToTraditional(rawPayload.coverSubtitle)
        : undefined,
    });
  }

  return withMark(rawPayload);
}
