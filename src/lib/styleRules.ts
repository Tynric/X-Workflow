import {
  CHINESE_SYSTEM_PROMPT,
  CHINESE_VOICE_RULES,
  ENGLISH_SYSTEM_PROMPT,
  ENGLISH_VOICE_RULES,
} from "@/lib/promptPacks";

export const DEFAULT_VOICE_RULES_ZH = CHINESE_VOICE_RULES.trim();
export const DEFAULT_VOICE_RULES = DEFAULT_VOICE_RULES_ZH;
export const DEFAULT_VOICE_RULES_EN = ENGLISH_VOICE_RULES.trim();
export const SYSTEM_PROMPT_ZH = CHINESE_SYSTEM_PROMPT.trim();
export const SYSTEM_PROMPT_EN = ENGLISH_SYSTEM_PROMPT.trim();

/** Previous built-in Chinese voice. Identical saved text is not a custom voice. */
export const LEGACY_DEFAULT_VOICE_RULES = `总原则
- 只写真实核实过的内容，不编造体验，不编数据
- 第一人称视角，新闻稿也要以我的关注、我的使用、我的判断来写
- 禁用间隔号「·」，分隔用空格

口气
- 说人话，不要 AI 腔，句子短，干练直接
- 禁止铺垫表态，「先说人话」「我把话说满」这类开场一律不要，上来就摆内容

观点
- 每篇必须有判断和争论点，话说满不留余地，产品放在判断后面
- 必须写清有什么用、严重在哪，不能只摆事实和数据
- 新闻类留白，少信息多震惊留悬念；方法类写全

钩子
- 开头先戳读者或先下判断，新闻帖不写成新闻报道

结构排版
- 不要整齐分点和并列排比，机制落到具体场景举例
- 段间留空行，长文为主载体，新闻帖要短，链接放首评
- 结尾用结论收束，不写「我打算……」式表态，文章不用评论区互动式收尾

配图证据
- 只用真实截图，截不到只给链接，绝不文字卡充数
- 对比图只摆数据，无评语无标签无红字；数据多用图不用正文堆数字
- 配图写实像随手拍，同场景拼成一张合图`;

const FORBIDDEN_OPENERS = [
  /^先说人话[：:，,\s]*/gm,
  /^我把话说满[：:，,\s]*/gm,
  /^不得不说[：:，,\s]*/gm,
  /^众所周知[：:，,\s]*/gm,
  /^值得关注的是[：:，,\s]*/gm,
];

const FORMULA_OPENERS =
  /^(?:here(?:'|’)s the thing|let(?:'|’)s dive in|that(?:'|’)s the real unlock|it(?:'|’)s important to note|in conclusion|in summary|certainly!|as an ai language model|let that sink in|read that again|on tuesday|in a statement)[:\s,—-]*/i;

export function sanitizeVoiceText(text: string): string {
  return text
    .replace(/·/g, " ")
    .split(/(\n+)/)
    .map((part) => {
      if (/^\n+$/.test(part)) return part;
      return part
        .split(/(?<=[.!?])\s+/)
        .map((sentence) => {
          let next = sentence;
          for (const pattern of FORBIDDEN_OPENERS) next = next.replace(pattern, "");
          return next.replace(FORMULA_OPENERS, "").replace(/[ \t]{2,}/g, " ").trim();
        })
        .filter(Boolean)
        .join(" ");
    })
    .join("")
    .trim();
}

export function countChineseAiCluster(section: string): number {
  let hits = 0;
  if (/据悉|日前|记者获悉|官方消息称|某公司于/.test(section)) hits += 1;
  if (/先说人话|我把话说满|不得不说/.test(section)) hits += 1;
  if (/总而言之|综上所述/.test(section)) hits += 1;
  if (/你怎么看|评论区聊聊|欢迎留言|欢迎讨论/.test(section)) hits += 1;
  if (/我打算/.test(section)) hits += 1;
  if (/赋能|打造闭环|一文读懂|深度剖析|全面解读/.test(section)) hits += 1;
  if (section.includes("·")) hits += 1;
  return hits;
}

export function countEnglishAiCluster(section: string): number {
  let hits = 0;
  if (/it(?:'|’)s not\b[^.]{0,80}\bit(?:'|’)s\b/i.test(section) || /isn(?:'|’)t just\b/i.test(section)) {
    hits += 1;
  }
  if (/here(?:'|’)s the thing|let(?:'|’)s dive in|that(?:'|’)s the real unlock|at its core/i.test(section)) {
    hits += 1;
  }
  if (/(^|[.!?]\s+)(moreover|furthermore|it(?:'|’)s important to note)\b/i.test(section)) {
    hits += 1;
  }
  if (/let that sink in|read that again/i.test(section)) hits += 1;
  if (/\bin conclusion\b|\bin summary\b/i.test(section)) hits += 1;
  if (/\blet me know in the comments\b/i.test(section)) hits += 1;
  if (/\bon tuesday\b|\bin a statement\b/i.test(section)) hits += 1;
  if (/what do you think\??/i.test(section)) hits += 1;
  if (/\bfollow me\b|\brt the first\b/i.test(section)) hits += 1;
  if (/certainly!|as an ai language model|here(?:'|’)s a revised version/i.test(section)) hits += 1;
  if (/\b(delve|leverage|utilize|tapestry|game-changer|testament to)\b/i.test(section)) hits += 1;
  return hits;
}

export interface VoiceLintWarning {
  rule: string;
  detail: string;
}

export function checkVoiceViolations(text: string): VoiceLintWarning[] {
  const warnings: VoiceLintWarning[] = [];
  if (text.includes("·")) {
    warnings.push({
      rule: "禁用间隔号",
      detail: "正文包含间隔号「·」，建议替换为空格",
    });
  }
  if (/(先说人话|我把话说满|不得不说|值得注意的是|总而言之|据悉|日前|记者获悉|官方消息称)/.test(text)) {
    warnings.push({
      rule: "禁止铺垫表态",
      detail: "检测到套话或铺垫开场，建议删除直接给判断",
    });
  }
  if (
    /(评论区聊聊|你怎么看|欢迎留言|欢迎讨论|我打算|总而言之|what do you think\??|thoughts\?|agree or disagree|sound off|drop a comment|let me know (?:what you think|in the comments)|in conclusion|in summary)/i.test(
      text
    )
  ) {
    warnings.push({
      rule: "结尾收束规范",
      detail: "结尾出现互动式提问或引流问句，请改成能带走的结论或今天能做的一步",
    });
  }
  const sections = text.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  const blocks = sections.length > 0 ? sections : [text];
  const englishWorst = Math.max(0, ...blocks.map(countEnglishAiCluster));
  const chineseWorst = Math.max(0, ...blocks.map(countChineseAiCluster));
  const worst = englishWorst;
  if (chineseWorst >= 3) {
    warnings.push({
      rule: "中文套话",
      detail: "同一段里凑满 3 个中文套话特征，需要重写这一段",
    });
  } else if (chineseWorst > 0) {
    warnings.push({
      rule: "中文用词提示",
      detail: "出现单个中文套话，先改这一处，未到整段失败",
    });
  }
  if (worst >= 3) {
    warnings.push({
      rule: "英文套话",
      detail: "同一节里凑满 3 个可检测 AI 腔特征，需要重写这一节",
    });
  } else if (worst > 0) {
    warnings.push({
      rule: "英文用词提示",
      detail: "出现单个禁用词或套话，先改这一处，未到整节失败",
    });
  }
  return warnings;
}
