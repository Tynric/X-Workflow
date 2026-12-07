import { beforeEach, describe, expect, it } from "vitest";
import { exportToMarkdown } from "@/lib/exporter";
import {
  countEnglishWords,
  formatFigureMarker,
  formatXArticleBodyOnly,
  formatXArticleHtml,
  runPublishChecks,
} from "@/lib/publishing";
import { buildDraftPrompt, parseDraftFromAIResponse } from "@/lib/research";
import { createSampleProject } from "@/lib/templates";
import { DEFAULT_AUTHOR } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";

describe("Bilingual prompt packs, private zhGloss, and bug fixes", () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkflowStore.getState().resetToSample();
  });

  it("switches between approved English and Chinese draft prompt packs by targetAudience", () => {
    const enProj = createSampleProject();
    enProj.targetAudience = "en";
    const enPrompt = buildDraftPrompt({ project: enProj, author: DEFAULT_AUTHOR });
    expect(enPrompt).toContain("zhGloss");
    expect(enPrompt).toContain("大于 3000 个英文单词");
    expect(enPrompt).toContain("着重介绍方法与实操");

    const zhProj = createSampleProject();
    zhProj.targetAudience = "zh-CN";
    const zhPrompt = buildDraftPrompt({ project: zhProj, author: DEFAULT_AUTHOR });
    expect(zhPrompt).toContain("大于 3000 字");
    expect(zhPrompt).toContain("着重介绍方法与实操");
    expect(zhPrompt).toContain("简体中文");
  });

  it("parses structured paragraph-array JSON with private zhGloss fields", () => {
    const raw = JSON.stringify({
      titleCandidates: ["Gemini Changed My Toolchain"],
      activeTitle: "Gemini Changed My Toolchain",
      titleZhGloss: "主张：Gemini 正在重写开发者的默认工具链",
      intro: {
        paragraphs: [
          {
            id: "p-intro-1",
            en: "Most developers still treat model upgrades like faster autocomplete.",
            zhGloss: "开头直指多数开发者还停留在旧心智",
          },
        ],
      },
      sections: [
        {
          id: "sec-1",
          heading: "The bottleneck moved from typing to review",
          headingZhGloss: "瓶颈已经从写代码转移到代码审查",
          paragraphs: [
            {
              id: "p-s1-1",
              en: "In my own repos, generation takes seconds while verification takes twenty minutes.",
              zhGloss: "用自己仓库的耗时对比说明瓶颈转移",
            },
          ],
        },
        {
          id: "sec-2",
          heading: "The method is a timed review",
          paragraphs: [
            {
              id: "p-s2-1",
              en: "Time the review before you buy another seat.",
              zhGloss: "先计时再决定是否加席位",
            },
          ],
        },
        {
          id: "sec-3",
          heading: "The failure mode is a silent merge",
          paragraphs: [
            {
              id: "p-s3-1",
              en: "A green demo can still hide a broken test.",
              zhGloss: "演示通过不代表测试还在",
            },
          ],
        },
      ],
      cta: {
        paragraphs: [
          {
            id: "p-cta-1",
            en: "Time your next PR review before buying another seat.",
            zhGloss: "给出今天就能做的一步实操建议",
          },
        ],
      },
      sources: [{ url: "https://deepmind.google/blog/gemini/", title: "DeepMind", supports: "claim" }],
      firstReplyLinks: ["https://deepmind.google/blog/gemini/"],
    });

    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.titleZhGloss).toContain("默认工具链");
    expect(parsed.draft.introZhGloss).toContain("旧心智");
    expect(parsed.draft.sections[0].headingZhGloss).toContain("代码审查");
    expect(parsed.draft.sections[0].zhGloss).toContain("瓶颈转移");
    expect(parsed.draft.ctaZhGloss).toContain("实操建议");
  });

  it("clears stale zhGloss when picking a new topic so old drafts never bleed over", () => {
    const store = useWorkflowStore.getState();
    useWorkflowStore.setState((s) => ({
      project: {
        ...s.project,
        titleZhGloss: "旧稿 DeepSeek 概要",
        introZhGloss: "旧稿开头概要",
        ctaZhGloss: "旧稿结尾概要",
      },
    }));

    store.pickHotTopic({
      id: "new-1",
      title: "New Gemini Topic",
      zhSummary: "新话题",
      summary: "New",
      recommendScore: 95,
      tag: "AI",
      source: "Google",
      channel: "english",
      heat: "推荐 95",
    });

    const next = useWorkflowStore.getState().project;
    expect(next.titleZhGloss).toBeUndefined();
    expect(next.introZhGloss).toBeUndefined();
    expect(next.ctaZhGloss).toBeUndefined();
  });

  it("uses English word count for en drafts, rejects empty sections, and outputs English Author line in Markdown", () => {
    const project = createSampleProject();
    project.targetAudience = "en";
    project.activeTitle = "Why Agent Toolchains Break In Production";
    project.intro = "Every team demo looks clean until real data arrives.";
    project.sections = [
      { id: "s1", heading: "Empty Section", content: "" },
    ];
    project.cta = "Measure your verification latency today.";

    const emptyReport = runPublishChecks(project);
    expect(
      emptyReport.items.find((i) => i.id === "body-completeness")?.passed
    ).toBe(false);

    project.sections[0].content =
      "When you wire three autonomous agents into a single repository without strict test gates, silent regressions compound within hours and destroy review velocity across the entire engineering team.";
    expect(countEnglishWords(project)).toBeGreaterThanOrEqual(30);

    const okReport = runPublishChecks(project);
    const bodyItem = okReport.items.find((i) => i.id === "body-completeness");
    expect(countEnglishWords(project)).toBeLessThan(3000);
    expect(bodyItem?.passed).toBe(false);
    expect(bodyItem?.detail).toContain("3000");
    expect(okReport.ready).toBe(false);

    const md = exportToMarkdown(project, "@Tynric_carter");
    expect(md).toContain("> Author: @Tynric_carter");
    expect(md).not.toContain("> 作者：");
  });

  it("applyLocalizedVersion translates text + cover title/subtitle/badge/pills while preserving section images and switching figure markers", () => {
    const store = useWorkflowStore.getState();
    const fakeImg = "data:image/png;base64,AAAA";
    useWorkflowStore.setState((s) => ({
      project: {
        ...s.project,
        targetAudience: "zh-CN",
        titleZhGloss: "旧中文概要",
        sections: [
          {
            id: "sec-img-1",
            heading: "第一部分",
            content: "中文内容",
            imageDataUrl: fakeImg,
            imageCaption: "旧中文图注",
            imageSourceUrl: "https://example.com/chart.png",
          },
        ],
        sources: [
          {
            url: "https://example.com/agents-production-report",
            title: "Production Agents Verification Benchmark",
            supports: "production latency comparison",
          },
        ],
        firstReplyLinks: ["https://example.com/agents-production-report"],
      },
    }));

    store.applyLocalizedVersion("en", {
      titleCandidates: ["Why Agents Break In Production"],
      activeTitle: "Why Agents Break In Production",
      intro: "Demo day looks clean until production traffic hits.",
      sections: [
        {
          heading: "Verification is the new bottleneck",
          content: "Reviewing generated diffs takes longer than writing them.",
          imageCaption: "Production latency comparison",
        },
      ],
      cta: "Audit your review loop this week.",
      coverTitle: "Why Agents Break",
      coverSubtitle: "Real numbers from 30 days in production",
      coverBadge: "FIELD REPORT",
      coverPills: "Latency Cost Eval Reliability Scale",
    });

    const updated = useWorkflowStore.getState().project;
    expect(updated.targetAudience).toBe("en");
    expect(updated.titleZhGloss).toBeUndefined();
    expect(updated.cover.title).toBe("Why Agents Break In Production");
    expect(updated.activeTitle).toBe("Why Agents Break In Production");
    expect(updated.cover.subtitle).toBe("Real numbers from 30 days in production");
    expect(updated.cover.badge).toBe("FIELD REPORT");
    expect(updated.cover.pills).toBe("Latency Cost Eval Reliability Scale");
    // Must preserve attached section image and source URL
    expect(updated.sections[0].imageDataUrl).toBe(fakeImg);
    expect(updated.sections[0].imageSourceUrl).toBe("https://example.com/chart.png");
    expect(updated.sections[0].imageCaption).toBe("Production latency comparison");

    // English figure markers and References header
    expect(formatFigureMarker(1, true)).toBe("(Figure 1)");
    expect(formatFigureMarker(1, false)).toBe("（图一）");

    const plainBody = formatXArticleBodyOnly(updated);
    expect(plainBody).toContain("(Figure 1)");
    expect(plainBody).toContain("References");
    expect(plainBody).not.toContain("参考出处");

    const htmlBody = formatXArticleHtml(updated);
    expect(htmlBody).toContain("(Figure 1)");
    expect(htmlBody).toContain("<h2>References</h2>");
  });
});
