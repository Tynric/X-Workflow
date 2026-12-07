import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectCitationLinks } from "@/lib/publishing";
import {
  QUICK_HOTSPOT_TAGS,
  buildAngleOptions,
  buildAutoFilledDraft,
  buildDefaultFormatSuggestions,
  alignDraftSources,
  buildDraftPrompt,
  stripAuthorGloss,
  buildIntelPrompt,
  buildQueryTopic,
  buildTopicRefinements,
  QUALITY_TEST_TOPIC,
  compileIntelToReference,
  getDefaultHotTopics,
  isResearchSnippetRelevant,
  mergeTrendResults,
  AI_GENERATE_TIMEOUT_MS,
  httpStatusForDraftParse,
  parseDraftFromAIResponse,
  parseIntelFromAIResponse,
  parseRssItems,
} from "@/lib/research";
import { REWRITE_PARAGRAPH_EN, REWRITE_PARAGRAPH_ZH } from "@/lib/promptPacks";
import { createSampleProject } from "@/lib/templates";
import { DEFAULT_AUTHOR } from "@/store/useSettingsStore";

describe("research, ranked Chinese summaries, and 4-type angle helpers", () => {
  it("provides broad macro topic tags and sorted hot topics with Chinese summaries", () => {
    expect(QUICK_HOTSPOT_TAGS).toContain("AI 模型");
    expect(QUICK_HOTSPOT_TAGS).toContain("时政");
    expect(QUICK_HOTSPOT_TAGS).toContain("股市财经");

    const topics = getDefaultHotTopics();
    expect(topics.length).toBeGreaterThanOrEqual(8);
    // Verify descending recommendScore
    for (let i = 1; i < topics.length; i++) {
      expect(topics[i - 1].recommendScore).toBeGreaterThanOrEqual(
        topics[i].recommendScore
      );
    }
    expect(topics.every((t) => Boolean(t.zhSummary))).toBe(true);
  });

  it("builds 4 distinct angle types (praise, oppose, review, life) and format suggestions", () => {
    const angles = buildAngleOptions("英伟达暂停东南亚芯片出货");
    expect(angles.map((a) => a.type)).toEqual([
      "praise",
      "oppose",
      "review",
      "life",
    ]);

    const formats = buildDefaultFormatSuggestions("英伟达暂停东南亚芯片出货");
    expect(formats).toHaveLength(4);
  });

  it("parses both RSS <item> and Atom <entry> feeds", () => {
    const rssXml = `
      <rss><channel>
        <item>
          <title><![CDATA[OpenAI ships desktop agent]]></title>
          <link>https://openai.com/news/1</link>
        </item>
      </channel></rss>
    `;
    expect(parseRssItems(rssXml, 5)).toHaveLength(1);

    const atomXml = `
      <feed>
        <entry>
          <title>The Verge AI exclusive</title>
          <link href="https://www.theverge.com/ai/1" />
        </entry>
      </feed>
    `;
    expect(parseRssItems(atomXml, 5)[0].link).toBe(
      "https://www.theverge.com/ai/1"
    );
  });

  it("injects long-form + voice rules into draft prompt and scrubs middle dots", () => {
    const project = createSampleProject();
    const prompt = buildDraftPrompt({ project, author: DEFAULT_AUTHOR });
    expect(prompt).toContain("大于 3000 字");
    expect(prompt).toContain("着重介绍方法与实操");
    expect(prompt).toContain("0 到 3");
    expect(prompt).toContain("【强制输出语言】");
    expect(prompt).not.toContain("你正在代笔一位");
    expect(prompt).not.toContain("900 到 1600");
    const traditional = createSampleProject();
    traditional.targetAudience = "zh-TW";
    expect(buildDraftPrompt({ project: traditional, author: DEFAULT_AUTHOR })).toContain(
      "強制輸出語言"
    );
    expect(prompt).toContain("禁用间隔号");

    const english = createSampleProject();
    english.targetAudience = "en";
    english.topicKeyword = "Nvidia pauses Southeast Asia chip shipments";
    english.intelItems = [
      {
        id: "src-1",
        source: "新闻资讯",
        title: "Reuters report",
        snippet: "Nvidia told customers some shipments would pause.",
        url: "https://www.reuters.com/technology/nvidia-pause",
        selected: true,
      },
    ];
    const englishPrompt = buildDraftPrompt({ project: english, author: DEFAULT_AUTHOR });
    expect(englishPrompt).toContain("大于 3000 个英文单词");
    expect(englishPrompt).toContain("着重介绍方法与实操");
    expect(englishPrompt).toContain("titleZhGloss");
    expect(englishPrompt).toContain("Write only what you have verified");
    expect(englishPrompt).toContain("0 到 3 条");
    expect(englishPrompt).toContain("p-intro-1");
    expect(englishPrompt).toContain("提问不是首选结尾");
    expect(englishPrompt).not.toContain("代笔一位");
    expect(englishPrompt).not.toContain("1500 到 2500 字");
    expect(englishPrompt).toContain("https://www.reuters.com/technology/nvidia-pause");
    expect(REWRITE_PARAGRAPH_ZH).toContain("不要再输出 zhGloss");
    expect(REWRITE_PARAGRAPH_ZH).not.toContain('"zhGloss"');
    expect(REWRITE_PARAGRAPH_EN).toContain("zhGloss");

    const raw = JSON.stringify({
      titleCandidates: ["OpenAI · 新动向"],
      activeTitle: "先说人话：OpenAI · 新动向",
      intro: "不得不说 这事比想象严重",
      sections: [
        { heading: "入口", content: "直接落到场景 · 实测结论" },
        { heading: "代价", content: "第三方壳还在，但入口不在它们手里。" },
        { heading: "证据", content: "公开页面只确认了桌面入口，没有确认收入。" },
      ],
      cta: "入口已经变了",
      firstReplyLinks: ["https://openai.com/news/"],
    });
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.activeTitle).toContain("先说人话");
    expect(parsed.draft.activeTitle).toContain("·");
    expect(parsed.draft.intro).toContain("不得不说");
    expect(parsed.draft.sections[0].content).toBe("直接落到场景 · 实测结论");
  });

  it("compiles selected intel and builds 5-dimension intel prompt", () => {
    const text = compileIntelToReference([
      {
        id: "1",
        source: "X 反方",
        title: "质疑观点",
        snippet: "成本太高",
        selected: true,
      },
      {
        id: "2",
        source: "GitHub",
        title: "忽略项",
        snippet: "不选",
        selected: false,
      },
    ]);
    expect(text).toContain("质疑观点");
    expect(text).not.toContain("忽略项");

    const p = buildIntelPrompt({
      topic: "芯片管制",
      angle: "",
      mode: "industry-news",
      providerName: "Grok",
    });
    expect(p).toContain("正方支持观点");
    expect(p).toContain("反方质疑");
  });

  it("stores Chinese paragraphs as text and drops a stray gloss", () => {
    const parsed = parseDraftFromAIResponse(
      JSON.stringify({
        titleCandidates: ["入口被系统拿走之后工具就没位置了"],
        activeTitle: "入口被系统拿走之后工具就没位置了",
        intro: { paragraphs: [{ id: "p-intro-1", text: "判断先说完。" }] },
        sections: [
          { heading: "主张一", paragraphs: [{ id: "p-s1-1", text: "第一段。", zhGloss: "不该出现" }] },
          { heading: "主张二", paragraphs: [{ id: "p-s2-1", text: "第二段。" }] },
          { heading: "主张三", paragraphs: [{ id: "p-s3-1", text: "第三段。" }] },
        ],
        cta: { paragraphs: [{ id: "p-cta-1", text: "今天先核对那一页。" }] },
        coverTitle: "短封面",
      })
    );
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.activeTitle).toBe("入口被系统拿走之后工具就没位置了");
    expect(parsed.draft.activeTitle).not.toBe("短封面");
    expect(parsed.draft.sections[1].paragraphs?.[0].zhGloss).toBeUndefined();
    expect(parsed.draft.sections[0].content).toBe("第一段。");
    const stripped = stripAuthorGloss(parsed.draft);
    expect(JSON.stringify(stripped)).not.toContain("不该出现");
    expect(stripped.sections[0].paragraphs?.[0].text).toBe("第一段。");
    expect(stripped.sections[0].paragraphs?.[0].zhGloss).toBeUndefined();
  });

  it("auto-fills Chinese title candidates, intro, and populated sections from English topic + intel", () => {
    const project = createSampleProject();
    project.selectedHotTopic = getDefaultHotTopics().find((t) =>
      t.title.includes("Nvidia")
    )!;
    project.intelItems = [
      {
        id: "i1",
        source: "X 反方",
        title: "东南亚云厂算力交付延迟",
        snippet: "多个数据中心项目受影响",
        url: "https://example.com/1",
        selected: true,
      },
    ];
    const draft = buildAutoFilledDraft(project);
    expect(/[\u4e00-\u9fa5]/.test(draft.activeTitle)).toBe(true);
    expect(draft.titleCandidates.length).toBe(4);
    expect(draft.intro.length).toBeGreaterThan(20);
    expect(draft.sections.every((s) => s.content.trim().length > 10)).toBe(true);
    expect(draft.firstReplyLinks).toContain("https://example.com/1");
  });

  it("offers a few English refinements and keeps the original title", () => {
    const options = buildTopicRefinements(QUALITY_TEST_TOPIC, "Gemini now sits in the editor.");
    expect(options[0]).toBe(QUALITY_TEST_TOPIC);
    expect(options.length).toBeGreaterThan(1);
    expect(options.every((item) => !/[\u4e00-\u9fa5]/.test(item))).toBe(true);
  });

  it("keeps a typed topic ahead of unrelated live headlines", () => {
    const query = "Grok 4.5 对创作者写作流程的影响";
    const live = Array.from({ length: 20 }, (_, idx) => ({
      id: `live-${idx}`,
      title: `GPT-6 protein design headline ${idx}`,
      zhSummary: "无关的蛋白质设计新闻",
      summary: "unrelated",
      recommendScore: 93 - idx,
      tag: query,
      source: "The Verge",
      channel: "english" as const,
    }));
    const merged = mergeTrendResults({
      query,
      live,
      fallback: getDefaultHotTopics(query),
      channel: "all",
    });
    expect(merged[0].title).toBe(query);
    expect(merged[0].source).toBe("你的选题");
    expect(merged.some((topic) => topic.title.includes("protein design"))).toBe(
      false
    );
    expect(buildQueryTopic(query).title).toBe(query);
  });

  it("clips English angle labels on a word boundary", () => {
    const angles = buildAngleOptions(
      "GPT-6 models demonstrate intrinsic protein-design capabilities"
    );
    expect(angles[0].title).toContain("「GPT-6 models demonstrate…」");
    expect(angles[0].title).not.toContain("intrinsic");
  });

  it("parses labeled web-AI articles into title, sections, ending, and cover", () => {
    const raw = `标题：Grok 4.5 把写长文的步骤压到一次对话里
备选标题：
- 创作者不该再自己排结构了
- 模型更强之后 稿子质量反而更难控
引言：模型变强之后，卡住创作者的不是没词，是没有判断。
## 写作流程被压成一次对话
以前要先搜素材再列大纲再填段落。
## 质量没有跟着变好
更长的段落不等于更有用。
## 出处要能打开
没有链接的数字不能进正文。
结尾：模型能把结构写满，写不满判断。
封面标题：写作流程被压扁
封面副标题：判断还是得自己下
参考链接：
https://example.com/grok`;
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.activeTitle).toBe("Grok 4.5 把写长文的步骤压到一次对话里");
    expect(parsed.draft.intro).toBe("模型变强之后，卡住创作者的不是没词，是没有判断。");
    expect(parsed.draft.sections.map((section) => section.heading)).toEqual([
      "写作流程被压成一次对话",
      "质量没有跟着变好",
      "出处要能打开",
    ]);
    expect(parsed.draft.sections[1].content).toBe("更长的段落不等于更有用。");
    expect(parsed.draft.cta).toBe("模型能把结构写满，写不满判断。");
    expect(parsed.draft.coverTitle).toBe("写作流程被压扁");
    expect(parsed.draft.coverSubtitle).toBe("判断还是得自己下");
    expect(parsed.draft.titleCandidates).toContain("创作者不该再自己排结构了");
    expect(parsed.draft.firstReplyLinks).toEqual(["https://example.com/grok"]);
  });

  it("still splits the intro when the label is glued to the previous line or uses a small colon", () => {
    const raw = `标题：主标题
备选标题：
- 创作者不该再自己排结构了引言﹕模型变强之后，卡住的是判断。
## 写作流程被压成一次对话
判断仍然得自己下。
## 结构不是判断
模型把提纲写满，判断还是作者的。
## 出处要能打开
没有链接的数字不能进正文。
结尾：模型能把结构写满，写不满判断。`;
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.intro).toBe("模型变强之后，卡住的是判断。");
    expect(parsed.draft.titleCandidates).toContain("创作者不该再自己排结构了");
    expect(parsed.draft.titleCandidates.some((title) => title.includes("引言"))).toBe(false);
    expect(parsed.draft.cta).toBe("模型能把结构写满，写不满判断。");
  });

  it("repairs trailing commas in fenced draft JSON", () => {
    const raw = "```json\n{\"activeTitle\":\"能解析\",\"intro\":\"开头\",\"sections\":[{\"heading\":\"事实\",\"content\":\"内容\",},{\"heading\":\"反方\",\"content\":\"反对意见也要写上。\"},{\"heading\":\"下一步\",\"content\":\"今天核对那一条链接。\"}],\"cta\":\"收束\",}\n```";
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.activeTitle).toBe("能解析");
    expect(parsed.draft.sections[0].heading).toBe("事实");
    expect(parsed.draft.cta).toBe("收束");
  });

  it("keeps per-paragraph zhGloss from a Title and heading paste", () => {
    const raw = `Title: The toolchain changed
Title gloss: 工具链变了，不是聊天框。
Intro: The result comes first.

zhGloss: 第一段在说结果。

The second sentence still stands.
zhGloss: 第二段仍成立。
## What stopped
Heading gloss: 这一章讲停在哪。
Reuters reported a pause.
zhGloss: 路透写了暂停。
## Who pays
Buyers lose a date.
概要：买方失去日期。
## What to do
Check the email.
Ending: Delivered compute is the scarce thing.
zhGloss: 稀缺的是交付算力。`;
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.titleZhGloss).toContain("工具链");
    expect(parsed.draft.introParagraphs?.[0].zhGloss).toContain("结果");
    expect(parsed.draft.introParagraphs?.[1].zhGloss).toContain("仍成立");
    expect(parsed.draft.sections[0].headingZhGloss).toContain("停在哪");
    expect(parsed.draft.sections[0].paragraphs?.[0].zhGloss).toContain("路透");
    expect(parsed.draft.sections[1].paragraphs?.[0].zhGloss).toContain("买方");
    expect(parsed.draft.ctaZhGloss).toContain("交付算力");
  });

  it("parses paste-back JSON that uses typographic quotes", () => {
    const raw = `{
      “activeTitle”: “The toolchain changed”,
      “titleCandidates”: [“The toolchain changed”],
      “intro”: “He said “no” to the old editor.”,
      “sections”: [
        {“heading”: “One”, “content”: “First section stays.”},
        {“heading”: “Two”, “content”: “Second section stays.”},
        {“heading”: “Three”, “content”: “Third section stays.”}
      ],
      “cta”: “Ship the patch.”
    }`;
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.activeTitle).toBe("The toolchain changed");
    expect(parsed.draft.intro).toBe('He said "no" to the old editor.');
    expect(parsed.draft.sections).toHaveLength(3);
  });

  it("returns failure and keeps the original text when sections are missing", () => {
    const raw = "标题：只有标题\n引言：没有段落。";
    const parsed = parseDraftFromAIResponse(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.raw).toBe(raw);
    expect(parsed.reason).toContain("原文已保留");
    expect(httpStatusForDraftParse(parsed)).toBe(502);

    const englishRaw = `Title: Nvidia's pause is a supply story, not a slogan
Intro: The shipment halt showed up first in customer emails, not in a keynote.
## What actually stopped
Reuters reported that some Southeast Asia orders were held. That is the fact. The rest is people guessing about demand.
## Who pays
Cloud buyers lose a delivery date, not a slogan.
## What to do
Check the order email before repeating the headline.
Ending: The scarce thing is delivered compute, not another narrative.
Cover title: Shipments paused
Cover subtitle: Compute got harder to buy
Sources:
https://www.reuters.com/technology/nvidia-pause`;
    const englishParsed = parseDraftFromAIResponse(englishRaw);
    if (!englishParsed.ok) throw new Error(englishParsed.reason);
    expect(englishParsed.draft.activeTitle).toBe(
      "Nvidia's pause is a supply story, not a slogan"
    );
    expect(englishParsed.draft.sections[0].heading).toBe("What actually stopped");
    expect(englishParsed.draft.cta).toContain("delivered compute");
    expect(englishParsed.draft.firstReplyLinks).toEqual([
      "https://www.reuters.com/technology/nvidia-pause",
    ]);

    const withGloss = `note before\n${JSON.stringify({
      activeTitle: "Gemini moves the toolchain",
      titleZhGloss: "主张是工具链变了，不是聊天框。",
      intro: "I stopped pasting errors into a tab.",
      introZhGloss: "作者不再把报错贴进网页。",
      sections: [
        {
          heading: "Where it sits",
          content: "The model holds the diff and the test output.",
          zhGloss: "模型能同时看见 diff 和测试输出。",
          paragraphs: [
            { id: "p-s1-1", en: "The model holds the diff and the test output.", zhGloss: "模型能同时看见 diff 和测试输出。" },
          ],
        },
        { heading: "What it does not do", content: "It does not merge the patch for you." },
        { heading: "What you check", content: "You still read the diff before you ship it." },
      ],
      cta: "Check the patch yourself.",
      ctaZhGloss: "补丁仍要自己看。",
    })}\nSelf-check: ok`;
    const glossParsed = parseDraftFromAIResponse(withGloss);
    if (!glossParsed.ok) throw new Error(glossParsed.reason);
    expect(glossParsed.draft.titleZhGloss).toContain("工具链");
    expect(glossParsed.draft.sections[0].zhGloss).toContain("diff");
    expect(glossParsed.draft.ctaZhGloss).toContain("补丁");
    expect(AI_GENERATE_TIMEOUT_MS).toBeGreaterThanOrEqual(90_000);
  });

  it("parses a web research dump into intel items and ignores unmatched headlines", () => {
    const items = parseIntelFromAIResponse(`1. [X 反方] 质量没有跟着变好
套话变多，事实变少。
https://example.com/con

2. [新闻资讯] 官方说明写作流程被压进一次对话
发布说明只确认了对话式成稿。
https://example.com/news`);
    expect(items).toHaveLength(2);
    expect(items[0].source).toBe("X 反方");
    expect(items[0].title).toBe("质量没有跟着变好");
    expect(items[0].url).toBe("https://example.com/con");
    expect(items[1].source).toBe("新闻资讯");

    const topic = "Grok 4.5 对创作者写作流程的影响";
    expect(
      isResearchSnippetRelevant(
        "Grok now drafts long posts for creators",
        "writing workflow",
        "https://example.com/grok",
        topic
      )
    ).toBe(true);
    expect(
      isResearchSnippetRelevant(
        "GPT-6 models demonstrate intrinsic protein-design capabilities",
        "protein folding benchmark",
        "https://example.com/protein",
        topic
      )
    ).toBe(false);
  });

  it("does not treat a missing-source placeholder as article facts", () => {
    const project = createSampleProject();
    project.selectedHotTopic = buildQueryTopic("Grok 4.5 对创作者写作流程的影响");
    project.topicKeyword = "Grok 4.5 对创作者写作流程的影响";
    project.intelItems = [
      {
        id: "fallback",
        source: "AI 整理",
        title: "核查线索",
        snippet: "未从公开源直接匹配，可点击「Grok X 扒料」或复制 Prompt 给 AI 搜集正反讨论。",
        selected: true,
      },
    ];
    const draft = buildAutoFilledDraft(project);
    expect(draft.activeTitle).toContain("Grok 4.5");
    expect(draft.intro).not.toContain("未从公开源直接匹配");
    expect(draft.sections.some((section) => section.content.includes("未从公开源"))).toBe(
      false
    );
    expect(draft.intro).toContain("贴回来");
  });

  it("accepts zero sources and drops invented or extra links", () => {
    const base = {
      activeTitle: "The harness decides the score",
      intro: "The first sentence is the result.",
      sections: [
        { heading: "One", content: "The claim is the harness, not the model name." },
        { heading: "Two", content: "The counterargument is that the model still matters." },
        { heading: "Three", content: "Check the published number before you switch." },
      ],
      cta: "Check the harness before you switch models.",
    };
    const empty = parseDraftFromAIResponse(JSON.stringify({ ...base, sources: [], firstReplyLinks: [] }));
    if (!empty.ok) throw new Error(empty.reason);
    expect(empty.draft.firstReplyLinks).toEqual([]);

    const noisy = parseDraftFromAIResponse(
      JSON.stringify({
        ...base,
        sources: [
          { url: "https://deepmind.google/blog/neon", title: "Neon", supports: "the 39 percent figure" },
          { url: "https://invented.example.net/not-in-intel", title: "Invented", supports: "nothing" },
          { url: "https://ai.google.dev/gemini", title: "Docs", supports: "the tool call" },
          { url: "https://news.ycombinator.com/item?id=1", title: "HN", supports: "the thread" },
          { url: "https://www.theverge.com/extra", title: "Extra", supports: "padding" },
        ],
      })
    );
    if (!noisy.ok) throw new Error(noisy.reason);
    const aligned = alignDraftSources(
      noisy.draft,
      "https://deepmind.google/blog/neon\nhttps://ai.google.dev/gemini\nhttps://news.ycombinator.com/item?id=1"
    );
    expect(aligned.firstReplyLinks).toEqual([
      "https://deepmind.google/blog/neon",
      "https://ai.google.dev/gemini",
      "https://news.ycombinator.com/item?id=1",
    ]);
    expect(aligned.firstReplyLinks?.join(" ")).not.toContain("invented.example.net");
    expect(aligned.firstReplyLinks?.join(" ")).not.toContain("theverge.com");
  });

  it("keeps blank lines between paragraphs when parsing a draft", () => {
    const raw = JSON.stringify({
      activeTitle: "The harness decides the score",
      intro: "First line of the intro.\n\nSecond line of the intro.",
      sections: [
        { heading: "One", content: "Paragraph one stays.\n\nParagraph two stays." },
        { heading: "Two", content: "This section has its own claim." },
        { heading: "Three", content: "This section closes the spine." },
      ],
      cta: "Check the harness before you switch models.",
    });
    const parsed = parseDraftFromAIResponse(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(parsed.draft.intro).toBe("First line of the intro.\n\nSecond line of the intro.");
    expect(parsed.draft.sections[0].content).toBe("Paragraph one stays.\n\nParagraph two stays.");
  });

  it("keeps the model's DeepMind and Google News links and does not backfill other intel", () => {
    const fixture = JSON.parse(
      readFileSync(path.join(__dirname, "fixtures/paste-reply-en.json"), "utf8")
    ) as {
      firstReplyLinks: string[];
    };
    const parsed = parseDraftFromAIResponse(JSON.stringify(fixture));
    if (!parsed.ok) throw new Error(parsed.reason);
    const selected = fixture.firstReplyLinks;
    expect(selected).toHaveLength(3);
    expect(selected[0]).toContain("deepmind.google");
    expect(selected.slice(1).every((url) => url.includes("news.google.com"))).toBe(true);

    const verge = "https://www.theverge.com/2026/android-widget";
    const smol = "https://news.smol.ai/collusion-wiki";
    const brief = [...selected, verge, smol].join("\n");
    const aligned = alignDraftSources(parsed.draft, brief);
    expect(aligned.firstReplyLinks).toEqual(selected);

    const project = createSampleProject();
    project.firstReplyLinks = selected;
    project.intelItems = [
      ...selected.map((url, index) => ({
        id: `kept-${index}`,
        source: "新闻资讯" as const,
        title: "Gemini harness",
        snippet: "Selected by the draft.",
        url,
        selected: true,
      })),
      {
        id: "verge",
        source: "新闻资讯" as const,
        title: "Android widget",
        snippet: "Unrelated leftover.",
        url: verge,
        selected: true,
      },
      {
        id: "smol",
        source: "新闻资讯" as const,
        title: "Collusion wiki",
        snippet: "Unrelated leftover.",
        url: smol,
        selected: true,
      },
    ];
    const kept = collectCitationLinks(project);
    expect(kept).toEqual(selected);
    expect(kept.join(" ")).not.toContain("theverge.com");
    expect(kept.join(" ")).not.toContain("smol.ai");
  });
});
