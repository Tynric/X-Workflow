import {
  buildDefaultFormatSuggestions,
  getDefaultHotTopics,
} from "@/lib/research";
import type { ArticleProject, ContentMode } from "@/types/workflow";

export interface ContentModeMeta {
  id: ContentMode;
  name: string;
  badge: string;
  description: string;
  inputHint: string;
  defaultSections: Array<{ heading: string; placeholder: string }>;
}

export const CONTENT_MODES: ContentModeMeta[] = [
  {
    id: "rewrite",
    name: "爆款翻写 / 换角度二创",
    badge: "二创重构",
    description: "提炼他人高质量原文的核心论点，以全新视角与结构重写 X 长文。",
    inputHint: "粘贴参考原文链接或核心内容，并写下你想切入的新视角...",
    defaultSections: [
      { heading: "一、为什么这件事被大多数人看反了", placeholder: "点破原文之外的新视角..." },
      { heading: "二、拆解背后的底层逻辑", placeholder: "结合自己的方法论拆解核心论点..." },
      { heading: "三、给创作者的 3 条可落地建议", placeholder: "提炼可执行的实操清单..." },
    ],
  },
  {
    id: "tool-review",
    name: "工具测评（红框实操）",
    badge: "核心特色",
    description: "图文并茂的实操测评，支持在操作截图上画统一风格红框 + 步骤序号。",
    inputHint: "填写工具名称、核心体验要点与实测场景...",
    defaultSections: [
      { heading: "一、它到底解决了什么痛点？", placeholder: "交代工具定位和适用场景..." },
      { heading: "二、3 步上手实操演示（附红框标注）", placeholder: "分步骤描述关键点击动作与截图说明..." },
      { heading: "三、真实体验优缺点与避坑指南", placeholder: "客观总结亮点、短板与付费建议..." },
    ],
  },
  {
    id: "industry-news",
    name: "行业新闻长贴",
    badge: "热点解读",
    description: "按「背景脉络 → 核心变化 → 影响分析 → 个人观点」快速产出高传播长贴。",
    inputHint: "粘贴热点事件、多条资讯素材或参考链接...",
    defaultSections: [
      { heading: "一、事件背景与核心变化", placeholder: "一句话讲清发生了什么..." },
      { heading: "二、对行业与普通人的直接影响", placeholder: "拆解 2-3 个关键影响面..." },
      { heading: "三、我的判断与后续观察点", placeholder: "输出鲜明个人观点..." },
    ],
  },
  {
    id: "agent-review",
    name: "Agent / Skill 测评",
    badge: "深度评测",
    description: "标准化评测目标 Agent 或 Skill：核心定位、实测表现、优缺点对比与上手建议。",
    inputHint: "填写 Agent / Skill 名称、能力说明与实测案例...",
    defaultSections: [
      { heading: "一、核心定位与能力边界", placeholder: "说明它适合解决哪类任务..." },
      { heading: "二、真实任务实测表现", placeholder: "记录输入、执行过程与输出质量..." },
      { heading: "三、优缺点对比与适用人群", placeholder: "给出横向对比与推荐使用姿势..." },
    ],
  },
];

export function getContentModeMeta(mode: ContentMode): ContentModeMeta {
  return CONTENT_MODES.find((m) => m.id === mode) ?? CONTENT_MODES[0];
}

const ENGLISH_CLAIM_HEADINGS: Record<ContentMode, string[]> = {
  rewrite: [
    "The popular reading misses the mechanism",
    "What actually changes for the person doing the work",
    "The part you can check tomorrow",
  ],
  "tool-review": [
    "The job this tool actually takes",
    "What breaks when you try it on a real task",
    "Who should skip it",
  ],
  "industry-news": [
    "The claim, and why it is not obvious",
    "The evidence that holds the claim up",
    "The strongest objection, answered",
  ],
  "agent-review": [
    "What the agent is actually for",
    "What it did on a task I can name",
    "Where it still needs a person",
  ],
};

