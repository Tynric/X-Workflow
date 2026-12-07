"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  FolderDown,
  Languages,
  Link2,
  Loader2,
  Puzzle,
  Undo2,
  Wand2,
} from "lucide-react";
import { parseCoverPills } from "@/lib/coverLayouts";
import { resolveBodyImages } from "@/lib/evidenceImages";
import {
  exportToDocxBlob,
  exportToMarkdown,
  exportToStandaloneHtml,
} from "@/lib/exporter";
import { validateProviderConfig } from "@/lib/providers";
import {
  formatFigureFileStem,
  formatFigureMarker,
  formatXArticleBodyOnly,
  formatXArticleHtml,
  buildXExtensionPayload,
  formatXPostBody,
  runPublishChecks,
} from "@/lib/publishing";
import { renderCoverOffscreen } from "@/lib/renderCoverOffscreen";
import type { GeneratedDraftPayload } from "@/lib/research";
import { sanitizeVoiceText } from "@/lib/styleRules";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";

export function StepExport() {
  const {
    project,
    handoffNotice,
    undoStack,
    undoLastChange,
    setActiveTitle,
    updateCover,
    setIntro,
    setCta,
    updateSection,
    applyLocalizedVersion,
  } = useWorkflowStore();
  const { author, collabMode, activeProvider, providers } = useSettingsStore();
  const currentProvider = providers[activeProvider];
  const isApiReady =
    collabMode === "api" && validateProviderConfig(currentProvider).valid;

  const [copiedTitle, setCopiedTitle] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedLinks, setCopiedLinks] = useState(false);
  const [extensionReady, setExtensionReady] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [packing, setPacking] = useState(false);
  const [localizing, setLocalizing] = useState(false);
  const [localizeNotice, setLocalizeNotice] = useState<string | null>(null);
  const [packResult, setPackResult] = useState<{
    dir?: string;
    files?: string[];
    error?: string;
  } | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "X_WORKFLOW_EXTENSION_READY") {
        setExtensionReady(true);
      }
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ type: "X_WORKFLOW_PING" }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const report = runPublishChecks(project);
  const xBody = formatXPostBody(project);
  const xBodyOnly = formatXArticleBodyOnly(project);
  const xBodyHtml = formatXArticleHtml(project);
  const markdown = exportToMarkdown(project, author.handle);
  const standaloneHtml = exportToStandaloneHtml(project, author.handle);
  const resolvedBodyImages = resolveBodyImages(project);
  const attachedImages = project.sections
    .map((s, idx) => ({
      index: idx,
      heading: s.heading,
      dataUrl: s.imageDataUrl,
    }))
    .filter((x): x is { index: number; heading: string; dataUrl: string } =>
      Boolean(x.dataUrl)
    );

  const handleAutoFix = () => {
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

  const isEnglish = project.targetAudience === "en";

  const handleAiLocalize = async (targetLanguage: "zh-CN" | "en") => {
    setLocalizeNotice(null);
    if (!isApiReady) {
      setLocalizeNotice(
        "AI 中英文切换需要配置 API Key，请先在右上角「设置」中填写 API Key"
      );
      return;
    }
    setLocalizing(true);
    try {
      const currentPills = parseCoverPills(
        project.cover.pills,
        project.cover.layout ?? "tier-verdict"
      ).join(" ");
      const res = await fetch("/api/ai/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "localize-article",
          targetLanguage,
          provider: {
            id: currentProvider.id,
            protocol: currentProvider.protocol,
            apiKey: currentProvider.apiKey,
            baseUrl: currentProvider.baseUrl,
            model: currentProvider.model,
          },
          voiceRules: author.voiceRules,
          targetAudience: targetLanguage,
          articlePayload: {
            activeTitle: project.activeTitle,
            intro: project.intro,
            sections: project.sections.map((s) => ({
              heading: s.heading,
              content: s.content,
              imageCaption: s.imageCaption,
            })),
            cta: project.cta,
            cover: {
              title: project.cover.title,
              subtitle: project.cover.subtitle,
              badge: project.cover.badge,
              pills: currentPills,
            },
          },
        }),
      });
      const data = (await res.json()) as {
        localized?: GeneratedDraftPayload & {
          coverBadge?: string;
          coverPills?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.localized) {
        setLocalizeNotice(data.error || "中英文切换失败");
        return;
      }
      applyLocalizedVersion(targetLanguage, data.localized);

      const latestCover = useWorkflowStore.getState().project.cover;
      const renderedCover = await renderCoverOffscreen(
        latestCover,
        author.handle
      );
      if (renderedCover) {
        updateCover({ dataUrl: renderedCover });
      }

      const lengthMiss = runPublishChecks(useWorkflowStore.getState().project).items.find(
        (item) =>
          !item.passed &&
          (item.id === "body-completeness" || item.id === "en-longform-words")
      );
      const switched =
        targetLanguage === "en"
          ? "已切换为英文版：标题、正文、图注与 5:2 封面图（含副标题、角标、底部小标签）已同步更新"
          : "已切换为中文版：标题、正文、图注与 5:2 封面图（含副标题、角标、底部小标签）已同步更新";
      setLocalizeNotice(
        lengthMiss
          ? `${switched} 没过目标语区的篇幅门槛：${lengthMiss.detail}`
          : switched
      );
    } finally {
      setLocalizing(false);
    }
  };

  const copyRichArticleBody = async () => {
    try {
      if (
        typeof ClipboardItem !== "undefined" &&
        navigator.clipboard?.write
      ) {
        const htmlBlob = new Blob([xBodyHtml], { type: "text/html" });
        const textBlob = new Blob([xBodyOnly], { type: "text/plain" });
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": htmlBlob,
            "text/plain": textBlob,
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(xBodyOnly);
      }
      setCopiedBody(true);
      setTimeout(() => setCopiedBody(false), 2500);
    } catch {
      try {
        await navigator.clipboard.writeText(xBodyOnly);
        setCopiedBody(true);
        setTimeout(() => setCopiedBody(false), 2500);
      } catch {
        setCopiedBody(false);
      }
    }
  };

  const handleCopyTitleOnly = async () => {
    try {
      await navigator.clipboard.writeText(project.activeTitle.trim());
      setCopiedTitle(true);
      setTimeout(() => setCopiedTitle(false), 2000);
    } catch {
      setCopiedTitle(false);
    }
  };

  const handleCopyXBody = async () => {
    await copyRichArticleBody();
  };

  const pushPayloadToExtensionAndWait = (payload: {
    title: string;
    bodyHtml: string;
    bodyPlain: string;
    coverDataUrl?: string;
    firstReplyLinks?: string[];
    bodyImages?: Array<{ filename: string; dataUrl: string; marker: string }>;
    autoFilled: false;
  }) => {
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (saved: boolean) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onSaved);
        clearTimeout(timer);
        resolve(saved);
      };
      const onSaved = (event: MessageEvent) => {
        if (event.data?.type === "X_WORKFLOW_PUSH_SAVED") {
          done(true);
        }
      };
      const timer = setTimeout(() => done(false), 500);
      window.addEventListener("message", onSaved);
      window.postMessage({ type: "X_WORKFLOW_PUSH_TO_X", payload }, "*");
    });
  };

  const handleCopyAndOpenXArticles = async () => {
    const coverDataUrl = project.cover.dataUrl || project.cover.aiBgDataUrl;
    // 1. Automatically save cover + all section images locally & open Finder so user can drag them to （图一）（图二） positions
    if (coverDataUrl || attachedImages.length > 0) {
      void handleExportLocalAssetPack();
    }
    // 2. Push structured payload to Chrome extension and wait for storage ack (with 500ms fallback) in parallel with clipboard copy
    const extensionPayload = buildXExtensionPayload(project, xBodyHtml, xBodyOnly);
    await Promise.all([
      pushPayloadToExtensionAndWait(extensionPayload),
      copyRichArticleBody(),
    ]);
    // 3. Open X Articles composer after storage write is confirmed
    window.open(
      "https://x.com/compose/articles",
      "_blank",
      "noopener,noreferrer"
    );
  };

  const handleDownloadStandaloneHtml = () => {
    const blob = new Blob([standaloneHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (project.activeTitle || "x-article")
      .replace(/[\\/:*?"<>|]/g, "")
      .slice(0, 32);
    a.href = url;
    a.download = `${safeName || "x-article"}-内嵌图片.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportLocalAssetPack = async () => {
    setPacking(true);
    setPackResult(null);
    try {
      const res = await fetch("/api/tools/export-assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: project.activeTitle,
          bodyText: xBody,
          markdownContent: markdown,
          htmlContent: standaloneHtml,
          firstReplyLinks: project.firstReplyLinks ?? [],
          coverDataUrl: project.cover.dataUrl || project.cover.aiBgDataUrl,
          sectionImages: attachedImages,
          imagesDirFiles: resolvedBodyImages.map((img) => ({
            fileName: img.fileName,
            dataUrl: img.dataUrl,
          })),
          openInFinder: true,
          targetAudience: project.targetAudience,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        exportDir?: string;
        savedFiles?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPackResult({ error: data.error || "导出本地发稿包失败" });
        return;
      }
      setPackResult({ dir: data.exportDir, files: data.savedFiles });
    } catch {
      setPackResult({ error: "导出本地发稿包请求失败" });
    } finally {
      setPacking(false);
    }
  };

  const handleCopyLinks = async () => {
    const linksText = (project.firstReplyLinks ?? []).join("\n");
    if (!linksText) return;
    try {
      await navigator.clipboard.writeText(linksText);
      setCopiedLinks(true);
      setTimeout(() => setCopiedLinks(false), 2000);
    } catch {
      setCopiedLinks(false);
    }
  };

  const handleExportDocx = async () => {
    setExporting(true);
    try {
      const blob = await exportToDocxBlob(project, author.handle);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeTitle = (project.activeTitle || "x-workflow-article")
        .replace(/[\\/:*?"<>|]/g, "")
        .slice(0, 40);
      link.href = url;
      link.download = `${safeTitle || "x-workflow-article"}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Social Publishing Pre-flight Checklist */}
      <section className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              发稿前核查（social_publishing）
            </h2>
            <p className="text-xs text-zinc-500">
              通过 {report.passedCount} / {report.totalCount} 项{" "}
              {report.ready ? "已满足发稿红线" : "存在红线项未通过"}
            </p>
          </div>
          {!report.ready && (
            <button
              type="button"
              onClick={handleAutoFix}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-amber-800"
            >
              <Wand2 className="h-3.5 w-3.5" />
              一键修复口吻问题
            </button>
          )}
        </div>

        {report.items
          .filter(
            (item) =>
              !item.passed &&
              (item.id === "body-completeness" ||
                item.id === "en-longform-words" ||
                item.id === "hollow-sections")
          )
          .map((item) => (
            <p
              key={`miss-${item.id}`}
              className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900"
            >
              没过篇幅门槛：{item.label}。{item.detail}
            </p>
          ))}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {report.items.map((item) => (
            <div
              key={item.id}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                item.passed
                  ? "border-emerald-200/80 bg-white text-zinc-700"
                  : item.severity === "error"
                  ? "border-red-200 bg-red-50/60 text-red-900"
                  : "border-amber-200 bg-amber-50/60 text-amber-900"
              }`}
            >
              {item.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    item.severity === "error"
                      ? "text-red-600"
                      : "text-amber-600"
                  }`}
                />
              )}
              <div>
                <div className="font-medium">{item.label}</div>
                <div className="text-[11px] opacity-80">{item.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Clean Two-Button AI Language Switch (CN / EN) with Synced 5:2 Cover Re-render */}
      <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Languages className="h-4 w-4 text-indigo-600" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                中 / 英文一键 AI 切换（全文 + 5:2 封面图及小字同步更新）
              </h3>
              <p className="text-xs text-zinc-500">
                点击即由 AI 同步改写标题、正文、图注与 5:2 封面主副标题、角标、底部小标签，并自动重绘封面图
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={localizing}
              onClick={() => void handleAiLocalize("zh-CN")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                !isEnglish
                  ? "bg-zinc-900 text-white hover:bg-zinc-800"
                  : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              }`}
            >
              {localizing && <Loader2 className="h-3 w-3 animate-spin" />}
              AI 切换中文版
            </button>
            <button
              type="button"
              disabled={localizing}
              onClick={() => void handleAiLocalize("en")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                isEnglish
                  ? "bg-zinc-900 text-white hover:bg-zinc-800"
                  : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              }`}
            >
              {localizing && <Loader2 className="h-3 w-3 animate-spin" />}
              AI 切换英文版
            </button>
            {undoStack.length > 0 && (
              <button
                type="button"
                disabled={localizing}
                onClick={() => {
                  undoLastChange();
                  setLocalizeNotice("已撤回上一版内容");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" />
                撤回上一版
              </button>
            )}
          </div>
        </div>

        {localizeNotice && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
            {localizeNotice}
          </div>
        )}
      </section>

      {/* One-Click Go to X Articles + Chrome Extension Auto-Fill + Rich-Text H2 Copy */}
      <section className="space-y-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              一键去 X 平台写文章（自动分标题 + H2 小标题 + 5:2 封面）
            </h3>
            <p className="mt-1 text-xs text-zinc-600">
              这一步会填入标题、正文、封面和配图。还差一步：在 X 的页面上点发布。配图如果没自动插上，需要你手动上传。
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              extensionReady
                ? "bg-emerald-100 text-emerald-800"
                : "bg-zinc-100 text-zinc-600"
            }`}
          >
            <Puzzle className="h-3 w-3" />
            {extensionReady ? "自动填稿扩展已连接" : "扩展未加载（支持手动富文本粘贴）"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopyAndOpenXArticles()}
            disabled={!report.ready}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            填入编辑器，配图可能需手动上传，需在 X 上自行点发布
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          {!report.ready && (
            <p className="w-full text-xs text-amber-800">
              发稿核查未通过，已停用填入 X。先写成完整长文后再交接。
            </p>
          )}
          {handoffNotice && (
            <p className="w-full text-xs text-zinc-600">{handoffNotice}</p>
          )}

          <button
            type="button"
            onClick={() => void handleCopyTitleOnly()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            {copiedTitle ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                已复制主标题
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                单独复制主标题
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopyXBody()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            {copiedBody ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                已复制富文本正文（含 H2）
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                复制富文本正文（含 H2）
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleExportLocalAssetPack()}
            disabled={packing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-medium text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-60"
          >
            {packing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderDown className="h-3.5 w-3.5" />
            )}
            导出全部图片并在 Finder 打开（{attachedImages.length + (project.cover.dataUrl || project.cover.aiBgDataUrl ? 1 : 0)} 张图）
          </button>
        </div>

        {/* Visual thumbnail strip of all ready images for instant download/check */}
        {(attachedImages.length > 0 ||
          project.cover.dataUrl ||
          project.cover.aiBgDataUrl) && (
          <div className="space-y-2 rounded-xl border border-zinc-200/80 bg-white p-3">
            <div className="text-[11px] font-medium text-zinc-600">
              本篇全部配图（点上方「在 Finder 打开」直接弹出文件夹拖进 X，或点单张下载到「下载」目录）
            </div>
            <div className="flex flex-wrap gap-2.5">
              {(project.cover.dataUrl || project.cover.aiBgDataUrl) && (
                <a
                  href={project.cover.dataUrl || project.cover.aiBgDataUrl}
                  download="00-封面-5比2.png"
                  className="group flex flex-col items-center gap-1 rounded-lg border border-zinc-200 p-1.5 transition hover:border-indigo-400"
                >
                  <img
                    src={project.cover.dataUrl || project.cover.aiBgDataUrl}
                    alt="00 封面 5:2"
                    className="h-12 w-24 rounded object-cover"
                  />
                  <span className="text-[10px] text-zinc-600 group-hover:text-indigo-700">
                    00 封面 5:2 ↓
                  </span>
                </a>
              )}
              {attachedImages.map((img, i) => (
                <a
                  key={img.index}
                  href={img.dataUrl}
                  download={`${formatFigureFileStem(i + 1, project.targetAudience)}.png`}
                  className="group flex flex-col items-center gap-1 rounded-lg border border-zinc-200 p-1.5 transition hover:border-indigo-400"
                >
                  <img
                    src={img.dataUrl}
                    alt={formatFigureMarker(i + 1, isEnglish)}
                    className="h-12 w-20 rounded object-cover"
                  />
                  <span className="max-w-[84px] truncate text-[10px] text-zinc-600 group-hover:text-indigo-700">
                    {formatFigureMarker(i + 1, isEnglish)} ↓
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        {!extensionReady && (
          <details className="rounded-xl border border-zinc-200/80 bg-white px-3.5 py-2.5 text-xs text-zinc-600">
            <summary className="cursor-pointer select-none font-medium text-zinc-800">
              想实现打开 X 后「自动填标题 + 自动贴正文 + 自动传 5:2 封面」？（15 秒加载本机扩展）
            </summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-zinc-500">
              <li>在 Chrome 地址栏打开 <code className="rounded bg-zinc-100 px-1 text-zinc-800">chrome://extensions</code>，打开右上角「开发者模式」。</li>
              <li>点击「加载已解压的扩展程序」，选择项目里的 <code className="rounded bg-zinc-100 px-1 text-zinc-800">X-Workflow/chrome-extension</code> 文件夹。</li>
              <li>刷新本页后上方会变为「自动填稿扩展已连接」。填入成功也要在 X 上自行点发布；配图失败时不会被记成已自动完成。</li>
            </ol>
          </details>
        )}

        {packResult?.dir && (
          <div className="space-y-1 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 text-xs text-emerald-900">
            <div className="font-medium">
              已导出本地发稿包（共 {packResult.files?.length ?? 0} 个文件）：
            </div>
            <div className="break-all font-mono text-[11px] text-zinc-600">
              {packResult.dir}
            </div>
            <div className="text-[11px] text-zinc-500">
              包含：{packResult.files?.join("  ")}
            </div>
          </div>
        )}

        {packResult?.error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {packResult.error}
          </div>
        )}
      </section>

      {/* Other Export actions */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-medium text-zinc-900">快捷复制与 Word 归档</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            主帖与首评链接分离复制 同时支持导出标准 .docx
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportLocalAssetPack()}
            disabled={packing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60"
          >
            <FolderDown className="h-3.5 w-3.5" />
            导出 .md（含 images 文件夹）
          </button>

          <button
            type="button"
            onClick={handleDownloadStandaloneHtml}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            <FileDown className="h-3.5 w-3.5" />
            导出 .html（内嵌图片）
          </button>

          <button
            type="button"
            onClick={handleCopyXBody}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            {copiedBody ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                已复制主帖
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                仅复制主帖正文
              </>
            )}
          </button>

          {(project.firstReplyLinks ?? []).length > 0 && (
            <button
              type="button"
              onClick={handleCopyLinks}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50"
            >
              {copiedLinks ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制首评
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  复制首评链接（{project.firstReplyLinks.length}）
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleExportDocx}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
          >
            <FileDown className="h-3.5 w-3.5" />
            {exporting ? "生成中..." : "导出 .docx"}
          </button>
        </div>
      </section>

      <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 font-mono text-xs leading-relaxed text-zinc-700">
        {markdown}
      </pre>
    </div>
  );
}
