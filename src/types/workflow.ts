export type ContentMode =
  | "rewrite"
  | "tool-review"
  | "industry-news"
  | "agent-review";

export type WorkflowStep = 1 | 2 | 3 | 4;

export type WorkflowTrack = "news" | "tutorial";

export interface ScreenshotBox {
  id: string;
  tool: "redact" | "redbox";
  /** Pixel coordinates relative to natural image dimensions */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TutorialStepItem {
  id: string;
  rawDataUrl: string;
  annotatedDataUrl?: string;
  note: string;
  boxes: ScreenshotBox[];
  isMergedStrip?: boolean;
}

export interface BodyImageItem {
  id: string;
  filename: string;
  dataUrl: string;
}

export type TopicStage = "search" | "angle" | "format" | "research";

export type TrendChannel =
  | "all"
  | "english"
  | "chinese"
  | "youtube"
  | "reddit"
  | "x-grok"
  | "leaderboards";

export type AIProviderId = "google" | "chatgpt" | "muse" | "grok";

export type AICollabMode = "api" | "web";

export type ProviderProtocol = "gemini" | "openai-compatible";

export interface ProviderConfig {
  id: AIProviderId;
  name: string;
  shortName: string;
  description: string;
  protocol: ProviderProtocol;
  apiKey: string;
  baseUrl: string;
  model: string;
  suggestedModels: string[];
  webUrl: string;
  enabled: boolean;
}

export interface AuthorProfile {
  handle: string;
  displayName: string;
  persona: string;
  styleReference: string;
  voiceRules: string;
  defaultLanguage: "zh-CN" | "en";
}

export interface HotTopic {
  id: string;
  title: string;
  zhSummary: string;
  summary: string;
  recommendScore: number;
  tag: string;
  source: string;
  channel: Exclude<TrendChannel, "all">;
  url?: string;
  heat?: string;
  /** Curated offline card. Do not show a fake recommendation score. */
  offline?: boolean;
}

export type AngleType = "praise" | "oppose" | "review" | "life";

export interface AngleOption {
  id: string;
  type: AngleType;
  typeLabel: string;
  title: string;
  description: string;
}

export interface FormatSuggestion {
  id: string;
  mode: ContentMode;
  title: string;
  description: string;
}

export type IntelKind =
  | "article"
  | "x-pro"
  | "x-con"
  | "reddit"
  | "video"
  | "data"
  | "manual";

export interface IntelItem {
  id: string;
  source:
    | "新闻资讯"
    | "Hacker News"
    | "GitHub"
    | "Reddit"
    | "YouTube"
    | "X 正方"
    | "X 反方"
    | "数据资料"
    | "网页剪藏"
    | "AI 整理";
  kind?: IntelKind;
  title: string;
  snippet: string;
  url?: string;
  meta?: string;
  selected: boolean;
}

export interface TopicCandidate {
  id: string;
  title: string;
  angle: string;
  keyPoints: string[];
}

export interface ArticleParagraph {
  id: string;
  text: string;
  zhGloss?: string;
  imageCaption?: string;
}

export interface ArticleSection {
  id: string;
  heading: string;
  headingZhGloss?: string;
  content: string;
  contentZhGloss?: string;
  imageCaption?: string;
  /** Author-only Simplified Chinese gloss. Never export or publish. */
  zhGloss?: string;
  paragraphs?: ArticleParagraph[];
  imageDataUrl?: string;
  imageSourceUrl?: string;
  imageSourceTitle?: string;
  imageIsManual?: boolean;
  redBoxCount?: number;
}

export type CoverTheme =
  | "pure-white"
  | "midnight-glow"
  | "minimal-light"
  | "obsidian"
  | "cyber-blue"
  | "sunset-grid";

export type CoverLayout =
  | "tier-verdict"
  | "outline-pills"
  | "dark-app-split"
  | "light-logo-split"
  | "dark-rings"
  | "editorial-grid"
  | "left-editorial"
  | "center-hero"
  | "split-card"
  | "minimal-quote";

export type CoverFont = "sans" | "serif" | "mono" | "impact";

export interface CoverConfig {
  title: string;
  subtitle: string;
  badge: string;
  pills?: string;
  theme: CoverTheme;
  layout: CoverLayout;
  font: CoverFont;
  aiBgDataUrl?: string;
  brandName?: string;
  brandLogoDataUrl?: string;
  brandLogoX?: number;
  brandLogoY?: number;
  brandLogoSize?: number;
  titleX?: number;
  titleY?: number;
  titleSize?: number;
  subtitleX?: number;
  subtitleY?: number;
  subtitleSize?: number;
  badgeX?: number;
  badgeY?: number;
  badgeSize?: number;
  hideTitle?: boolean;
  hideSubtitle?: boolean;
  hideBadge?: boolean;
  hideHandle?: boolean;
  hideText?: boolean;
  dataUrl?: string;
}

export interface ArticleProject {
  id: string;
  track?: WorkflowTrack;
  mode: ContentMode;
  targetAudience: "zh-CN" | "zh-TW" | "en";
  topicStage: TopicStage;
  tutorialNotes?: string;
  tutorialSourceLinks?: string;
  tutorialSteps?: TutorialStepItem[];
  searchQuery: string;
  hotTopics: HotTopic[];
  selectedHotTopic: HotTopic | null;
  angleOptions: AngleOption[];
  formatSuggestions: FormatSuggestion[];
  selectedAngle: string;
  intelItems: IntelItem[];
  topicKeyword: string;
  referenceInput: string;
  angleInput: string;
  topicCandidates: TopicCandidate[];
  selectedTopicId: string | null;
  titleCandidates: string[];
  activeTitle: string;
  titleZhGloss?: string;
  intro: string;
  introZhGloss?: string;
  sections: ArticleSection[];
  cta: string;
  ctaZhGloss?: string;
  /** placeholder = local scaffold, not a finished article. draft = parsed or API-written. */
  articleStatus?: "placeholder" | "draft";
  firstReplyLinks: string[];
  bodyImages?: BodyImageItem[];
  cover: CoverConfig;
  updatedAt: string;
}
