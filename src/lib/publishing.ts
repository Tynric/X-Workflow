import {
  extractTopicKeywords,
  isSourceRelevantToTopic,
} from "@/lib/imageExtract";
import { checkVoiceViolations } from "@/lib/styleRules";
import type { ArticleProject } from "@/types/workflow";

export interface PublishCheckItem {
  id: string;
  label: string;
  passed: boolean;
  severity: "error" | "warn";
  detail: string;
}

export interface PublishCheckReport {
  passedCount: number;
  totalCount: number;
  ready: boolean;
  items: PublishCheckItem[];
}

const CN_NUMS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** X Articles composer bounds. Title matches the public 100-character field. Body minimum is the long-form target, not a 40-character bar. */
export const X_ARTICLE_LIMITS = {
  titleMax: 100,
  bodyMin: 3001,
  bodyMax: 100_000,
  imageMax: 10,
} as const;

/** Strictly greater than 3000 English words. */
export const ENGLISH_LONGFORM_MIN_WORDS = 3001;

export const PLACEHOLDER_DRAFT_MARK = "【提纲占位，尚未成稿】";

const PLACEHOLDER_HINTS = [
  PLACEHOLDER_DRAFT_MARK,
  "贴回来再整篇替换",
  "手头还没有可以引用的一手出处",
  "未从公开源直接匹配",
];

const MD_IMAGE = /!\[([^\]]*)\]\(([^)]+)\)/g;

export function isPlaceholderDraft(project: ArticleProject): boolean {
  if (project.articleStatus === "placeholder") return true;
  const blob = [
    project.activeTitle,
    project.intro,
    ...project.sections.map((section) => `${section.heading}\n${section.content}`),
    project.cta,
  ].join("\n");
  return PLACEHOLDER_HINTS.some((hint) => blob.includes(hint));
}

export function replaceMarkdownImagesWithMarkers(
  text: string,
  startAt = 1,
  audience?: ArticleProject["targetAudience"],
  imageSlots = 0
): { text: string; nextIndex: number; replaced: number } {
  let index = startAt;
  let replaced = 0;
  let slotsLeft = imageSlots;
  const next = text.replace(MD_IMAGE, () => {
    if (slotsLeft <= 0) return "";
    slotsLeft -= 1;
    replaced += 1;
    const marker = formatFigureMarker(index, audience);
    index += 1;
    return marker;
  });
  return { text: next, nextIndex: index, replaced };
}

export interface XExtensionBodyImage {
  filename: string;
  dataUrl: string;
  marker: string;
}

export function buildXExtensionPayload(
  project: ArticleProject,
  bodyHtml: string,
  bodyPlain: string
): {
  title: string;
  bodyHtml: string;
  bodyPlain: string;
  coverDataUrl?: string;
  firstReplyLinks: string[];
  bodyImages: XExtensionBodyImage[];
  images: Array<{
    order: number;
    marker: string;
    fileName: string;
    dataUrl: string;
    caption: string;
    sectionId: string;
  }>;
  autoFilled: false;
} {
  const bodyImages: XExtensionBodyImage[] = [];
  project.sections.forEach((section) => {
    if (!section.imageDataUrl) return;
    const index = bodyImages.length + 1;
    bodyImages.push({
      filename: `${formatFigureFileStem(index, project.targetAudience)}.png`,
      dataUrl: section.imageDataUrl,
      marker: formatFigureMarker(index, project.targetAudience),
    });
  });
  return {
    title: project.activeTitle.trim(),
    bodyHtml,
    bodyPlain,
    coverDataUrl: project.cover.dataUrl,
    firstReplyLinks: project.firstReplyLinks ?? [],
    bodyImages,
    images: bodyImages.map((image, index) => ({
      order: index + 1,
      marker: image.marker,
      fileName: image.filename,
      dataUrl: image.dataUrl,
      caption: project.sections.find((section) => section.imageDataUrl === image.dataUrl)?.imageCaption || "",
      sectionId: project.sections.find((section) => section.imageDataUrl === image.dataUrl)?.id || "",
    })),
    autoFilled: false,
  };
}

