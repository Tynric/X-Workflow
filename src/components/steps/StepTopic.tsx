"use client";

import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  Plus,
  Radar,
  Search,
  Sparkles,
} from "lucide-react";
import { TutorialModePanel } from "@/components/steps/TutorialModePanel";
import { finishArticleHandoff, gatherPublicIntel, generateLockedDraft } from "@/lib/articleHandoff";
import { AI_PROVIDER_IDS, validateProviderConfig } from "@/lib/providers";
import {
  QUICK_HOTSPOT_TAGS,
  buildDefaultFormatSuggestions,
  buildDraftPrompt,
  buildIntelPrompt,
  getDefaultHotTopics,
  mergeTrendResults,
  parseIntelFromAIResponse,
  type GeneratedDraftPayload,
} from "@/lib/research";
import {
  CURATED_SOURCES,
  TREND_CHANNELS,
  getSourcesByChannel,
} from "@/lib/sources";
import {
  TARGET_AUDIENCES,
  getAudienceMeta,
  type TargetAudience,
} from "@/lib/scriptConvert";
import { getContentModeMeta } from "@/lib/templates";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";
import type {
  AIProviderId,
  AngleOption,
  FormatSuggestion,
  HotTopic,
  IntelItem,
  TrendChannel,
} from "@/types/workflow";

interface StepTopicProps {
  onOpenSettings: () => void;
}

