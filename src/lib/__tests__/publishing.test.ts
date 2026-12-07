import { describe, expect, it } from "vitest";
import {
  buildChineseExportDirName,
  formatFigureFileStem,
  formatFigureMarker,
  formatXArticleBodyOnly,
  formatXArticleHtml,
  formatXPostBody,
  buildXExtensionPayload,
  collectCitationLinks,
  countArticleWords,
  isCaptionComplete,
  isPlaceholderDraft,
  runPublishChecks,
  selectKeySourceLinks,
  X_ARTICLE_LIMITS,
} from "@/lib/publishing";
import { buildAutoFilledDraft } from "@/lib/research";
import { createSampleProject } from "@/lib/templates";
import type { ArticleProject } from "@/types/workflow";

function asLongDraft(project: ArticleProject): ArticleProject {
  const sentence = "这件事改变的是具体做法，不是又一个新名词。";
  project.articleStatus = "draft";
  project.intro = sentence.repeat(12);
  project.sections = project.sections.map((section) => ({
    ...section,
    content: sentence.repeat(60),
  }));
  project.cta = "格局已经改写。";
  project.cover = {
    ...project.cover,
    title: project.activeTitle,
    dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  };
  return project;
}

describe("social_publishing pre-flight checks", () => {
  it("passes all error-level checks and formats Rich-Text H2 HTML without duplicating main title", () => {
    const project = asLongDraft(createSampleProject());
    const report = runPublishChecks(project);
    expect(report.ready).toBe(true);
    expect(report.totalCount).toBe(12);
    expect(formatXPostBody(project)).toContain(project.activeTitle);

    const html = formatXArticleHtml(project);
    expect(html).toContain(`<h2>${project.sections[0].heading}</h2>`);
    expect(html).toContain("<p>");
    expect(html).not.toContain(project.activeTitle);
    expect(formatXArticleBodyOnly(project)).not.toContain(project.activeTitle);
  });

  it("flags middle dots, AI slop, bad endings, and more than 3 reference links", () => {
    const project = createSampleProject();
    project.activeTitle = "先说人话：OpenAI · 新模型发布";
    project.cta = "你怎么看？评论区聊聊";
    project.firstReplyLinks = [
      "https://openai.com/1",
      "https://openai.com/2",
      "https://openai.com/3",
      "https://openai.com/4",
    ];

    const report = runPublishChecks(project);
    expect(report.ready).toBe(false);
    expect(
      report.items.find((i) => i.id === "no-middle-dot")?.passed
    ).toBe(false);
    expect(report.items.find((i) => i.id === "no-ai-slop")?.passed).toBe(false);
    expect(
      report.items.find((i) => i.id === "conclusion-ending")?.passed
    ).toBe(false);
    expect(
      report.items.find((i) => i.id === "links-in-first-reply")?.passed
    ).toBe(false);
  });

  it("selects at most 3 relevant source links, filters Google News redirects, and appends them to body", () => {
    const picked = selectKeySourceLinks(
      [
        "https://news.google.com/rss/articles/CBMi_noisy_redirect",
        "https://www.theverge.com/character-ai-unrelated",
        "https://deepmind.google/blog/interpreting-mass-spectra/",
        "https://arxiv.org/abs/2611.33161",
        "https://github.com/google-deepmind/mass-spectra",
      ],
      "interpreting mass spectra deepmind",
      "https://deepmind.google/blog/interpreting-mass-spectra/",
      3
    );
    expect(picked.length).toBeLessThanOrEqual(3);
    expect(picked[0]).toBe("https://deepmind.google/blog/interpreting-mass-spectra/");
    expect(picked.some((u) => u.includes("news.google.com"))).toBe(false);

    const project = createSampleProject();
    project.firstReplyLinks = picked;
    expect(formatXArticleBodyOnly(project)).toContain("参考出处");
    expect(formatXArticleHtml(project)).toContain("<h2>参考出处</h2>");

    const dirName = buildChineseExportDirName(
      "谷歌质谱AI：如何改写药物研发？",
      new Date(2026, 10, 28, 12, 45)
    );
    expect(dirName).toBe("2026-11-28_1245_谷歌质谱AI：如何改写药物研发？");
  });

  it("inserts （图一）（图二） markers right below sections that have images and matches local filenames", () => {
    const project = createSampleProject();
    const dummyPng = "data:image/png;base64,iVBORw0KGgo=";
    project.sections[0].imageDataUrl = dummyPng;
    project.sections[2].imageDataUrl = dummyPng;

    expect(formatFigureMarker(1)).toBe("（图一）");
    expect(formatFigureMarker(2)).toBe("（图二）");
    expect(formatFigureFileStem(1)).toBe("01-图一");
    expect(formatFigureFileStem(2)).toBe("02-图二");

    const plain = formatXArticleBodyOnly(project);
    const html = formatXArticleHtml(project);
    const post = formatXPostBody(project);

    expect(plain).toContain(`${project.sections[0].content.trim()}\n\n（图一）`);
    expect(plain).toContain(`${project.sections[2].content.trim()}\n\n（图二）`);
    expect(plain).not.toContain("（图三）");

    expect(html).toContain("<p>（图一）</p>");
    expect(html).toContain("<p>（图二）</p>");
    expect(post).toContain("（图一）");
    expect(post).toContain("（图二）");
  });

  it("blocks publishing with error-level red flags for truncated captions, irrelevant images, and off-topic source links", () => {
    expect(
      isCaptionComplete("原文配图（42 state AGs are trying to stop Character.AI f").ok
    ).toBe(false);
    expect(isCaptionComplete("原文配图（完整图注）").ok).toBe(true);

    const project = createSampleProject();
    project.topicKeyword = "Google DeepMind mass spectra molecule";
    project.activeTitle = "谷歌质谱模型直接从光谱反推分子结构";
    project.selectedHotTopic = {
      id: "mass-spec",
      title: "Interpreting mass spectra with Google DeepMind",
      zhSummary: "谷歌用模型解析质谱",
      summary: "DeepMind mass spectra",
      recommendScore: 95,
      tag: "AI",
      source: "DeepMind",
      channel: "english",
      url: "https://deepmind.google/blog/interpreting-mass-spectra/",
      heat: "推荐 95",
    };
    project.sections[0].imageDataUrl = "data:image/png;base64,AAA";
    project.sections[0].imageCaption =
      "原文配图（42 state AGs are trying to stop Character.AI f";
    project.sections[0].imageSourceUrl =
      "https://openai.com/index/searching-for-distant-planets-with-astra";
    project.sections[0].imageSourceTitle =
      "Searching for distant planets with Astra";
    project.firstReplyLinks = [
      "https://deepmind.google/blog/interpreting-mass-spectra/",
      "https://openai.com/index/searching-for-distant-planets-with-astra",
    ];

    const report = runPublishChecks(project);
    expect(report.ready).toBe(false);
    expect(
      report.items.find((i) => i.id === "image-caption-complete")?.passed
    ).toBe(false);
    expect(
      report.items.find((i) => i.id === "image-section-relevance")?.passed
    ).toBe(false);
    expect(
      report.items.find((i) => i.id === "links-in-first-reply")?.passed
    ).toBe(false);
  });

  it("strips Markdown image syntax from X HTML and uses a figure marker", () => {
    const project = createSampleProject();
    project.sections[0].content = "事实写在这里。\n\n![证据图](images/01.png)";
    project.sections[0].imageDataUrl = undefined;
    const html = formatXArticleHtml(project);
    expect(html).not.toContain("![");
    expect(html).not.toContain("](images/");
    expect(html).not.toContain("（图一）");
    expect(formatXArticleBodyOnly(project)).not.toContain("![");
    expect(formatXArticleBodyOnly(project)).not.toContain("（图一）");

    project.sections[0].imageDataUrl = "data:image/png;base64,iVBORw0KGgo=";
    project.sections[1].content = "下一段没有图。\n\n![占位](images/02.png)";
    project.sections[1].imageDataUrl = undefined;
    project.sections[2].imageDataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const numbered = formatXArticleBodyOnly(project);
    expect(numbered).toContain("（图一）");
    expect(numbered).toContain("（图二）");
    expect(numbered).not.toContain("（图三）");
    expect(numbered).not.toContain("![");
    const payload = buildXExtensionPayload(project, "<p>正文</p>", numbered);
    expect(payload.bodyImages.map((image) => image.marker)).toEqual(["（图一）", "（图二）"]);
  });

  it("rejects short drafts and template placeholders", () => {
    const short = createSampleProject();
    short.articleStatus = "draft";
    const shortReport = runPublishChecks(short);
    expect(shortReport.ready).toBe(false);
    expect(shortReport.items.find((item) => item.id === "body-completeness")?.passed).toBe(
      false
    );

    const templated = createSampleProject();
    const scaffold = buildAutoFilledDraft(templated);
    templated.intro = scaffold.intro;
    templated.activeTitle = scaffold.activeTitle;
    templated.sections = scaffold.sections.map((section, index) => ({
      ...templated.sections[0],
      id: `sec-${index}`,
      heading: section.heading,
      content: section.content.repeat(40),
    }));
    templated.cta = scaffold.cta;
    templated.articleStatus = "placeholder";
    expect(isPlaceholderDraft(templated)).toBe(true);
    const templateReport = runPublishChecks(templated);
    expect(templateReport.ready).toBe(false);
    expect(templateReport.items.find((item) => item.id === "not-placeholder")?.passed).toBe(
      false
    );

    const oversized = asLongDraft(createSampleProject());
    oversized.activeTitle = "标".repeat(X_ARTICLE_LIMITS.titleMax + 1);
    expect(runPublishChecks(oversized).items.find((item) => item.id === "x-title-limit")?.passed).toBe(
      false
    );
  });

  it("includes body images in the extension payload and does not claim autoFilled", () => {
    const project = createSampleProject();
    project.sections[0].imageDataUrl = "data:image/png;base64,AAA";
    const payload = buildXExtensionPayload(project, "<p>正文</p>", "正文");
    expect(payload.autoFilled).toBe(false);
    expect(payload.bodyImages).toHaveLength(1);
    expect(payload.bodyImages[0].marker).toBe("（图一）");
    expect(payload.bodyImages[0].dataUrl).toContain("data:image/png");
  });

  it("requires English long-form length and at least two real citations", () => {
    const project = asLongDraft(createSampleProject());
    project.targetAudience = "en";
    project.topicKeyword = "nvidia pause shipments";
    project.selectedHotTopic = null;
    project.activeTitle = "Nvidia's pause is a supply story";
    project.intro = "The halt showed up in customer emails. ".repeat(40);
    project.sections = project.sections.map((section) => ({
      ...section,
      heading: "What stopped",
      content: "Reuters reported a pause in some shipments. ".repeat(160),
    }));
    project.cta = "Delivered compute is the scarce thing.";
    project.cover = {
      ...project.cover,
      title: "Nvidia's pause is a supply story",
      subtitle: "Compute got harder to buy",
      dataUrl: "data:image/png;base64,iVBORw0KGgo=",
    };
    expect(countArticleWords(project)).toBeGreaterThan(3000);
    expect(formatFigureFileStem(1, "en")).toBe("01-figure-1");
    expect(runPublishChecks(project).items.find((item) => item.id === "en-citations")?.passed).toBe(
      true
    );

    project.intelItems = [
      {
        id: "a",
        source: "新闻资讯",
        title: "Reuters",
        snippet: "Shipments paused.",
        url: "https://www.reuters.com/technology/nvidia-pause",
        selected: true,
      },
      {
        id: "b",
        source: "Hacker News",
        title: "HN thread",
        snippet: "Buyers are waiting.",
        url: "https://www.theverge.com/nvidia-shipments",
        selected: true,
      },
    ];
    project.firstReplyLinks = collectCitationLinks(project);
    const report = runPublishChecks(project);
    expect(report.items.find((item) => item.id === "en-longform-words")?.passed).toBe(true);
    expect(report.items.find((item) => item.id === "en-citations")?.passed).toBe(true);
    expect(report.ready).toBe(true);
  });
});