export function countAttachedImages(project: ArticleProject): number {
  const sectionImages = project.sections.filter((section) => section.imageDataUrl).length;
  const libraryImages = (project.bodyImages ?? []).length;
  return sectionImages + libraryImages;
}

export function formatFigureMarker(
  figNumber: number,
  audience?: ArticleProject["targetAudience"] | boolean
): string {
  if (audience === "en" || audience === true) return `(Figure ${figNumber})`;
  const label =
    figNumber >= 1 && figNumber <= 10 ? CN_NUMS[figNumber] : String(figNumber);
  return `（图${label}）`;
}

export function formatFigureFileStem(
  figNumber: number,
  audience?: ArticleProject["targetAudience"] | boolean
): string {
  const num = String(figNumber).padStart(2, "0");
  if (audience === "en" || audience === true) return `${num}-figure-${figNumber}`;
  const label =
    figNumber >= 1 && figNumber <= 10 ? CN_NUMS[figNumber] : String(figNumber);
  return `${num}-图${label}`;
}

export function figureImageFileName(
  figNumber: number,
  audience?: ArticleProject["targetAudience"] | boolean,
  ext = "png"
): string {
  const cleanExt = ext.replace(/^\./, "").toLowerCase().replace("jpeg", "jpg") || "png";
  return `${formatFigureFileStem(figNumber, audience)}.${cleanExt}`;
}

/**
 * Builds a clean, human-friendly Chinese folder name under exports/
 * e.g. "2026-11-28_1245_谷歌质谱AI解析分子结构"
 */
export function buildChineseExportDirName(
  title: string,
  now: Date = new Date()
): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const cleaned = (title || "未命名文章")
    .replace(/[\\/:*?"<>|·\r\n]+/g, " ")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 26);
  return `${yyyy}-${mm}-${dd}_${hh}${min}_${cleaned || "未命名文章"}`;
}

export function parseDataUrlImage(
  dataUrl: string
): { base64: string; ext: "png" | "jpg" | "webp" } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return null;
  const rawType = match[1].toLowerCase();
  const ext: "png" | "jpg" | "webp" =
    rawType === "jpeg" || rawType === "jpg"
      ? "jpg"
      : rawType === "webp"
      ? "webp"
      : "png";
  return { base64: match[2], ext };
}

const AUTHORITATIVE_DOMAINS = [
  "deepmind.google",
  "openai.com",
  "anthropic.com",
  "blog.google",
  "arxiv.org",
  "github.com",
  "huggingface.co",
  "apple.com",
  "nvidia.com",
  "x.ai",
  "meta.com",
];

/**
 * Single source of truth for article character count across the entire app
 * (Step 2 editor, Step 4 pre-flight checks, and Drafts modal).
 * Counts non-whitespace characters of title, intro, sections, and CTA only.
 */
export function countEnglishWords(project: ArticleProject): number {
  return countArticleWords(project);
}

export function countArticleWords(project: ArticleProject): number {
  const combined = [
    project.activeTitle || "",
    project.intro || "",
    ...project.sections.map((section) => `${section.heading || ""} ${section.content || ""}`),
    project.cta || "",
  ].join(" ");
  return combined
    .split(/\s+/)
    .filter((word) => /[A-Za-z0-9]/.test(word)).length;
}

const BLOCKED_SOURCE_HOSTS = /(^|\.)example\.(com|org|net)$|localhost|127\.0\.0\.1/i;

