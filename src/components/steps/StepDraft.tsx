"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardPaste,
  Copy,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { ScreenshotEditorModal } from "@/components/ScreenshotEditorModal";
import { finishArticleHandoff } from "@/lib/articleHandoff";
import {
  extractImagePlaceholders,
  formatEvidencePlaceholder,
} from "@/lib/evidenceImages";
import { AI_PROVIDER_IDS, validateProviderConfig } from "@/lib/providers";
import {
  countArticleChars,
  countEnglishWords,
  selectKeySourceLinks,
} from "@/lib/publishing";
import {
  buildDraftPrompt,
  parseDraftFromAIResponse,
  type GeneratedDraftPayload,
} from "@/lib/research";
import { checkVoiceViolations, sanitizeVoiceText } from "@/lib/styleRules";
import { needsChineseTranslation } from "@/lib/topicSummary";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";

function GlossField({
  value,
  onCommit,
  enabled,
}: {
  value: string;
  onCommit: (next: string) => void;
  enabled: boolean;
}) {
  if (!enabled && !value) return null;
  return (
    <label className="block text-xs text-zinc-500">
      中文概要（仅作者可见）
      <input
        value={value}
        onChange={(event) => onCommit(event.target.value)}
        className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs text-zinc-700"
      />
    </label>
  );
}

interface StepDraftProps {
  onOpenSettings: () => void;
}

