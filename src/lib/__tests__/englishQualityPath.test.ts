import { describe, expect, it } from "vitest";
import { buildDraftPrompt, selectOnTopicIntel } from "@/lib/research";
import {
  collectCitationLinks,
  countArticleChars,
  isCaptionComplete,
  runPublishChecks,
} from "@/lib/publishing";
import { checkVoiceViolations, sanitizeVoiceText } from "@/lib/styleRules";
import { createSampleProject } from "@/lib/templates";
import { DEFAULT_AUTHOR } from "@/store/useSettingsStore";

const TOPIC = "How Gemini's latest models are changing the developer toolchain";

function englishArticle() {
  const project = createSampleProject();
  project.targetAudience = "en";
  project.topicKeyword = TOPIC;
  project.articleStatus = "draft";
  project.activeTitle = "Gemini is moving the toolchain, not just the chat box";
  project.intro =
    "I stopped treating Gemini as a tab I paste errors into. The newer models sit inside the editor, the terminal, and the review loop, and that is a different product.";
  const paragraph =
    "Google's Gemini API notes describe longer context and tool use aimed at coding agents. In a real repo that shows up as fewer round trips: the model can hold the diff, the test output, and the file you have not opened yet. I still check the patch. The change is that the check starts from a complete attempt instead of a hint. ";
  project.sections = [
    {
      id: "s1",
      heading: "Where the model now sits",
      content: paragraph.repeat(12),
    },
    {
      id: "s2",
      heading: "What still fails in review",
      content: paragraph.repeat(12),
    },
  ];
  project.cta =
    "The toolchain gets faster only if the model is accountable to the repo, not to the demo.";
  project.cover = {
    ...project.cover,
    title: "Gemini in the toolchain",
    subtitle: "Fewer hints, fuller patches",
    badge: "X-WORKFLOW",
  };
  project.intelItems = [
    {
      id: "g1",
      source: "新闻资讯",
      title: "Gemini API coding tools",
      snippet: "Gemini models now call tools while editing code.",
      url: "https://ai.google.dev/gemini-api/docs/coding",
      selected: true,
    },
    {
      id: "g2",
      source: "Hacker News",
      title: "Developers on Gemini in the editor",
      snippet: "Thread on using Gemini beside the compiler.",
      url: "https://news.ycombinator.com/item?id=gemini-toolchain",
      selected: true,
    },
    {
      id: "noise",
      source: "新闻资讯",
      title: "Protein design model",
      snippet: "Unrelated biology paper.",
      url: "https://example.com/protein",
      selected: true,
    },
  ];
  project.firstReplyLinks = [];
  return project;
}

describe("English-region quality path", () => {
  it("builds an English prompt for the fixed Gemini toolchain topic", () => {
    const project = englishArticle();
    const prompt = buildDraftPrompt({ project, author: DEFAULT_AUTHOR });
    expect(prompt).toContain(TOPIC);
    expect(prompt).toContain("大于 3000 个英文单词");
    expect(prompt).toContain("titleZhGloss");
    expect(prompt).not.toContain("1500 到 2500 字");
  });

  it("does not mark a 40-character draft or a Chinese-mixed English draft as ready", () => {
    const tiny = createSampleProject();
    tiny.articleStatus = "draft";
    tiny.targetAudience = "en";
    tiny.activeTitle = "Gemini";
    tiny.intro = "Short.";
    tiny.sections = [{ id: "s", heading: "One", content: "x".repeat(40) }];
    tiny.cta = "End.";
    tiny.cover = { ...tiny.cover, title: "Gemini", subtitle: "Tools" };
    expect(countArticleChars(tiny)).toBeLessThan(1500);
    expect(runPublishChecks(tiny).ready).toBe(false);

    const mixed = englishArticle();
    mixed.intro = "这个变化不是聊天框，而是工具链。 " + mixed.intro;
    mixed.firstReplyLinks = collectCitationLinks(mixed);
    const mixedReport = runPublishChecks(mixed);
    expect(mixedReport.items.find((item) => item.id === "en-idiomatic")?.passed).toBe(
      false
    );
    expect(mixedReport.ready).toBe(false);
  });

  it("keeps at most three on-topic sources and rejects placeholder captions", () => {
    const project = englishArticle();
    expect(collectCitationLinks(project)).toEqual([]);
    project.firstReplyLinks = project.intelItems.map((item) => item.url || "");
    const links = collectCitationLinks(project);
    expect(links.length).toBeLessThanOrEqual(3);
    expect(links.every((url) => url.includes("gemini") || url.includes("google"))).toBe(
      true
    );
    expect(links.some((url) => url.includes("example.com"))).toBe(false);
    const filtered = selectOnTopicIntel(project.intelItems, TOPIC);
    expect(filtered.map((item) => item.id)).toEqual(["g1", "g2"]);

    expect(isCaptionComplete("建议截取 Gemini 控制台").ok).toBe(false);
    expect(isCaptionComplete("placeholder caption").ok).toBe(false);
    expect(
      isCaptionComplete("Gemini API docs show the tool-calling panel in the coding guide").ok
    ).toBe(true);

    project.sections[0].imageDataUrl = "data:image/png;base64,AAA";
    project.sections[0].imageCaption = "建议配一张图";
    project.firstReplyLinks = links;
    expect(runPublishChecks(project).ready).toBe(false);
  });

  it("flags English clichés and hollow sections, and the cliché can be stripped", () => {
    const project = englishArticle();
    project.sections[1].content =
      "Let's dive in. It's not a tool, it's a mindset. Moreover, let that sink in.";
    project.firstReplyLinks = collectCitationLinks(project);
    const before = runPublishChecks(project);
    expect(before.items.find((item) => item.id === "hollow-sections")?.passed).toBe(false);
    project.sections.push({ id: "s3", heading: "Empty chapter", content: "" });
    const emptyNamed = runPublishChecks(project);
    expect(emptyNamed.items.find((item) => item.id === "hollow-sections")?.detail).toContain(
      "Empty chapter"
    );
    expect(checkVoiceViolations(project.sections[1].content).map((item) => item.rule)).toContain(
      "英文套话"
    );
    project.sections[1].content = sanitizeVoiceText(project.sections[1].content);
    expect(project.sections[1].content.toLowerCase()).not.toContain("dive in");
    expect(runPublishChecks(project).items.find((item) => item.id === "hollow-sections")?.passed).toBe(
      false
    );
  });
});