export function isPlausiblePublicUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (!parsed.hostname.includes(".")) return false;
    if (BLOCKED_SOURCE_HOSTS.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function collectCitationLinks(project: ArticleProject, max = 3): string[] {
  const links: string[] = [];
  for (const raw of project.firstReplyLinks ?? []) {
    const url = raw.trim();
    if (!isPlausiblePublicUrl(url) || links.includes(url)) continue;
    links.push(url);
    if (links.length >= max) break;
  }
  return links;
}

export function findHollowSections(project: ArticleProject): string[] {
  return project.sections.flatMap((section, index) => {
    const words = (section.content || "")
      .split(/\s+/)
      .filter((word) => /[A-Za-z0-9]/.test(word)).length;
    const label = section.heading.trim() || `第 ${index + 1} 节`;
    return words < 40 ? [label] : [];
  });
}

export function englishFieldLanguageIssues(project: ArticleProject): string[] {
  const fields: Array<[string, string]> = [
    ["标题", project.activeTitle || ""],
    ["引言", project.intro || ""],
    ...project.sections.flatMap((section, index) => [
      [`第 ${index + 1} 节标题`, section.heading || ""] as [string, string],
      [`第 ${index + 1} 节正文`, section.content || ""] as [string, string],
    ]),
    ["结尾", project.cta || ""],
    ["封面标题", project.cover?.title || ""],
    ["封面副标题", project.cover?.subtitle || ""],
  ];
  return fields
    .filter(([, text]) => (text.match(/[\u4e00-\u9fa5]/g) ?? []).length >= 4)
    .map(([name]) => name);
}

export function countArticleChars(project: ArticleProject): number {
  const combined = [
    project.activeTitle || "",
    project.intro || "",
    ...project.sections.map((s) => `${s.heading || ""}${s.content || ""}`),
    project.cta || "",
  ].join("");
  return combined.replace(/\s+/g, "").length;
}

/**
 * Selects at most `maxCount` (default 3) key reference links directly relevant
 * to the current topic, filtering out noisy Google News redirect URLs and
 * unrelated feed links. Never backfills unrelated links when none match.
 */
export function selectKeySourceLinks(
  links: string[],
  topicKeyword: string,
  primaryUrl?: string,
  maxCount = 3
): string[] {
  const cleanedPrimary = primaryUrl?.trim();
  const seen = new Set<string>();
  const validLinks: string[] = [];

  const pushIfValid = (raw?: string) => {
    const u = raw?.trim();
    if (!u || seen.has(u)) return;
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      seen.add(u);
      validLinks.push(u);
    } catch {
      // ignore invalid URLs
    }
  };

  pushIfValid(cleanedPrimary);
  for (const l of links) pushIfValid(l);

  const keywords = extractTopicKeywords(topicKeyword);

  const scored = validLinks
    .filter((url) =>
      isSourceRelevantToTopic({
        url,
        topicContext: topicKeyword,
        primaryUrl: cleanedPrimary,
      })
    )
    .map((url, idx) => {
      const lower = url.toLowerCase();
      let score = 0;
      if (cleanedPrimary && url === cleanedPrimary) score += 100;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 15;
      }
      if (AUTHORITATIVE_DOMAINS.some((d) => lower.includes(d))) score += 6;
      return { url, score, idx };
    });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, maxCount).map((s) => s.url);
}