export function StepDraft({ onOpenSettings }: StepDraftProps) {
  const {
    project,
    undoStack,
    setActiveTitle,
    setIntro,
    setCta,
    removeFirstReplyLink,
    addSection,
    updateSection,
    removeSection,
    moveSection,
    pushUndoSnapshot,
    undoLastChange,
    autoFillDraftFromIntel,
    applyGeneratedDraft,
    updateCover,
  } = useWorkflowStore();

  const { collabMode, activeProvider, providers, author } = useSettingsStore();
  const currentProvider = providers[activeProvider];
  const isApiReady =
    collabMode === "api" && validateProviderConfig(currentProvider).valid;

  const [generating, setGenerating] = useState(false);
  const [findingImages, setFindingImages] = useState(false);
  const [imageNotice, setImageNotice] = useState<string | null>(null);
  const [candidateImages, setCandidateImages] = useState<
    Array<{
      url: string;
      alt: string;
      sourceTitle: string;
      sourceUrl: string;
      dataUrl: string;
    }>
  >([]);
  const [sectionBusyId, setSectionBusyId] = useState<string | null>(null);
  const [opinionSectionId, setOpinionSectionId] = useState<string | null>(null);
  const [opinionDraft, setOpinionDraft] = useState("");
  const [screenshotSectionId, setScreenshotSectionId] = useState<string | null>(
    null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedLinks, setCopiedLinks] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [titleGlossMap, setTitleGlossMap] = useState<Record<string, string>>({});
  const [sectionPasteId, setSectionPasteId] = useState<string | null>(null);
  const [sectionPaste, setSectionPaste] = useState("");

  const draftPrompt = buildDraftPrompt({ project, author });

  // Auto-fetch concise Chinese gloss for English main/candidate titles so user can verify direction at a glance
  useEffect(() => {
    const titlesToCheck = [
      project.intro,
      ...project.sections.map((section) => section.content),
      project.cta,
      project.activeTitle,
    ]
      .map((t) => t.trim().slice(0, 220))
      .filter((t) => needsChineseTranslation(t) && !titleGlossMap[t])
      .slice(0, 8);

    if (titlesToCheck.length === 0) return;

    let cancelled = false;
    fetch("/api/tools/translate-titles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titles: titlesToCheck }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { translations?: Record<string, string> } | null) => {
        if (cancelled || !data?.translations) return;
        setTitleGlossMap((prev) => ({ ...prev, ...data.translations }));
      })
      .catch(() => {
        // non-blocking
      });

    return () => {
      cancelled = true;
    };
  }, [project.activeTitle, project.intro, project.cta, project.sections, titleGlossMap]);

  const combinedText = [
    project.activeTitle,
    project.intro,
    ...project.sections.map((s) => `${s.heading}\n${s.content}`),
    project.cta,
  ].join("\n");
  const voiceWarnings = checkVoiceViolations(combinedText);
  const isEnglishAudience = project.targetAudience === "en";
  const totalChars = countArticleChars(project);
  const totalEnWords = countEnglishWords(project);

  const activeScreenshotSection = project.sections.find(
    (s) => s.id === screenshotSectionId
  );

  const handleSanitizeAll = () => {
    pushUndoSnapshot("一键去 AI 腔前");
    setActiveTitle(sanitizeVoiceText(project.activeTitle));
    setIntro(sanitizeVoiceText(project.intro));
    setCta(sanitizeVoiceText(project.cta));
    for (const sec of project.sections) {
      updateSection(sec.id, {
        heading: sanitizeVoiceText(sec.heading),
        content: sanitizeVoiceText(sec.content),
      });
    }
    updateCover({
      title: sanitizeVoiceText(project.cover.title),
      subtitle: sanitizeVoiceText(project.cover.subtitle),
    });
  };

  const handleApiGenerate = async () => {
    setErrorMsg(null);
    if (!isApiReady) {
      setErrorMsg(
        `当前未配置 ${currentProvider.shortName} API Key，请点右上角设置填写，或点右侧「复制给网页版 AI」生成后粘贴回填。`
      );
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
        setErrorMsg(data.error || "AI 生成失败 请稍后重试");
        return;
      }
      applyGeneratedDraft(data.draft);
      await finishArticleHandoff();
    } catch {
      setErrorMsg("网络请求失败 请检查网络或 API Base URL");
    } finally {
      setGenerating(false);
    }
  };

  const webPasteRequested = useWorkflowStore((state) => state.webPasteRequested);

  useEffect(() => {
    if (!webPasteRequested) return;
    setShowPasteBox(true);
    useWorkflowStore.getState().setWebPasteRequested(false);
  }, [webPasteRequested]);

  useEffect(() => {
    const state = useWorkflowStore.getState();
    if (state.pendingApiGenerate) {
      state.setPendingApiGenerate(false);
      if (isApiReady) void handleApiGenerate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAutoFindImages = async () => {
    setFindingImages(true);
    setImageNotice(null);
    const topicText =
      project.selectedHotTopic?.title ||
      project.topicKeyword ||
      project.activeTitle;

    // Strictly use ONLY the article's core primary source URL (never pull unrelated items from the intel pool)
    const primaryUrl = project.selectedHotTopic?.url?.trim();
    let sourceUrls: Array<{ url: string; title?: string; primary?: boolean }> = [];

    if (primaryUrl && !primaryUrl.includes("news.google.com")) {
      sourceUrls = [
        {
          url: primaryUrl,
          title: project.selectedHotTopic?.source || "本文核心原文",
          primary: true,
        },
      ];
    } else {
      const rawLinks = [
        ...(project.firstReplyLinks ?? []),
        ...(project.intelItems ?? [])
          .filter((i) => i.selected && i.url)
          .map((i) => i.url as string),
      ];
      const keyUrls = selectKeySourceLinks(rawLinks, topicText, primaryUrl, 2);
      sourceUrls = keyUrls.map((url) => ({
        url,
        title:
          project.intelItems?.find((i) => i.url === url)?.title || "核心出处",
      }));
    }

    if (sourceUrls.length === 0) {
      setImageNotice("未找到本文核心原文链接，已留空不凑数（可点「配图 / 脱敏」手动指定图片）");
      setFindingImages(false);
      return;
    }

    try {
      const res = await fetch("/api/tools/find-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: topicText,
          primaryUrl,
          sourceUrls,
          sections: project.sections.map((s) => ({
            id: s.id,
            heading: s.heading,
            content: s.content,
          })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        matchedCount?: number;
        candidateCount?: number;
        message?: string;
        sectionMatches?: Record<
          string,
          { dataUrl: string; caption: string; sourceUrl: string; sourceTitle: string }
        >;
        candidates?: Array<{
          url: string;
          alt: string;
          sourceTitle: string;
          sourceUrl: string;
          dataUrl: string;
        }>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setImageNotice(data.error || "自动抓图失败 请稍后重试");
        return;
      }
      if (data.candidates) {
        setCandidateImages(data.candidates);
      }
      const matches = data.sectionMatches ?? {};
      for (const [secId, match] of Object.entries(matches)) {
        updateSection(secId, {
          imageDataUrl: match.dataUrl,
          imageCaption: match.caption,
          imageSourceUrl: match.sourceUrl,
          imageSourceTitle: match.sourceTitle,
          imageIsManual: false,
        });
      }
      setImageNotice(
        data.message ||
          (data.matchedCount
            ? `已从本文核心原文匹配到 ${data.matchedCount} 张对题配图，请审核`
            : "本文核心原文中未找到对题配图，已留空不凑数")
      );
    } catch {
      setImageNotice("抓图请求失败 请检查网络");
    } finally {
      setFindingImages(false);
    }
  };

  const handleSwapSectionImage = (sectionId: string, currentDataUrl?: string) => {
    if (candidateImages.length === 0) {
      void handleAutoFindImages();
      return;
    }
    const idx = candidateImages.findIndex((c) => c.dataUrl === currentDataUrl);
    const next = candidateImages[(idx + 1) % candidateImages.length];
    if (next) {
      const fullCaption =
        next.alt && next.alt !== next.sourceTitle
          ? `${next.sourceTitle}：${next.alt}`
          : `原文配图（${next.sourceTitle}）`;
      updateSection(sectionId, {
        imageDataUrl: next.dataUrl,
        imageCaption: fullCaption,
        imageSourceUrl: next.sourceUrl,
        imageSourceTitle: next.sourceTitle,
        imageIsManual: false,
      });
    }
  };

  const handleSectionAssist = async (
    sectionId: string,
    action: "continue" | "add-opinion" | "rewrite",
    userOpinion?: string
  ) => {
    const sec = project.sections.find((s) => s.id === sectionId);
    if (!sec) return;
    setErrorMsg(null);
    if (!isApiReady) {
      setErrorMsg(
        `段落${
          action === "continue"
            ? "续写"
            : action === "add-opinion"
            ? "加观点"
            : "换一版"
        }需要配置 API Key，请点右上角设置开启 API 模式。`
      );
      return;
    }

    setSectionBusyId(sectionId);
    try {
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "section-assist",
          action,
          targetAudience: project.targetAudience,
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          voiceRules: author.voiceRules,
          articleTitle: project.activeTitle,
          sectionHeading: sec.heading,
          sectionContent: sec.content,
          userOpinion,
          referenceInput: project.referenceInput,
        }),
      });
      const data = (await res.json()) as { content?: string; error?: string };
      if (!res.ok || !data.content) {
        setErrorMsg(data.error || "段落 AI 处理失败");
        return;
      }
      pushUndoSnapshot(
        action === "continue"
          ? "段落续写前"
          : action === "add-opinion"
          ? "融入观点前"
          : "段落换一版前"
      );
      if (action === "continue" && sec.content.trim()) {
        updateSection(sectionId, {
          content: `${sec.content.trim()}\n\n${data.content.trim()}`,
        });
      } else {
        updateSection(sectionId, { content: data.content.trim() });
      }
      if (action === "add-opinion") {
        setOpinionSectionId(null);
        setOpinionDraft("");
      }
    } finally {
      setSectionBusyId(null);
    }
  };

  const handleRewriteParagraph = async (
    sectionId: string,
    userNote?: string,
    paragraphId?: string
  ) => {
    const sec = project.sections.find((section) => section.id === sectionId);
    if (!sec) return;
    if (!isApiReady) {
      setSectionPasteId(sectionId);
      setSectionPaste("");
      return;
    }
    const paragraph =
      sec.paragraphs?.find((item) => item.id === paragraphId) || sec.paragraphs?.[0];
    setSectionBusyId(sectionId);
    try {
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "rewrite-paragraph",
          targetAudience: project.targetAudience,
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          voiceRules: author.voiceRules,
          articleTitle: project.activeTitle,
          sectionHeading: sec.heading,
          paragraphId: paragraph?.id || `${sectionId}-1`,
          paragraphText: paragraph?.text || sec.content,
          paragraphGloss: project.targetAudience === "en" ? paragraph?.zhGloss || sec.zhGloss : undefined,
          userNote,
          sourcesJson: JSON.stringify(project.firstReplyLinks ?? []),
          articleContext: project.sections.map((section) => section.content).join("\n\n"),
        }),
      });
      const data = (await res.json()) as {
        paragraph?: { en?: string; text?: string; zhGloss?: string };
        error?: string;
      };
      const next = data.paragraph?.text || data.paragraph?.en;
      if (!res.ok || !next) {
        setErrorMsg(data.error || "这一段没有改成");
        return;
      }
      pushUndoSnapshot("重写本段前");
      const english = project.targetAudience === "en";
      const current = sec.paragraphs?.length
        ? sec.paragraphs
        : [{ id: paragraph?.id || `${sectionId}-1`, text: sec.content, zhGloss: sec.zhGloss }];
      const targetId = paragraph?.id || current[0].id;
      const paragraphs = current.map((item) =>
        item.id === targetId
          ? {
              ...item,
              text: next.trim(),
              zhGloss: english ? data.paragraph?.zhGloss : undefined,
            }
          : item
      );
      updateSection(sectionId, {
        content: paragraphs.map((item) => item.text).join("\n\n"),
        zhGloss: english
          ? paragraphs.map((item) => item.zhGloss).filter(Boolean).join("\n") || undefined
          : undefined,
        paragraphs,
      });
    } finally {
      setSectionBusyId(null);
    }
  };

  const applySectionReplacement = (sectionId: string, raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const parsed = parseDraftFromAIResponse(trimmed);
    const next = parsed.ok
      ? parsed.draft.sections.find((section) => section.content.trim())?.content ||
        parsed.draft.intro
      : trimmed.replace(/^(段落|正文|content)\s*[:：]\s*/i, "");
    if (!next.trim()) return;
    pushUndoSnapshot("重写这一段前");
    updateSection(sectionId, { content: next.trim() });
    setSectionPasteId(null);
    setSectionPaste("");
  };

  const handleCopyPrompt = async () => {
    setShowPasteBox(true);
    try {
      await navigator.clipboard.writeText(draftPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setCopiedPrompt(false);
      setErrorMsg("浏览器没有写入剪贴板，下面的 Prompt 可以直接选中复制。");
    }
  };

  const handleParsePasted = async () => {
    setErrorMsg(null);
    const parsed = parseDraftFromAIResponse(pasteText);
    if (!parsed.ok) {
      setErrorMsg(`${parsed.reason} 原文仍留在输入框。`);
      return;
    }
    applyGeneratedDraft(parsed.draft);
    setPasteText("");
    setShowPasteBox(false);
    await finishArticleHandoff();
  };

  const handleCopyFirstReplyLinks = async () => {
    const links = (project.firstReplyLinks ?? []).join("\n");
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links);
      setCopiedLinks(true);
      setTimeout(() => setCopiedLinks(false), 2000);
    } catch {
      setCopiedLinks(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* AI Writer Action Bar */}
      <section className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-zinc-900">
              AI 深度长文写稿台（
              {isEnglishAudience
                ? `当前约 ${totalEnWords} 英文词`
                : `当前约 ${totalChars} 字`}
              ）
            </div>
            <p className="text-xs text-zinc-500">
              {isApiReady
                ? "基于全面资料生成长文与多版标题 每段支持续写 加我的观点 换一版 截图脱敏"
                : `没有 ${currentProvider.shortName} API Key。复制 Prompt 到网页版，再把全文贴回，标题、正文、结尾和封面会分开填好。当前约 ${totalChars} 字${
                    totalChars < 800 ? "，还是提纲，贴回全文后才算可发布长文。" : "。"
                  }`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleApiGenerate()}
              disabled={generating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generating
                ? "AI 正在写长文..."
                : `一键 AI 生成深度长文（${currentProvider.shortName}）`}
            </button>

            <button
              type="button"
              onClick={() => void handleAutoFindImages()}
              disabled={findingImages}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
            >
              {findingImages ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              {findingImages ? "AI 抓原文图中..." : "AI 自动配全篇原图"}
            </button>

            <button
              type="button"
              onClick={autoFillDraftFromIntel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-medium text-indigo-700 transition hover:bg-indigo-50"
            >
              <Wand2 className="h-3.5 w-3.5" />
              自动填满中文标题与初稿
            </button>

            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制 Prompt
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制给网页版 AI
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              粘贴回填
            </button>

            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={undoLastChange}
                title={`撤回到：${undoStack[undoStack.length - 1].label}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
              >
                <Undo2 className="h-3.5 w-3.5" />
                撤回（{undoStack[undoStack.length - 1].label}）
              </button>
            )}
          </div>
        </div>

        {imageNotice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
            {imageNotice}
          </div>
        )}

        {errorMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-medium text-indigo-700 underline"
            >
              打开 API 设置
            </button>
          </div>
        )}

        {showPasteBox && (
          <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-zinc-800">
                网页版 Prompt（可直接选中复制）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AI_PROVIDER_IDS.map((id) => (
                  <a
                    key={id}
                    href={providers[id].webUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-600 hover:border-indigo-300 hover:text-indigo-700"
                  >
                    打开 {providers[id].shortName}
                  </a>
                ))}
              </div>
            </div>
            <textarea
              readOnly
              rows={8}
              value={draftPrompt}
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-700 focus:outline-none"
            />
            <div className="text-xs text-zinc-500">
              把结果贴到下面。JSON，或「标题： / 备选标题： / 引言： / ## 小标题 / 结尾： / 封面标题：」都会拆开填入。
            </div>
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="粘贴 AI 生成的 JSON 或带标签的全文..."
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-900"
              >
                收起
              </button>
              <button
                type="button"
                onClick={() => void handleParsePasted()}
                className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                解析并填充全文
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Voice Lint Warning Bar */}
      {voiceWarnings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {voiceWarnings.map((w, i) => (
                <div key={i}>
                  <span className="font-semibold">{w.rule}：</span>
                  {w.detail}
                </div>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSanitizeAll}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-amber-800"
          >
            <Wand2 className="h-3.5 w-3.5" />
            一键去 AI 腔与间隔号
          </button>
        </div>
      )}

      {/* Collected Intel Reference */}
      {project.referenceInput.trim() && (
        <details className="rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-xs text-zinc-600">
          <summary className="cursor-pointer select-none font-medium text-zinc-800">
            已带入的核实出处与参考素材（点击展开 / 收起）
          </summary>
          <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap font-sans leading-relaxed text-zinc-600">
            {project.referenceInput}
          </pre>
        </details>
      )}

      {/* Title & Candidates */}
      <section className="space-y-3">
        <label className="block text-xs text-zinc-500">主标题（点击下方切换不同角度标题）</label>
        <input
          type="text"
          value={project.activeTitle}
          onChange={(e) => setActiveTitle(e.target.value)}
          placeholder="AI 生成后自动填充..."
          className="w-full border-b border-zinc-200 bg-transparent pb-3 text-xl font-semibold text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
        />

        {project.targetAudience === "en" &&
          (project.titleZhGloss || titleGlossMap[project.activeTitle.trim()]) && (
          <p className="text-xs text-zinc-500">
            中文概要（仅作者可见）：{project.titleZhGloss || titleGlossMap[project.activeTitle.trim()]}
          </p>
        )}

        {project.titleCandidates.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {project.titleCandidates.map((title, idx) => {
              const gloss = titleGlossMap[title.trim()];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveTitle(title)}
                  className={`max-w-full rounded-xl border px-3 py-1.5 text-left text-xs transition ${
                    project.activeTitle === title
                      ? "border-indigo-300 bg-indigo-50 font-medium text-indigo-700"
                      : "border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900"
                  }`}
                >
                  <div className="truncate">
                    标题 {idx + 1}：{title}
                  </div>
                  {project.targetAudience === "en" && gloss && (
                    <div className="mt-0.5 truncate text-[11px] font-normal text-zinc-500">
                      {gloss}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Intro */}
      <section className="space-y-2">
        <label htmlFor="article-intro" className="block text-xs text-zinc-500">
          开头钩子（直接戳读者或下判断 不铺垫）
        </label>
        <textarea
          id="article-intro"
          rows={3}
          value={project.intro}
          onChange={(e) => setIntro(e.target.value)}
          placeholder="第一句直接摆判断或内容..."
          className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-3 text-sm leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
        <GlossField
          enabled={project.targetAudience === "en"}
          value={project.introZhGloss || titleGlossMap[project.intro.trim().slice(0, 220)] || ""}
          onCommit={(introZhGloss) => {
            useWorkflowStore.setState((state) => ({
              project: { ...state.project, introZhGloss },
            }));
          }}
        />
      </section>

      {/* Sections with Continue / Add Opinion / Rewrite / Screenshot Redaction */}
      <section className="space-y-6 border-t border-zinc-100 pt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-800">
            正文大观点（{project.sections.length} 段）
          </h2>
          <button
            type="button"
            onClick={addSection}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 transition hover:bg-zinc-50"
          >
            <Plus className="h-3.5 w-3.5" />
            添加大观点
          </button>
        </div>

        <div className="space-y-8">
          {project.sections.map((section, idx) => {
            const isBusy = sectionBusyId === section.id;
            const showOpinionInput = opinionSectionId === section.id;
            return (
              <div
                key={section.id}
                className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-4"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-zinc-400">
                    0{idx + 1}
                  </span>
                  <input
                    type="text"
                    value={section.heading}
                    onChange={(e) =>
                      updateSection(section.id, { heading: e.target.value })
                    }
                    placeholder="观点小标题（可留空 避免整齐分点）"
                    className="flex-1 bg-transparent text-sm font-semibold text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSection(section.id, "up")}
                    aria-label={`上移章节 ${idx + 1}`}
                    title="上移一段"
                    className="rounded p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:pointer-events-none disabled:opacity-25"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === project.sections.length - 1}
                    onClick={() => moveSection(section.id, "down")}
                    aria-label={`下移章节 ${idx + 1}`}
                    title="下移一段"
                    className="rounded p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:pointer-events-none disabled:opacity-25"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSection(section.id)}
                    aria-label={`删除章节 ${idx + 1}`}
                    className="rounded p-1 text-zinc-400 transition hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {section.paragraphs && section.paragraphs.length > 0 ? (
                  <div className="space-y-3">
                    {section.paragraphs.map((paragraph) => (
                      <div key={paragraph.id} className="space-y-2 rounded-xl bg-zinc-50/60 p-3">
                        <textarea
                          rows={4}
                          value={paragraph.text}
                          onChange={(event) => {
                            const paragraphs = section.paragraphs!.map((item) =>
                              item.id === paragraph.id ? { ...item, text: event.target.value } : item
                            );
                            updateSection(section.id, {
                              paragraphs,
                              content: paragraphs.map((item) => item.text).join("\n\n"),
                            });
                          }}
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm leading-relaxed"
                        />
                        <GlossField
                          enabled={project.targetAudience === "en"}
                          value={paragraph.zhGloss || ""}
                          onCommit={(zhGloss) => {
                            const paragraphs = section.paragraphs!.map((item) =>
                              item.id === paragraph.id ? { ...item, zhGloss } : item
                            );
                            updateSection(section.id, {
                              paragraphs,
                              zhGloss: paragraphs.map((item) => item.zhGloss).filter(Boolean).join("\n"),
                            });
                          }}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleRewriteParagraph(section.id, undefined, paragraph.id)}
                            className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700"
                          >
                            重写本段
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (opinionSectionId === paragraph.id && opinionDraft.trim()) {
                                void handleRewriteParagraph(section.id, opinionDraft, paragraph.id);
                                return;
                              }
                              setOpinionSectionId(paragraph.id);
                            }}
                            className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-medium text-indigo-700"
                          >
                            按意见改本段
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {section.paragraphs && section.paragraphs.length > 0 ? null : (
                <textarea
                  rows={5}
                  value={section.content}
                  onChange={(e) =>
                    updateSection(section.id, { content: e.target.value })
                  }
                  placeholder="具体场景举例讲清机制与影响..."
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50/40 px-3.5 py-3 text-sm leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                )}
                <GlossField
                  enabled={project.targetAudience === "en"}
                  value={
                    section.zhGloss ||
                    titleGlossMap[section.content.trim().slice(0, 220)] ||
                    ""
                  }
                  onCommit={(zhGloss) => updateSection(section.id, { zhGloss })}
                />

                {(section.headingZhGloss || section.contentZhGloss) && (
                  <div className="space-y-0.5 rounded-lg border border-indigo-100 bg-indigo-50/35 px-3 py-2 text-xs text-indigo-900">
                    {section.headingZhGloss && (
                      <div className="font-medium">
                        本节主张（仅作者可见）：{section.headingZhGloss}
                      </div>
                    )}
                    {section.contentZhGloss && (
                      <p className="whitespace-pre-line text-indigo-800/90">
                        {section.contentZhGloss}
                      </p>
                    )}
                  </div>
                )}

                {/* Per-section AI & Screenshot Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void handleSectionAssist(section.id, "continue")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-indigo-600" />
                    )}
                    续写扩充
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpinionSectionId(
                        showOpinionInput ? null : section.id
                      );
                      setOpinionDraft("");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
                  >
                    <MessageSquarePlus className="h-3 w-3" />
                    加我的观点
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void handleSectionAssist(section.id, "rewrite")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 transition hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    换一版
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRewriteParagraph(section.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700"
                  >
                    重写本段
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (opinionSectionId === section.id && opinionDraft.trim()) {
                        void handleRewriteParagraph(section.id, opinionDraft);
                        return;
                      }
                      setOpinionSectionId(section.id);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-medium text-indigo-700"
                  >
                    按意见改本段
                  </button>

                  <button
                    type="button"
                    onClick={() => setScreenshotSectionId(section.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <ImageIcon className="h-3 w-3" />
                    {section.imageDataUrl ? "编辑脱敏截图" : "配图 / 脱敏"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx =
                        extractImagePlaceholders(project.sections).length + 1;
                      const marker = formatEvidencePlaceholder(
                        nextIdx,
                        section.heading
                          ? project.targetAudience === "en"
                            ? `${section.heading}: what this shows`
                            : `${section.heading} 证据图`
                          : undefined,
                        project.targetAudience
                      );
                      const base = section.content.trimEnd();
                      updateSection(section.id, {
                        content: base ? `${base}\n\n${marker}` : marker,
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-700 transition hover:border-indigo-300 hover:text-indigo-700"
                  >
                    <Plus className="h-3 w-3" />
                    插入证据图占位
                  </button>
                </div>

                {sectionPasteId === section.id && (
                  <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/40 p-2">
                    <textarea
                      rows={4}
                      value={sectionPaste}
                      onChange={(event) => setSectionPaste(event.target.value)}
                      placeholder="只贴这一段的新英文，不会覆盖其他段落"
                      className="w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => applySectionReplacement(section.id, sectionPaste)}
                      className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs text-white"
                    >
                      替换这一段
                    </button>
                  </div>
                )}

                {/* Inline My Opinion Input */}
                {showOpinionInput && (
                  <div className="flex gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-2.5">
                    <input
                      type="text"
                      value={opinionDraft}
                      onChange={(e) => setOpinionDraft(e.target.value)}
                      placeholder="写一句你的观点（如：我觉得这波真正利好的是小团队而不是大厂）..."
                      className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!opinionDraft.trim() || isBusy}
                      onClick={() =>
                        void handleSectionAssist(
                          section.id,
                          "add-opinion",
                          opinionDraft
                        )
                      }
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                    >
                      融入扩写
                    </button>
                  </div>
                )}

                {/* Attached Screenshot Thumbnail (Review & Swap) */}
                {section.imageDataUrl && (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-2.5">
                    <img
                      src={section.imageDataUrl}
                      alt={section.imageCaption || "段落真实截图"}
                      className="h-16 w-28 rounded-lg border border-zinc-200 object-cover"
                    />
                    <div className="min-w-[160px] flex-1 space-y-1">
                      <div className="text-xs font-medium text-emerald-800">
                        AI 已配图 待你审核
                      </div>
                      <input
                        type="text"
                        value={section.imageCaption ?? ""}
                        onChange={(e) =>
                          updateSection(section.id, {
                            imageCaption: e.target.value,
                          })
                        }
                        placeholder="图片说明（选填）"
                        className="w-full bg-transparent text-xs text-zinc-600 placeholder:text-zinc-400 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleSwapSectionImage(
                            section.id,
                            section.imageDataUrl
                          )
                        }
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                      >
                        换一张原图
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreenshotSectionId(section.id)}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
                      >
                        脱敏 / 红框
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSection(section.id, { imageDataUrl: undefined })
                        }
                        className="rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-200/60 hover:text-red-600"
                      >
                        移除
                      </button>
                    </div>
                  </div>
                )}

                {!section.imageDataUrl && (
                  <input
                    type="text"
                    value={section.imageCaption ?? ""}
                    onChange={(e) =>
                      updateSection(section.id, {
                        imageCaption: e.target.value,
                      })
                    }
                    placeholder="真实截图提示（截不到真实图只放首评链接）"
                    className="w-full bg-transparent px-1 text-xs text-zinc-500 placeholder:text-zinc-400 focus:text-zinc-800 focus:outline-none"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Conclusion */}
      <section className="space-y-2 border-t border-zinc-100 pt-8">
        <label htmlFor="article-cta" className="block text-xs text-zinc-500">
          结尾结论收束（不写「我打算」和评论区互动式收尾）
        </label>
        <textarea
          id="article-cta"
          rows={2}
          value={project.cta}
          onChange={(e) => setCta(e.target.value)}
          placeholder="一句冷静有力的结论收束..."
          className="w-full rounded-xl border border-zinc-200 bg-zinc-50/50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
        <GlossField
          enabled={project.targetAudience === "en"}
          value={project.ctaZhGloss || titleGlossMap[project.cta.trim().slice(0, 220)] || ""}
          onCommit={(ctaZhGloss) => {
            useWorkflowStore.setState((state) => ({
              project: { ...state.project, ctaZhGloss },
            }));
          }}
        />
      </section>

      {/* Key reference links (max 3, appended directly at the end of article body) */}
      {(project.firstReplyLinks ?? []).length > 0 && (
        <section className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-700">
              关键参考链接（最多 3 条，自动附在正文末尾）
            </span>
            <button
              type="button"
              onClick={handleCopyFirstReplyLinks}
              className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
            >
              {copiedLinks ? "已复制链接" : "复制链接"}
            </button>
          </div>
          <ul className="space-y-1.5 text-xs text-zinc-500">
            {(project.firstReplyLinks ?? []).slice(0, 3).map((link, i) => (
              <li
                key={i}
                className="flex items-center justify-between gap-2"
              >
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate hover:text-indigo-600 hover:underline"
                >
                  {link}
                </a>
                <button
                  type="button"
                  onClick={() => removeFirstReplyLink(link)}
                  aria-label="移除参考链接"
                  className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-red-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ScreenshotEditorModal
        open={Boolean(screenshotSectionId)}
        sectionTitle={activeScreenshotSection?.heading || "正文段落"}
        initialImageUrl={activeScreenshotSection?.imageDataUrl}
        onClose={() => setScreenshotSectionId(null)}
        onSave={(dataUrl, redBoxCount) => {
          if (screenshotSectionId) {
            updateSection(screenshotSectionId, {
              imageDataUrl: dataUrl,
              imageIsManual: true,
              imageSourceUrl: undefined,
              imageSourceTitle: undefined,
              redBoxCount,
            });
          }
        }}
      />
    </div>
  );
}