export function StepTopic({ onOpenSettings }: StepTopicProps) {
  const {
    project,
    setTrack,
    setTargetAudience,
    setTopicStage,
    setSearchQuery,
    setHotTopics,
    updateHotTopicSummaries,
    setAngleAndFormatSuggestions,
    pickHotTopic,
    pickAngle,
    pickFormat,
    updateBrief,
    setIntelItems,
    toggleIntelItem,
    addManualIntel,
    setActiveTitle,
    applyGeneratedDraft,
    beginArticleFromTopic,
  } = useWorkflowStore();

  const { collabMode, activeProvider, providers, author } = useSettingsStore();
  const currentProvider = providers[activeProvider];
  const isApiReady =
    collabMode === "api" && validateProviderConfig(currentProvider).valid;

  const [activeChannel, setActiveChannel] = useState<TrendChannel>("all");
  const [searching, setSearching] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [ideating, setIdeating] = useState(false);
  const [tailoringFormats, setTailoringFormats] = useState(false);
  const [customAngle, setCustomAngle] = useState("");
  const [customFormat, setCustomFormat] = useState("");
  const [collecting, setCollecting] = useState(false);
  const [grokSearching, setGrokSearching] = useState(false);
  const [grokNotice, setGrokNotice] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [assistNote, setAssistNote] = useState<string | null>(null);
  const [showIntelPaste, setShowIntelPaste] = useState(false);
  const [intelPaste, setIntelPaste] = useState("");
  const [collectNotice, setCollectNotice] = useState<string | null>(null);
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualSnippet, setManualSnippet] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const [expandedIntelIds, setExpandedIntelIds] = useState<Record<string, boolean>>({});
  const [selectedResearchModels, setSelectedResearchModels] = useState<
    AIProviderId[]
  >(["google", "grok"]);

  const stage = project.topicStage ?? "search";
  const allTopics =
    project.hotTopics && project.hotTopics.length > 0
      ? project.hotTopics
      : getDefaultHotTopics();

  const visibleTopics = (
    activeChannel === "all"
      ? allTopics
      : allTopics.filter((t) => t.channel === activeChannel)
  )
    .slice()
    .sort((a, b) => (b.recommendScore ?? 80) - (a.recommendScore ?? 80));

  const formatSuggestions =
    project.formatSuggestions && project.formatSuggestions.length > 0
      ? project.formatSuggestions
      : buildDefaultFormatSuggestions(
          project.selectedHotTopic?.title || project.topicKeyword
        );

  const audienceMeta = getAudienceMeta(project.targetAudience ?? "zh-CN");

  const handleSelectAudience = (audience: TargetAudience) => {
    setTargetAudience(audience);
    const meta = getAudienceMeta(audience);
    void handleSearchTrends(undefined, meta.preferredSourceChannel);
  };

  const handleSearchTrends = async (
    queryOverride?: string,
    channelOverride?: TrendChannel
  ) => {
    const q = (queryOverride ?? project.searchQuery).trim();
    const ch = channelOverride ?? activeChannel;
    if (queryOverride !== undefined) setSearchQuery(q);
    if (channelOverride !== undefined) setActiveChannel(ch);

    setSearching(true);
    try {
      const res = await fetch(
        `/api/trends?q=${encodeURIComponent(q)}&channel=${encodeURIComponent(
          ch
        )}`
      );
      if (res.ok) {
        const data = (await res.json()) as { topics?: HotTopic[] };
        if (data.topics && data.topics.length > 0) {
          setHotTopics(data.topics);
          return;
        }
      }
      setHotTopics(
        mergeTrendResults({
          query: q,
          live: [],
          fallback: getDefaultHotTopics(q),
          channel: ch,
        })
      );
    } catch {
      setHotTopics(
        mergeTrendResults({
          query: q,
          live: [],
          fallback: getDefaultHotTopics(q),
          channel: ch,
        })
      );
    } finally {
      setSearching(false);
    }
  };

  const handleAiSummarizeTopics = async () => {
    if (!isApiReady) {
      setAssistNote("列表里的中文大意已经尽量补上。没有 API Key 时不会再弹出设置，直接选一条选题即可。");
      return;
    }
    setSummarizing(true);
    try {
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "summarize-topics",
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          topics: visibleTopics.slice(0, 12).map((t) => ({
            id: t.id,
            title: t.title,
            source: t.source,
          })),
        }),
      });
      const data = (await res.json()) as {
        summaries?: Array<{
          id: string;
          zhSummary: string;
          recommendScore: number;
        }>;
      };
      if (res.ok && data.summaries) {
        updateHotTopicSummaries(data.summaries);
      }
    } finally {
      setSummarizing(false);
    }
  };

  const triggerAiTailorAngles = async (topic: HotTopic) => {
    if (!isApiReady) return;
    setIdeating(true);
    try {
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "angles-and-formats",
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          topic: topic.title,
          zhSummary: topic.zhSummary,
          voiceRules: author.voiceRules,
        }),
      });
      const data = (await res.json()) as {
        angles?: AngleOption[];
        formats?: FormatSuggestion[];
      };
      if (res.ok && data.angles) {
        setAngleAndFormatSuggestions(data.angles, data.formats);
      }
    } finally {
      setIdeating(false);
    }
  };

  const handlePickAngleAndTailorFormats = (angle: string) => {
    pickAngle(angle);
    if (isApiReady) {
      void triggerAiTailorFormats(angle, false);
    }
  };

  const handleSelectFormatWithSpec = (
    mode: "rewrite" | "tool-review" | "industry-news" | "agent-review",
    formatNote?: string
  ) => {
    if (formatNote?.trim()) {
      const baseAngle = project.selectedAngle?.trim() || project.angleInput?.trim() || "";
      const combined = baseAngle
        ? `${baseAngle}｜形态要求：${formatNote.trim()}`
        : `形态要求：${formatNote.trim()}`;
      updateBrief({ angleInput: combined });
    }
    pickFormat(mode);
  };

  const triggerAiTailorFormats = async (
    angleOverride?: string,
    autoPickBest = false
  ) => {
    if (!isApiReady) {
      if (autoPickBest) {
        const best = formatSuggestions[0];
        handleSelectFormatWithSpec(
          best?.mode ?? "industry-news",
          best ? `${best.title}（${best.description}）` : undefined
        );
      } else {
        setAssistNote("没有 API Key 也能继续。下面的形态可以直接选，选完再去写稿。");
      }
      return;
    }

    setTailoringFormats(true);
    try {
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "tailor-formats",
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          topic: project.selectedHotTopic?.title || project.topicKeyword,
          zhSummary: project.selectedHotTopic?.zhSummary,
          selectedAngle: angleOverride ?? project.selectedAngle,
          voiceRules: author.voiceRules,
        }),
      });
      const data = (await res.json()) as {
        formats?: FormatSuggestion[];
      };
      if (res.ok && data.formats && data.formats.length > 0) {
        setAngleAndFormatSuggestions(project.angleOptions ?? [], data.formats);
        if (autoPickBest) {
          const best = data.formats[0];
          handleSelectFormatWithSpec(
            best.mode,
            `${best.title}（${best.description}）`
          );
        }
      } else if (autoPickBest) {
        const best = formatSuggestions[0];
        handleSelectFormatWithSpec(best?.mode ?? "industry-news");
      }
    } catch {
      if (autoPickBest) {
        const best = formatSuggestions[0];
        handleSelectFormatWithSpec(best?.mode ?? "industry-news");
      }
    } finally {
      setTailoringFormats(false);
    }
  };

  const handlePickTopic = (topic: HotTopic) => {
    pickHotTopic(topic);
    if (isApiReady) {
      void triggerAiTailorAngles(topic);
    }
  };

  const toggleResearchModel = (id: AIProviderId) => {
    setSelectedResearchModels((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCollectIntel = async () => {
    setCollecting(true);
    setCollectNotice(null);
    const query =
      project.selectedHotTopic?.title ||
      project.topicKeyword ||
      project.activeTitle ||
      project.searchQuery.trim();

    const activeModels = selectedResearchModels
      .map((id) => providers[id])
      .filter((p) => p && p.apiKey.trim())
      .map((p) => ({
        id: p.id,
        shortName: p.shortName,
        protocol: p.protocol,
        apiKey: p.apiKey,
        baseUrl: p.baseUrl,
        model: p.model,
      }));

    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          topic: project.activeTitle || project.selectedHotTopic?.title,
          angle: project.selectedAngle,
          models: activeModels,
        }),
      });
      if (!res.ok) {
        setCollectNotice(
          `搜集失败（HTTP ${res.status}）。没有写入任何未核实的占位情报。`
        );
        return;
      }
      const data = (await res.json()) as {
        items?: IntelItem[];
        notice?: string;
      };
      if (data.items) {
        setIntelItems(data.items);
        setExpandedIntelIds({});
      }
      setCollectNotice(
        data.notice ||
          (data.items && data.items.length > 0
            ? null
            : "公开源没有对上这个选题。没有写入未核实的占位情报。")
      );
    } catch {
      setCollectNotice("搜集请求失败。没有写入任何未核实的占位情报。");
    } finally {
      setCollecting(false);
    }
  };

  const handleGrokXSearch = async () => {
    setGrokSearching(true);
    setGrokNotice(null);
    const grokCfg = providers.grok;
    const query =
      project.selectedHotTopic?.title ||
      project.topicKeyword ||
      project.activeTitle ||
      project.searchQuery.trim();
    try {
      const res = await fetch("/api/tools/grok-x-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          apiKey: grokCfg.apiKey,
          baseUrl: grokCfg.baseUrl,
          model: grokCfg.model,
        }),
      });
      const data = (await res.json()) as {
        mode?: string;
        items?: IntelItem[];
        prompt?: string;
        error?: string;
      };
      if (data.mode === "api" && data.items && data.items.length > 0) {
        setIntelItems([...data.items, ...(project.intelItems ?? [])]);
        setGrokNotice(`Grok X 扒料完成 新增 ${data.items.length} 条 X 实时线索`);
      } else if (data.prompt) {
        try {
          await navigator.clipboard.writeText(data.prompt);
          setGrokNotice(
            "未填 Grok API Key 已自动复制 X 扒料指令 去 grok.com 粘贴即可 扒完点「手动补充」贴回"
          );
        } catch {
          setGrokNotice("未填 Grok API Key 请在右上角设置填写或去 grok.com 检索");
        }
      } else if (data.error) {
        setGrokNotice(data.error);
      }
    } finally {
      setGrokSearching(false);
    }
  };

  const copyPromptForLatestTopic = async () => {
    const latest = useWorkflowStore.getState().project;
    const prompt = buildDraftPrompt({ project: latest, author });
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      setGenError("未能写入剪贴板。写稿页里的 Prompt 可以直接选中复制。");
    }
  };

  const handleWriteTopicNow = async () => {
    const q = project.searchQuery.trim();
    if (!q) return;
    setGenError(null);
    setTargetAudience("en");
    beginArticleFromTopic(q, { requestWebPaste: !isApiReady });
    const gathered = await gatherPublicIntel(q);
    if (gathered.items.length > 0) {
      useWorkflowStore.getState().setIntelItems(gathered.items);
    }
    setCollectNotice(gathered.notice);
    if (!isApiReady) {
      await copyPromptForLatestTopic();
      return;
    }
    const result = await generateLockedDraft();
    if (!result.ok) {
      setGenError(result.error || "AI 生成失败");
      useWorkflowStore.getState().setWebPasteRequested(true);
    }
  };

  const handleParseIntelPaste = () => {
    const parsed = parseIntelFromAIResponse(intelPaste);
    if (parsed.length === 0) {
      setCollectNotice("没有解析出情报。请粘贴带标题的列表，或 JSON 数组。");
      return;
    }
    setIntelItems([...parsed, ...(project.intelItems ?? [])]);
    setIntelPaste("");
    setShowIntelPaste(false);
    setCollectNotice(`已回填 ${parsed.length} 条网页版搜集结果，可以开始写稿。`);
  };

  const handleGenerateFullArticle = async () => {
    setGenError(null);
    if (!isApiReady) {
      const topic =
        project.selectedHotTopic?.title ||
        project.topicKeyword ||
        project.searchQuery.trim();
      if (!topic) {
        setGenError("先输入选题，再复制 Prompt 到网页版粘贴回填。");
        return;
      }
      beginArticleFromTopic(topic, { requestWebPaste: true });
      await copyPromptForLatestTopic();
      return;
    }
    setGenerating(true);
    try {
      const prompt = buildDraftPrompt({ project, author });
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          prompt,
          voiceRules: author.voiceRules,
          targetAudience: project.targetAudience,
        }),
      });
      const data = (await res.json()) as {
        draft?: GeneratedDraftPayload;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setGenError(data.error || "AI 生成失败 请检查 API 配置");
        return;
      }
      applyGeneratedDraft(data.draft);
      await finishArticleHandoff();
    } catch {
      setGenError("网络请求失败 请检查网络或 API Base URL");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyIntelPrompt = async () => {
    const prompt = buildIntelPrompt({
      topic:
        project.activeTitle ||
        project.selectedHotTopic?.title ||
        project.topicKeyword,
      angle: project.selectedAngle || project.angleInput,
      mode: project.mode,
      providerName: currentProvider.name,
    });
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleAddManual = () => {
    if (!manualSnippet.trim() && !manualTitle.trim()) return;
    addManualIntel(manualTitle, manualSnippet, manualUrl);
    setManualTitle("");
    setManualSnippet("");
    setManualUrl("");
    setShowManualAdd(false);
  };

  const toggleExpandIntel = (id: string) => {
    setExpandedIntelIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const selectedIntelCount = (project.intelItems ?? []).filter(
    (i) => i.selected
  ).length;

  const activeTrack = project.track ?? "news";

  return (
    <div className="space-y-8">
      {/* Dual-Track Switcher: News Hotspots vs Hands-On Technical / Freebie Tutorials */}
      <div className="flex justify-center">
        <div className="inline-flex rounded-full border border-zinc-200 bg-zinc-100/80 p-1">
          <button
            type="button"
            onClick={() => setTrack("news")}
            className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
              activeTrack === "news"
                ? "bg-white text-zinc-900 shadow-xs"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            热点资讯流
          </button>
          <button
            type="button"
            onClick={() => setTrack("tutorial")}
            className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
              activeTrack === "tutorial"
                ? "bg-white text-indigo-700 shadow-xs"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            实操教程流（Agent / 白嫖）
          </button>
        </div>
      </div>

      {activeTrack === "tutorial" ? (
        <TutorialModePanel onOpenSettings={onOpenSettings} />
      ) : (
        <>
          {assistNote && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-900">
              {assistNote}
            </div>
          )}
          {/* Breadcrumb trail */}
          {stage !== "search" && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
          <button
            type="button"
            onClick={() => setTopicStage("search")}
            className="rounded-md px-2 py-1 transition hover:bg-zinc-100 hover:text-zinc-900"
          >
            热点
            {project.selectedHotTopic
              ? `：${project.selectedHotTopic.title.slice(0, 16)}${
                  project.selectedHotTopic.title.length > 16 ? "…" : ""
                }`
              : ""}
          </button>

          {(stage === "angle" || stage === "format" || stage === "research") && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              <button
                type="button"
                onClick={() => setTopicStage("angle")}
                className={`rounded-md px-2 py-1 transition ${
                  stage === "angle"
                    ? "bg-zinc-100 font-medium text-zinc-900"
                    : "hover:bg-zinc-100 hover:text-zinc-900"
                }`}
              >
                方向：{project.selectedAngle || "AI 自动决定"}
              </button>
            </>
          )}

          {(stage === "format" || stage === "research") && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              <button
                type="button"
                onClick={() => setTopicStage("format")}
                className={`rounded-md px-2 py-1 transition ${
                  stage === "format"
                    ? "bg-zinc-100 font-medium text-zinc-900"
                    : "hover:bg-zinc-100 hover:text-zinc-900"
                }`}
              >
                形态
                {stage === "research"
                  ? `：${getContentModeMeta(project.mode).name.split("（")[0]}`
                  : ""}
              </button>
            </>
          )}

          {stage === "research" && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              <span className="rounded-md bg-indigo-50 px-2 py-1 font-medium text-indigo-700">
                全面搜集
              </span>
            </>
          )}
        </div>
      )}

      {/* STAGE 1A: Macro Topics + 7 Non-Overlapping Channels + Ranked Chinese Summaries */}
      {stage === "search" && (
        <div className="space-y-6 pt-2">
          <div className="space-y-2 text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">
              今天想写哪篇英文长文？
            </h2>
            <p className="text-xs text-zinc-500">
              按推荐度从高到低排列 自动附中文大意 选中后由 AI 定制切入点与全面搜集
            </p>
          </div>

          {/* Target Audience Info-Gap Switcher */}
          <div className="space-y-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-xs font-medium text-zinc-500">
                目标发布受众：
              </span>
              {TARGET_AUDIENCES.map((aud) => {
                const active = (project.targetAudience ?? "zh-CN") === aud.id;
                return (
                  <button
                    key={aud.id}
                    type="button"
                    onClick={() => handleSelectAudience(aud.id)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "border border-zinc-200 bg-white text-zinc-600 hover:border-indigo-300 hover:text-indigo-700"
                    }`}
                  >
                    {aud.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500">
              {audienceMeta.strategyHint}
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearchTrends();
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={project.searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="输入关键词搜热点（AI 模型 时政 股市 软件 Skill...）"
              className="w-full rounded-2xl border border-zinc-200 bg-zinc-50/70 py-3.5 pl-11 pr-28 text-sm text-zinc-900 placeholder:text-zinc-400 shadow-xs transition focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={searching}
              className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Flame className="h-3.5 w-3.5" />
              )}
              搜热点
            </button>
          </form>

          <button
            type="button"
            disabled={!project.searchQuery.trim()}
            onClick={() => void handleWriteTopicNow()}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Sparkles className="h-4 w-4" />
            写成英文区长文
          </button>
          <p className="text-center text-[11px] text-zinc-500">
            面向英文区的完整长文。先拉公开出处，再写正文、配图和引用。有 API 直接成稿；没有 Key 就把带出处的 Prompt 交给 Grok / Gemini / ChatGPT / Muse，贴回后继续补图和引用。
          </p>

          {/* Row 1: Broad Macro Themes */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {QUICK_HOTSPOT_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => void handleSearchTrends(tag)}
                className="rounded-full border border-zinc-200 bg-white px-3.5 py-1 text-xs font-medium text-zinc-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700"
              >
                {tag}
              </button>
            ))}
          </div>

          {/* Row 2: 7 Mutually Exclusive Channels */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
            <div className="flex flex-wrap gap-1.5">
              {TREND_CHANNELS.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => void handleSearchTrends(undefined, ch.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    activeChannel === ch.id
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleAiSummarizeTopics()}
              disabled={summarizing}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
            >
              {summarizing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              AI 总结中文与打分
            </button>
          </div>

          {/* Ranked Hot Topics List */}
          <div className="space-y-2.5">
            {visibleTopics.map((topic, idx) => (
              <div
                key={topic.id}
                className="group flex items-start justify-between gap-4 rounded-xl border border-zinc-200/80 bg-white p-4 transition hover:border-indigo-300 hover:bg-indigo-50/20"
              >
                <button
                  type="button"
                  onClick={() => handlePickTopic(topic)}
                  className="flex-1 space-y-1.5 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        idx === 0 || topic.recommendScore >= 92
                          ? "bg-indigo-600 text-white"
                          : topic.recommendScore >= 86
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {idx === 0 ? "建议先写" : `推荐 ${topic.recommendScore}`}
                    </span>
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                      {topic.source}
                    </span>
                    <span className="text-sm font-semibold text-zinc-900 group-hover:text-indigo-950">
                      {topic.title}
                    </span>
                  </div>
                  {(() => {
                    const rawSummary = (topic.zhSummary || topic.summary || "").trim();
                    const cleaned = rawSummary.includes("可点「AI 总结中文与打分」")
                      ? ""
                      : rawSummary;
                    if (!cleaned || cleaned === topic.title.trim()) return null;
                    return (
                      <p className="text-xs leading-relaxed text-zinc-600">
                        {cleaned}
                      </p>
                    );
                  })()}
                </button>

                <div className="flex shrink-0 flex-col items-end gap-2">
                  {topic.url && (
                    <a
                      href={topic.url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400 transition hover:text-indigo-600"
                    >
                      出处
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePickTopic(topic)}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-zinc-600 transition group-hover:text-indigo-600"
                  >
                    开始做
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Curated Source Directory */}
          <details className="rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-xs">
            <summary className="cursor-pointer select-none font-medium text-zinc-700">
              一手信源直达清单（{getSourcesByChannel(activeChannel).length || CURATED_SOURCES.length} 个 核出处与捡漏用）
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(getSourcesByChannel(activeChannel).length > 0
                ? getSourcesByChannel(activeChannel)
                : CURATED_SOURCES
              ).map((src) => (
                <a
                  key={src.id}
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-lg border border-zinc-200/80 bg-white px-2.5 py-2 text-zinc-700 transition hover:border-indigo-300 hover:text-indigo-700"
                >
                  <span className="truncate font-medium">{src.name}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-zinc-400" />
                </a>
              ))}
            </div>
          </details>
        </div>
      )}

      {/* STAGE 1B: AI-Tailored 4 Angles (Praise / Oppose / Review / Life) */}
      {stage === "angle" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-zinc-900">
                选择切入方向（AI 按所选主题定制）
              </h2>
              <p className="text-xs text-zinc-500">
                已选主题：{project.selectedHotTopic?.title || project.topicKeyword}
              </p>
              {project.selectedHotTopic?.zhSummary && (
                <p className="text-xs text-zinc-600">
                  中文大意：{project.selectedHotTopic.zhSummary}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (project.selectedHotTopic) {
                    if (!isApiReady) {
                      setAssistNote("没有 API Key。下面四条切入点可以直接点，不会改掉你选的题目。");
                    } else {
                      void triggerAiTailorAngles(project.selectedHotTopic);
                    }
                  }
                }}
                disabled={ideating}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
              >
                {ideating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {ideating ? "AI 定制中..." : "AI 定制切入点"}
              </button>

              <button
                type="button"
                onClick={() => handlePickAngleAndTailorFormats("")}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100"
              >
                不写方向 交给 AI
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(project.angleOptions ?? []).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handlePickAngleAndTailorFormats(opt.title)}
                className="group rounded-xl border border-zinc-200 bg-white p-4 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                    {opt.typeLabel}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                </div>
                <div className="text-sm font-semibold text-zinc-900">
                  {opt.title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                  {opt.description}
                </p>
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customAngle.trim()) {
                handlePickAngleAndTailorFormats(customAngle.trim());
                setCustomAngle("");
              }
            }}
            className="flex gap-2 pt-2"
          >
            <input
              type="text"
              value={customAngle}
              onChange={(e) => setCustomAngle(e.target.value)}
              placeholder="或者简单写一句你想切入的方向..."
              className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!customAngle.trim()}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              确定方向
            </button>
          </form>
        </div>
      )}

      {/* STAGE 1C: AI-Tailored Content Formats */}
      {stage === "format" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-zinc-900">
                打算做成什么内容形态？
              </h2>
              <p className="text-xs text-zinc-500">
                主题：{project.selectedHotTopic?.title || project.topicKeyword}
                {project.selectedAngle
                  ? ` ｜ 已选方向：${project.selectedAngle}`
                  : " ｜ 方向：交给 AI 自动定夺"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={tailoringFormats}
                onClick={() => void triggerAiTailorFormats(undefined, false)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
              >
                {tailoringFormats ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {tailoringFormats ? "AI 定制中..." : "AI 结合方向定制形态"}
              </button>

              <button
                type="button"
                disabled={tailoringFormats}
                onClick={() => void triggerAiTailorFormats(undefined, true)}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
              >
                AI 自动选最佳形态
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {formatSuggestions.map((fmt, idx) => (
              <button
                key={fmt.id}
                type="button"
                onClick={() =>
                  handleSelectFormatWithSpec(
                    fmt.mode,
                    `${fmt.title}（${fmt.description}）`
                  )
                }
                className={`group rounded-xl border p-4 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 ${
                  idx === 0
                    ? "border-indigo-200 bg-indigo-50/20"
                    : "border-zinc-200 bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900">
                      {fmt.title}
                    </span>
                    {idx === 0 && (
                      <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-medium text-white">
                        AI 主推
                      </span>
                    )}
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
                  {fmt.description}
                </p>
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customFormat.trim()) {
                handleSelectFormatWithSpec("industry-news", customFormat.trim());
                setCustomFormat("");
              }
            }}
            className="flex gap-2 pt-1"
          >
            <input
              type="text"
              value={customFormat}
              onChange={(e) => setCustomFormat(e.target.value)}
              placeholder="或者自定义形态与结构（如：先对比数据再算成本账，做成深度测评长文）..."
              className="flex-1 rounded-xl border border-zinc-200 bg-zinc-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!customFormat.trim()}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              确定形态
            </button>
          </form>
        </div>
      )}

      {/* STAGE 1D: Multi-Model Broad Intel Collection (Collapsed by Default) */}
      {stage === "research" && (
        <div className="space-y-7">
          <div className="space-y-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-500">已锁定主题</span>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                {getContentModeMeta(project.mode).name}{" "}
                {project.selectedAngle || "AI 自动定方向"}
              </span>
            </div>
            <input
              type="text"
              value={project.activeTitle}
              onChange={(e) => setActiveTitle(e.target.value)}
              className="w-full bg-transparent text-base font-semibold text-zinc-900 focus:outline-none"
            />
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  多模型全面搜集资料
                </h2>
                <p className="text-xs text-zinc-500">
                  同步抓原文报道 X 正反讨论 Reddit YouTube 视频与数据 每条默认折叠方便扫读
                </p>
              </div>

              {/* Multi-model selector chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-400">协同模型：</span>
                {AI_PROVIDER_IDS.filter((id) => id !== "muse").map((id) => {
                  const p = providers[id];
                  const active = selectedResearchModels.includes(id);
                  const hasKey = Boolean(p.apiKey.trim());
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleResearchModel(id)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                          : "border-zinc-200 bg-white text-zinc-500 hover:text-zinc-800"
                      }`}
                    >
                      {p.shortName}
                      {hasKey ? " ✓" : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCollectIntel()}
                disabled={collecting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
              >
                {collecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Radar className="h-3.5 w-3.5" />
                )}
                {collecting ? "多源多模型搜集中..." : "一键全面收集消息"}
              </button>

              <button
                type="button"
                onClick={() => void handleGrokXSearch()}
                disabled={grokSearching}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60"
              >
                {grokSearching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Grok X 扒料
              </button>

              <button
                type="button"
                onClick={handleCopyIntelPrompt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 transition hover:bg-zinc-50"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制给 {currentProvider.shortName}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowManualAdd((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 transition hover:bg-zinc-50"
              >
                <Plus className="h-3.5 w-3.5" />
                手动补充
              </button>

              <button
                type="button"
                onClick={() => setShowIntelPaste((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 transition hover:bg-zinc-50"
              >
                <Copy className="h-3.5 w-3.5" />
                粘贴搜集结果
              </button>
            </div>

            {collectNotice && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                {collectNotice}
              </div>
            )}

            {showIntelPaste && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4">
                <p className="text-xs text-zinc-500">
                  把网页版 AI 按「1. [新闻资讯] 标题 / 摘要 / 链接」或 JSON 数组返回的搜集结果贴在这里。
                </p>
                <textarea
                  rows={6}
                  value={intelPaste}
                  onChange={(e) => setIntelPaste(e.target.value)}
                  placeholder={"1. [X 反方] 标题\n具体观点\nhttps://example.com"}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowIntelPaste(false)}
                    className="rounded-lg px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-900"
                  >
                    收起
                  </button>
                  <button
                    type="button"
                    onClick={handleParseIntelPaste}
                    className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                  >
                    解析并加入情报
                  </button>
                </div>
              </div>
            )}

            {showManualAdd && (
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="出处标题（如 X 正方/反方帖子 原文报道）"
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    placeholder="原始链接（自动放进首评）"
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <textarea
                  rows={3}
                  value={manualSnippet}
                  onChange={(e) => setManualSnippet(e.target.value)}
                  placeholder="粘贴你核实过的事实 正反观点或数据..."
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualAdd(false)}
                    className="rounded-lg px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-900"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleAddManual}
                    className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                  >
                    加入情报库
                  </button>
                </div>
              </div>
            )}

            {grokNotice && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-900">
                <span>{grokNotice}</span>
                <a
                  href="https://grok.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-indigo-700 underline"
                >
                  打开 grok.com
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {genError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                {genError}
              </div>
            )}

            {/* Collapsible Intel Accordion List */}
            {(project.intelItems ?? []).length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-zinc-200 bg-zinc-50/40 py-10 text-center">
                <p className="text-xs text-zinc-500">
                  点「一键全面收集消息」拉取原文 X 正反观点 Reddit 与 YouTube 资料，或直接进入 AI 写稿
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerateFullArticle()}
                  disabled={generating}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generating
                    ? "AI 正在撰写深度长文..."
                    : isApiReady
                    ? `直接用 ${currentProvider.shortName} 生成深度长文`
                    : "进入 AI 写稿台"}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                  <span>
                    已选 {selectedIntelCount} / {project.intelItems.length} 条（点击单条可展开详情）
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleGenerateFullArticle()}
                    disabled={generating}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
                  >
                    {generating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {generating
                      ? "AI 正在梳理长文..."
                      : isApiReady
                      ? `带入资料 用 ${currentProvider.shortName} 生成深度长文`
                      : "带入资料 开始写稿"}
                  </button>
                </div>

                <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-white">
                  {project.intelItems.map((item) => {
                    const expanded = Boolean(expandedIntelIds[item.id]);
                    return (
                      <div
                        key={item.id}
                        className={`px-3.5 py-2.5 transition ${
                          item.selected ? "" : "opacity-50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={() => toggleIntelItem(item.id)}
                            aria-label={`选择情报 ${item.title}`}
                            className="h-3.5 w-3.5 shrink-0 accent-indigo-600"
                          />
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              item.source === "X 反方"
                                ? "bg-rose-50 text-rose-700"
                                : item.source === "X 正方"
                                ? "bg-emerald-50 text-emerald-700"
                                : item.source === "YouTube"
                                ? "bg-red-50 text-red-700"
                                : "bg-zinc-100 text-zinc-700"
                            }`}
                          >
                            {item.source}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleExpandIntel(item.id)}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                          >
                            <span className="truncate text-xs font-medium text-zinc-900">
                              {item.title}
                            </span>
                            {expanded ? (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            )}
                          </button>
                        </div>

                        {expanded && (
                          <div className="mt-2 space-y-1.5 pl-6 text-xs text-zinc-600">
                            <p className="leading-relaxed">{item.snippet}</p>
                            <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                              {item.meta && <span>{item.meta}</span>}
                              {item.url && (
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
                                >
                                  查看原文出处
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