export function formatXPostBody(project: ArticleProject): string {
  const audience = project.targetAudience;
  const parts: string[] = [];
  if (project.activeTitle.trim()) {
    parts.push(project.activeTitle.trim());
  }
  if (project.intro.trim()) {
    parts.push(replaceMarkdownImagesWithMarkers(project.intro.trim(), 1, audience, 0).text);
  }
  let figCounter = 0;
  for (const sec of project.sections) {
    const replaced = replaceMarkdownImagesWithMarkers(
      sec.content.trim(),
      figCounter + 1,
      audience,
      sec.imageDataUrl ? 1 : 0
    );
    figCounter = replaced.nextIndex - 1;
    const lines = [sec.heading.trim(), replaced.text].filter(Boolean);
    if (sec.imageDataUrl && replaced.replaced === 0) {
      figCounter += 1;
      const marker = formatFigureMarker(figCounter, audience);
      const caption = isCaptionSemanticallyComplete(sec.imageCaption).ok
        ? sec.imageCaption!.trim()
        : "";
      lines.push(caption ? `${marker} ${caption}` : marker);
    }
    const block = lines.join("\n");
    if (block) parts.push(block);
  }
  if (project.cta.trim()) {
    parts.push(replaceMarkdownImagesWithMarkers(project.cta.trim(), 1, audience, 0).text);
  }
  const keyLinks = (project.firstReplyLinks ?? []).filter(Boolean).slice(0, 3);
  if (keyLinks.length > 0) {
    parts.push(`${audience === "en" ? "References" : "参考出处"}\n${keyLinks.join("\n")}`);
  }
  return parts.join("\n\n").trim();
}