export function defaultSectionsForAudience(
  mode: ContentMode,
  audience: "zh-CN" | "zh-TW" | "en" | undefined
): Array<{ heading: string; placeholder: string }> {
  if (audience !== "en") return getContentModeMeta(mode).defaultSections;
  return ENGLISH_CLAIM_HEADINGS[mode].map((heading) => ({
    heading,
    placeholder: "One claim, a scene, and a source you can open.",
  }));
}

export function createSampleProject(): ArticleProject {
  return {
    id: "sample-tool-review",
    mode: "tool-review",
    targetAudience: "zh-CN",
    topicStage: "search",
    searchQuery: "",
    hotTopics: getDefaultHotTopics(),
    selectedHotTopic: null,
    angleOptions: [],
    formatSuggestions: buildDefaultFormatSuggestions("X-Workflow 本地长文生产工作流"),
    selectedAngle: "",
    intelItems: [],
    topicKeyword: "X-Workflow 本地长文生产工作流",
    referenceInput:
      "面向 X 长文与测评博主的一站式工作流：搜热点 → 细分方向 → 定内容形态 → 大范围收集消息 → 写稿 → 5:2 封面与红框标注 → 导出 Word。",
    angleInput: "从「单人日更长文如何把排版和标注时间压缩到 10 分钟」切入。",
    topicCandidates: [
      {
        id: "topic-1",
        title:
          "别再手动拼截图了：我用这套本地工作流，10 分钟搞定一篇带红框标注的 X 测评长文",
        angle: "效率痛点切入，突出 5:2 封面 + 红框标注 + Word 导出闭环",
        keyPoints: [
          "传统写 X 长文最耗时的不是写字，而是找图、裁 5:2 封面和给截图画红框",
          "支持 API 自动生成与 Grok/Muse/Gemini 网页版零成本双模式",
          "最终直接输出排版完整的 .docx 文档，随时备份与发布",
        ],
      },
    ],
    selectedTopicId: "topic-1",
    titleCandidates: [
      "别再手动拼截图了：我用这套本地工作流，10 分钟搞定一篇带红框标注的 X 测评长文",
      "X 长文博主提效指南：从选题到 5:2 封面与 .docx 导出，一套本地工具全打通",
      "零 API 成本也能跑的 X 测评流水线：支持 Google / ChatGPT / Muse / Grok 自由切换",
    ],
    activeTitle:
      "别再手动拼截图了：我用这套本地工作流，10 分钟搞定一篇带红框标注的 X 测评长文",
    intro:
      "写 X 长文和工具测评时，真正拖慢进度的往往不是灵感，而是重复性的杂活：反复找热点、搜集资料、把封面裁成精确的 5:2、给操作截图统一画红框标序号。",
    sections: [
      {
        id: "sec-1",
        heading: "一、先搜热点，再逐层细分方向与内容形态",
        content:
          "一进入工作流先搜索全网热点，挑中主题后依次确定切入方向和内容形态，最后锁定主题进行大范围多源情报搜集。",
        imageCaption: "图 1：逐层细分选题与情报搜集面板",
      },
      {
        id: "sec-2",
        heading: "二、双模式 AI 协同：有 API 用自动，没 API 用网页版",
        content:
          "右上角设置直接支持 Google Gemini、ChatGPT、Muse、Grok 四大主流模型自由切换，Key 仅保存在本地浏览器。",
        imageCaption: "图 2：右上角 AI 与 API 设置弹窗",
      },
      {
        id: "sec-3",
        heading: "三、一键导出标准 .docx 与 X 纯文本",
        content:
          "全部确认后，点击导出即可生成包含主标题、5:2 封面、完整小标题正文与配图说明的 .docx Word 文档。",
      },
    ],
    cta: "工具只是壳子 真正拉开差距的是谁先把信源核查和写作流程跑顺",
    firstReplyLinks: [],
    cover: {
      title: "10 分钟搞定 X 测评长文",
      subtitle: "搜热点 定方向 大范围收集消息 导出 Word",
      badge: "X-WORKFLOW",
      theme: "minimal-light",
      layout: "left-editorial",
      font: "sans",
    },
    updatedAt: new Date().toISOString(),
  };
}