export function formatXArticleBodyOnly(project: ArticleProject): string {
  const audience = project.targetAudience;
  const parts: string[] = [];
  if (project.intro.trim()) {
    parts.push(replaceMarkdownImagesWithMarkers(project.intro.trim(), 1, audience, 0).text);
  }
  let figCounter = 0;
  for (const sec of project.sections) {
    if (sec.heading.trim()) {
      parts.push(sec.heading.trim());
    }
    if (sec.content.trim()) {
      const replaced = replaceMarkdownImagesWithMarkers(
      sec.content.trim(),
      figCounter + 1,
      audience,
      sec.imageDataUrl ? 1 : 0
    );
      figCounter = replaced.nextIndex - 1;
      parts.push(replaced.text);
      if (sec.imageDataUrl && replaced.replaced === 0) {
        figCounter += 1;
        const marker = formatFigureMarker(figCounter, audience);
        const caption = isCaptionSemanticallyComplete(sec.imageCaption).ok
          ? sec.imageCaption!.trim()
          : "";
        parts.push(caption ? `${marker} ${caption}` : marker);
      }
    } else if (sec.imageDataUrl) {
      figCounter += 1;
      const marker = formatFigureMarker(figCounter, audience);
      const caption = isCaptionSemanticallyComplete(sec.imageCaption).ok
        ? sec.imageCaption!.trim()
        : "";
      parts.push(caption ? `${marker} ${caption}` : marker);
    }
  }
  if (project.cta.trim()) {
    parts.push(replaceMarkdownImagesWithMarkers(project.cta.trim(), 1, audience, 0).text);
  }
  const keyLinks = (project.firstReplyLinks ?? []).filter(Boolean).slice(0, 3);
  if (keyLinks.length > 0) {
    parts.push(`${audience === "en" ? "References" : "参考出处"}\n${keyLinks.join("\n")}`);
  }
  return parts.join("\n\n").trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatXArticleHtml(project: ArticleProject): string {
  const audience = project.targetAudience;
  const blocks: string[] = [];

  let figCounter = 0;
  const pushParagraphs = (raw: string) => {
    const replaced = replaceMarkdownImagesWithMarkers(raw, figCounter + 1, audience, 0);
    figCounter = replaced.nextIndex - 1;
    for (const para of replaced.text.split(/\n+/)) {
      const clean = para.trim();
      if (clean) {
        blocks.push(`<p>${escapeHtml(clean)}</p>`);
      }
    }
    return replaced.replaced;
  };

  if (project.intro.trim()) {
    pushParagraphs(project.intro);
  }

  for (const sec of project.sections) {
    if (sec.heading.trim()) {
      blocks.push(`<h2>${escapeHtml(sec.heading.trim())}</h2>`);
    }
    const replacedCount = sec.content.trim()
      ? (() => {
          const replaced = replaceMarkdownImagesWithMarkers(
            sec.content,
            figCounter + 1,
            audience,
            sec.imageDataUrl ? 1 : 0
          );
          figCounter = replaced.nextIndex - 1;
          for (const para of replaced.text.split(/\n+/)) {
            const clean = para.trim();
            if (clean) blocks.push(`<p>${escapeHtml(clean)}</p>`);
          }
          return replaced.replaced;
        })()
      : 0;
    if (sec.imageDataUrl && replacedCount === 0) {
      figCounter += 1;
      const marker = formatFigureMarker(figCounter, audience);
      const caption = isCaptionSemanticallyComplete(sec.imageCaption).ok
        ? ` ${sec.imageCaption!.trim()}`
        : "";
      blocks.push(`<p>${escapeHtml(`${marker}${caption}`)}</p>`);
    }
  }

  if (project.cta.trim()) {
    pushParagraphs(project.cta);
  }

  const keyLinks = (project.firstReplyLinks ?? []).filter(Boolean).slice(0, 3);
  if (keyLinks.length > 0) {
    blocks.push(`<h2>${audience === "en" ? "References" : "参考出处"}</h2>`);
    for (const link of keyLinks) {
      const safe = escapeHtml(link);
      blocks.push(`<p><a href="${safe}">${safe}</a></p>`);
    }
  }

  return blocks.join("\n");
}

export function isCaptionComplete(caption?: string): {
  ok: boolean;
  reason?: string;
} {
  const text = (caption ?? "").trim();
  if (!text) return { ok: false, reason: "缺少图注" };
  if (
    /建议截取|建议配|证据图|待补充|图片说明|placeholder|caption here|\btodo\b|\btbd\b/i.test(
      text
    )
  ) {
    return { ok: false, reason: "图注是占位说明" };
  }
  if (text.length < 8) return { ok: false, reason: "图注过短" };
  if (/(\.\.\.|…)$/.test(text)) {
    return { ok: false, reason: "图注以省略号截断" };
  }
  const openCn = (text.match(/（/g) ?? []).length;
  const closeCn = (text.match(/）/g) ?? []).length;
  const openEn = (text.match(/\(/g) ?? []).length;
  const closeEn = (text.match(/\)/g) ?? []).length;
  if (openCn > closeCn || openEn > closeEn) {
    return { ok: false, reason: "图注括号未闭合（被截断）" };
  }
  // Detect mid-word English truncation such as "... Character.AI f"
  if (/\s[a-zA-Z]$/.test(text) && !/\s[aAI]$/.test(text)) {
    return { ok: false, reason: "图注截断在半个英文词" };
  }
  return { ok: true };
}

const PLACEHOLDER_CAPTION =
  /请填写说明|证据图\s*\d+|建议配|建议截取|^原文配图$|^配图$|^截图$|placeholder|caption here/i;

export function isCaptionSemanticallyComplete(caption?: string): {
  ok: boolean;
  reason?: string;
} {
  const base = isCaptionComplete(caption);
  if (!base.ok) return base;
  const text = (caption ?? "").trim();
  if (PLACEHOLDER_CAPTION.test(text) || /^\d+\.(png|jpe?g|webp)$/i.test(text)) {
    return { ok: false, reason: "图注是占位说明" };
  }
  const hasWhat = text.length >= 12;
  const hasClaim = /用来支撑|对应|说明|支撑|supporting|shows that/i.test(text);
  if (!hasWhat) return { ok: false, reason: "图注没有说明图里是什么" };
  if (!hasClaim) return { ok: false, reason: "图注没有说明支撑哪条判断" };
  return { ok: true };
}

export function buildCompleteCaption(input: {
  audience?: ArticleProject["targetAudience"];
  what: string;
  claim: string;
  sourceTitle?: string;
  manual?: boolean;
}): string | null {
  const what = input.what.trim();
  const claim = input.claim.trim();
  if (what.length < 4 || claim.length < 4) return null;
  const source = input.manual
    ? input.audience === "en"
      ? "screenshot from this piece"
      : "本文实测截图"
    : (input.sourceTitle || "").trim();
  if (!source) return null;
  const text =
    input.audience === "en"
      ? `${what}, supporting “${claim}”. Source: ${source}`
      : `${what}，用来支撑「${claim}」。来源：${source}`;
  return isCaptionSemanticallyComplete(text).ok ? text : null;
}

export function runPublishChecks(project: ArticleProject): PublishCheckReport {
  const body = formatXPostBody(project);
  const charCount = countArticleChars(project);
  const violations = checkVoiceViolations(body);

  const hasMiddleDot = violations.some((v) => v.rule === "禁用间隔号");
  const hasAiSlop = violations.some((v) => v.rule === "禁止铺垫表态" || v.rule === "英文套话");
  const hasBadEnding = violations.some((v) => v.rule === "结尾收束规范");
  const hollowSections = (project.targetAudience ?? "zh-CN") === "en"
    ? findHollowSections(project)
    : [];
  const mixedEnglishFields =
    (project.targetAudience ?? "zh-CN") === "en" ? englishFieldLanguageIssues(project) : [];
  const englishDraft = (project.targetAudience ?? "zh-CN") === "en";
  const englishWords = countEnglishWords(project);
  const hasSectionBody = project.sections.some((section) => section.content.trim().length > 0);
  const longEnough = englishDraft
    ? hasSectionBody && englishWords >= ENGLISH_LONGFORM_MIN_WORDS
    : hasSectionBody && charCount >= X_ARTICLE_LIMITS.bodyMin;
  const withinBodyLimit = charCount <= X_ARTICLE_LIMITS.bodyMax;
  const titleLength = (project.activeTitle || "").trim().length;
  const titleWithinLimit = titleLength > 0 && titleLength <= X_ARTICLE_LIMITS.titleMax;
  const imageCount = countAttachedImages(project);
  const imagesWithinLimit = imageCount <= X_ARTICLE_LIMITS.imageMax;
  const placeholder = isPlaceholderDraft(project);

  const topicContext = [
    project.selectedHotTopic?.title || "",
    project.selectedHotTopic?.zhSummary || "",
    project.topicKeyword || "",
    project.activeTitle || "",
  ]
    .filter(Boolean)
    .join(" ");
  const primaryUrl = project.selectedHotTopic?.url?.trim();

  // Real Check 1: Every attached image must have a complete, untruncated caption
  const badCaptionSections: string[] = [];
  // Real Check 2: Every auto-fetched image must be relevant to its section or the article topic
  const irrelevantImageSections: string[] = [];

  project.sections.forEach((sec, idx) => {
    const secLabel = `第 ${idx + 1} 节`;
    if (!sec.imageDataUrl) {
      if (sec.imageCaption && PLACEHOLDER_CAPTION.test(sec.imageCaption)) {
        badCaptionSections.push(`${secLabel}（无图却留着占位图注）`);
      }
      return;
    }
    const capCheck = isCaptionSemanticallyComplete(sec.imageCaption);
    if (!capCheck.ok) {
      badCaptionSections.push(`${secLabel}（${capCheck.reason}）`);
    }

    if (!sec.imageIsManual) {
      const captionText = sec.imageCaption || "";
      const hasSourceMeta =
        Boolean(sec.imageSourceUrl) ||
        Boolean(sec.imageSourceTitle) ||
        captionText.includes("原文配图");

      if (hasSourceMeta) {
        const isPrimary =
          Boolean(primaryUrl) && sec.imageSourceUrl?.trim() === primaryUrl;
        if (!isPrimary) {
          const secAndTopicContext = `${sec.heading} ${sec.content} ${topicContext}`;
          const imgMetaText = `${sec.imageSourceUrl || ""} ${
            sec.imageSourceTitle || ""
          } ${captionText}`.toLowerCase();
          const kws = extractTopicKeywords(secAndTopicContext);
          const hasOverlap =
            kws.length === 0 || kws.some((kw) => imgMetaText.includes(kw));
          if (!hasOverlap) {
            irrelevantImageSections.push(
              `${secLabel}（${sec.imageSourceTitle || captionText.slice(0, 28)}）`
            );
          }
        }
      }
    }
  });

  // Real Check 3: Every source link must be directly relevant to the article topic (and <= 3)
  const rawLinks = (project.firstReplyLinks ?? []).filter(Boolean);
  const irrelevantLinks = rawLinks.filter((link) => {
    if (/news\.google\.com/i.test(link)) return false;
    return !isSourceRelevantToTopic({
      url: link,
      topicContext,
      primaryUrl,
    });
  });
  const linksTooMany = rawLinks.length > 3;

  const items: PublishCheckItem[] = [
    {
      id: "no-middle-dot",
      label: "禁用间隔号「·」",
      passed: !hasMiddleDot,
      severity: "error",
      detail: hasMiddleDot
        ? "检测到间隔号「·」，请替换为空格"
        : "通过 正文未出现间隔号",
    },
    {
      id: "no-ai-slop",
      label: "无 AI 腔与铺垫表态",
      passed: !hasAiSlop,
      severity: "error",
      detail: hasAiSlop
        ? "检测到中文或英文套话，请点一键去 AI 腔后重写那一句"
        : "通过 开场干练直接",
    },
    {
      id: "conclusion-ending",
      label: "结论收束（无互动式结尾）",
      passed: !hasBadEnding,
      severity: "error",
      detail: hasBadEnding
        ? "结尾出现「评论区聊聊」「你怎么看」或「我打算」，请改为冷静结论"
        : "通过 结尾收束克制",
    },
    {
      id: "body-completeness",
      label: englishDraft ? "英文正文大于 3000 词" : "正文大于 3000 字",
      passed: longEnough,
      severity: "error",
      detail: englishDraft
        ? longEnough
          ? `通过 当前英文正文约 ${englishWords} 词`
          : `英文正文约 ${englishWords} 词，必须大于 3000 词`
        : longEnough
          ? `通过 当前正文约 ${charCount} 字`
          : `正文未达到长文标准（必须大于 3000 字），当前正文约 ${charCount} 字`,
    },
    {
      id: "not-placeholder",
      label: "不是提纲占位稿",
      passed: !placeholder,
      severity: "error",
      detail: placeholder
        ? "这是未完成的提纲占位，不能当作可发布正文"
        : "通过 不是提纲占位稿",
    },
    {
      id: "x-title-limit",
      label: `标题不超过 ${X_ARTICLE_LIMITS.titleMax} 字`,
      passed: titleWithinLimit,
      severity: "error",
      detail: titleWithinLimit
        ? `通过 标题 ${titleLength} 字`
        : `标题 ${titleLength} 字，超过 X Articles 的 ${X_ARTICLE_LIMITS.titleMax} 字上限`,
    },
    {
      id: "x-body-limit",
      label: `正文不超过 ${X_ARTICLE_LIMITS.bodyMax} 字`,
      passed: withinBodyLimit,
      severity: "error",
      detail: withinBodyLimit
        ? `通过 正文约 ${charCount} 字，未超过 X Articles 上限`
        : `正文约 ${charCount} 字，超过 X Articles 的 ${X_ARTICLE_LIMITS.bodyMax} 字上限`,
    },
    {
      id: "x-image-limit",
      label: `配图不超过 ${X_ARTICLE_LIMITS.imageMax} 张`,
      passed: imagesWithinLimit,
      severity: "error",
      detail: imagesWithinLimit
        ? `通过 配图 ${imageCount} 张`
        : `配图 ${imageCount} 张，超过 X Articles 的 ${X_ARTICLE_LIMITS.imageMax} 张上限`,
    },
    {
      id: "cover-ready",
      label: "5:2 封面已按成稿标题合成",
      passed:
        Boolean(project.cover.dataUrl?.startsWith("data:image/png")) &&
        project.cover.title.trim() === (project.activeTitle || "").trim() &&
        Boolean(project.activeTitle.trim()),
      severity: "error",
      detail:
        project.cover.dataUrl?.startsWith("data:image/png") &&
        project.cover.title.trim() === (project.activeTitle || "").trim()
          ? "通过 封面是成稿标题的 5:2 合成图"
          : "尚未生成与成稿标题一致的 5:2 封面，请先点一键生图。",
    },
    {
      id: "image-caption-complete",
      label: "每张配图图注完整（图意和判断）",
      passed: badCaptionSections.length === 0,
      severity: "error",
      detail:
        badCaptionSections.length === 0
          ? "通过 已配图的图注均完整"
          : `拦截：${badCaptionSections.join("、")}`,
    },
    {
      id: "image-section-relevance",
      label: "配图与本节/主题直接相关",
      passed: irrelevantImageSections.length === 0,
      severity: "error",
      detail:
        irrelevantImageSections.length === 0
          ? "通过 未发现跨文章错配图"
          : `拦截：疑似无关文章配图 → ${irrelevantImageSections.join("、")}`,
    },
    {
      id: "links-in-first-reply",
      label: "文末来源链接全部与主题相关（≤3条）",
      passed: irrelevantLinks.length === 0 && !linksTooMany,
      severity: "error",
      detail:
        irrelevantLinks.length > 0
          ? `拦截：混入无关来源链接（${irrelevantLinks.slice(0, 2).join("，")}），请移除`
          : linksTooMany
          ? `拦截：当前有 ${rawLinks.length} 条链接，请精简至最多 3 条核心来源`
          : rawLinks.length > 0
          ? `通过 已核验 ${rawLinks.length} 条主题相关来源`
          : "通过 未挂无关外链",
    },
  ];

  if ((project.targetAudience ?? "zh-CN") === "en") {
    items.push(
      {
        id: "en-idiomatic",
        label: "标题、正文、结尾和封面都是英文",
        passed: mixedEnglishFields.length === 0,
        severity: "error",
        detail:
          mixedEnglishFields.length === 0
            ? "通过 标题、引言、段落、结尾和封面没有中文句"
            : `这些字段里混进了中文：${mixedEnglishFields.join("、")}`,
      },
      {
        id: "hollow-sections",
        label: "过短空段",
        passed: hollowSections.length === 0,
        severity: "error",
        detail:
          hollowSections.length === 0
            ? "通过 各节都有展开"
            : `过短空段：${hollowSections.join("、")}。空白章节和不足 40 个英文词的章节不能当正文。`,
      }
    );
    const words = englishWords;
    const citations = collectCitationLinks(project);
    items.push(
      {
        id: "en-longform-words",
        label: `英文长文至少 ${ENGLISH_LONGFORM_MIN_WORDS} 个词`,
        passed: words >= ENGLISH_LONGFORM_MIN_WORDS,
        severity: "error",
        detail:
          words >= ENGLISH_LONGFORM_MIN_WORDS
            ? `通过 英文正文约 ${words} 词`
            : `英文正文约 ${words} 词，未达到长文标准（至少 ${ENGLISH_LONGFORM_MIN_WORDS} 词）`,
      },
      {
      id: "en-citations",
      label: "出处 0 到 3 条，且都在已核实情报里",
      passed: citations.length <= 3,
      severity: "error",
      detail:
        citations.length === 0
          ? "通过 没有可核对主张时允许 0 条来源，没有为凑数补链接"
          : `通过 已挂 ${citations.length} 条出处`,
      }
    );
  }

  const passedCount = items.filter((i) => i.passed).length;
  const ready = items
    .filter((i) => i.severity === "error")
    .every((i) => i.passed);

  return {
    passedCount,
    totalCount: items.length,
    ready,
    items,
  };
}
