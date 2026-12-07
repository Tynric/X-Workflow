"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Columns3,
  Copy,
  Edit3,
  ImagePlus,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ScreenshotEditorModal } from "@/components/ScreenshotEditorModal";
import { validateProviderConfig } from "@/lib/providers";
import type { GeneratedDraftPayload } from "@/lib/research";
import {
  getImageDimensions,
  normalizedBoxesToPixels,
  renderAnnotatedScreenshot,
  type NormalizedBoxInput,
} from "@/lib/screenshotAnnotator";
import { renderHorizontalStepStrip } from "@/lib/tutorialStitch";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";
import type { TutorialStepItem } from "@/types/workflow";

interface TutorialModePanelProps {
  onOpenSettings: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("读取图片失败"));
    };
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function TutorialModePanel({ onOpenSettings }: TutorialModePanelProps) {
  const {
    project,
    updateTutorialMeta,
    addTutorialSteps,
    updateTutorialStep,
    removeTutorialStep,
    moveTutorialStep,
    replaceTutorialStepsWithMerged,
    applyTutorialDraft,
  } = useWorkflowStore();

  const { collabMode, activeProvider, providers, author } = useSettingsStore();
  const currentProvider = providers[activeProvider];
  const isApiReady =
    collabMode === "api" && validateProviderConfig(currentProvider).valid;

  const steps = project.tutorialSteps ?? [];

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [batchAnnotating, setBatchAnnotating] = useState(false);
  const [stitching, setStitching] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [copiedMuse, setCopiedMuse] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const editingStep = steps.find((s) => s.id === editingStepId) ?? null;

  const ingestImageFiles = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) =>
      f.type.startsWith("image/")
    );
    if (imageFiles.length === 0) return;

    const newItems: TutorialStepItem[] = [];
    for (let i = 0; i < imageFiles.length; i++) {
      try {
        const dataUrl = await readFileAsDataUrl(imageFiles[i]);
        newItems.push({
          id: `tut-step-${Date.now()}-${i}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          rawDataUrl: dataUrl,
          note: "",
          boxes: [],
        });
      } catch {
        // skip unreadable image
      }
    }
    if (newItems.length > 0) {
      addTutorialSteps(newItems);
      setNotice(`已添加 ${newItems.length} 张实测截图，可点「AI 自动脱敏 & 标红框」或勾选 2–4 张横向拼图`);
    }
  };

  // Allow Cmd+V / Ctrl+V direct screenshot paste anywhere on the tutorial panel
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void ingestImageFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const toggleSelectForMerge = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 4
        ? prev
        : [...prev, id]
    );
  };

  const analyzeOneStep = async (step: TutorialStepItem): Promise<boolean> => {
    setBusyStepId(step.id);
    try {
      const res = await fetch("/api/ai/analyze-screenshot", {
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
          imageDataUrl: step.rawDataUrl,
          stepNote: step.note,
          topic: project.topicKeyword,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        stepSummary?: string;
        redactBoxes?: NormalizedBoxInput[];
        clickBoxes?: NormalizedBoxInput[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setNotice(data.error || "AI 截图分析失败");
        return false;
      }

      const dims = await getImageDimensions(step.rawDataUrl);
      const pixelBoxes = normalizedBoxesToPixels(
        data.redactBoxes ?? [],
        data.clickBoxes ?? [],
        dims.width,
        dims.height
      );
      const rendered = await renderAnnotatedScreenshot(
        step.rawDataUrl,
        pixelBoxes
      );
      updateTutorialStep(step.id, {
        boxes: pixelBoxes,
        annotatedDataUrl: rendered.dataUrl,
        note: step.note.trim() || data.stepSummary || "",
      });
      return true;
    } catch {
      setNotice("AI 分析截图请求失败，请检查网络与 API 配置");
      return false;
    } finally {
      setBusyStepId(null);
    }
  };

  const handleBatchAiAnnotate = async () => {
    setNotice(null);
    if (!isApiReady) {
      setNotice(
        `自动脱敏与标红框需要配置多模态 API（推荐 Google Gemini），请先点右上角开启 API 模式。`
      );
      onOpenSettings();
      return;
    }
    if (steps.length === 0) {
      setNotice("请先拖入或粘贴实测截图");
      return;
    }
    setBatchAnnotating(true);
    let okCount = 0;
    for (const step of steps) {
      if (step.isMergedStrip) continue;
      const ok = await analyzeOneStep(step);
      if (ok) okCount += 1;
    }
    setBatchAnnotating(false);
    setNotice(
      `已完成 ${okCount} 张截图的 AI 自动脱敏与红框标注，点任意图片可打开微调`
    );
  };

  const handleStitchSelected = async () => {
    if (selectedIds.length < 2) {
      setNotice("请先勾选 2 到 4 张要合并的步骤截图");
      return;
    }
    setStitching(true);
    setNotice(null);
    try {
      const pickedSteps = steps
        .map((s, idx) => ({ step: s, num: idx + 1 }))
        .filter((x) => selectedIds.includes(x.step.id))
        .slice(0, 4);

      const mergedDataUrl = await renderHorizontalStepStrip(
        pickedSteps.map((x, i) => ({
          dataUrl: x.step.annotatedDataUrl || x.step.rawDataUrl,
          label: x.step.note || `步骤 ${i + 1}`,
          stepNumber: i + 1,
        }))
      );

      const mergedNote = pickedSteps
        .map((x, i) => `${i + 1}. ${x.step.note || `步骤 ${x.num}`}`)
        .join(" → ");

      const mergedItem: TutorialStepItem = {
        id: `tut-merged-${Date.now()}`,
        rawDataUrl: mergedDataUrl,
        annotatedDataUrl: mergedDataUrl,
        note: mergedNote,
        boxes: [],
        isMergedStrip: true,
      };

      replaceTutorialStepsWithMerged(
        pickedSteps.map((x) => x.step.id),
        mergedItem
      );
      setSelectedIds([]);
      setNotice(
        `已将 ${pickedSteps.length} 张步骤图横向拼成 1 张带过程指示的流程长图，上传 X 更省事`
      );
    } catch {
      setNotice("横向拼图失败，请重试");
    } finally {
      setStitching(false);
    }
  };

  const handleGenerateTutorialDraft = async () => {
    setNotice(null);
    if (!project.topicKeyword.trim() && steps.length === 0) {
      setNotice("请至少填写教程主题或上传实测截图");
      return;
    }

    const stepImages = steps.map((s, idx) => ({
      dataUrl: s.annotatedDataUrl || s.rawDataUrl,
      caption: s.note || `步骤 ${idx + 1} 实测截图`,
    }));

    if (!isApiReady) {
      // Offline / zero-API structured scaffold so user can immediately write with attached screenshots
      const topic = project.topicKeyword.trim() || "保姆级实操教程";
      const scaffold: GeneratedDraftPayload = {
        titleCandidates: [
          `${topic}：我亲自实测了一遍，完整步骤和避坑清单`,
          `别再花冤枉钱，${topic} 保姆级流程实测`,
          `实测跑通 ${topic}，这几个关键步骤最容易翻车`,
        ],
        activeTitle: `${topic}：我亲自实测了一遍，完整步骤和避坑清单`,
        intro: `今天亲自从头到尾跑了一遍「${topic}」，把每一步实测截图脱敏标好红框整理在这里，按顺序照着点就能跑通。`,
        sections:
          steps.length > 0
            ? steps.map((s, i) => ({
                heading: s.note || `第 ${i + 1} 步：关键操作`,
                content: `照着下方截图里的红框位置操作即可。${
                  s.note ? `这一步的核心是：${s.note}。` : ""
                }${project.tutorialNotes ? `\n\n避坑提示：${project.tutorialNotes}` : ""}`,
                imageCaption: s.note || `步骤 ${i + 1} 实测截图`,
              }))
            : [
                {
                  heading: "前置准备",
                  content: "列出账号、网络与工具准备。",
                },
                {
                  heading: "核心实操步骤",
                  content: "按顺序写出每一步具体点击路径。",
                },
              ],
        cta: "整套流程亲测有效，最容易卡壳的地方已经在上面标出来，照着核对一遍基本一次过。",
        coverTitle: topic.slice(0, 14),
        coverSubtitle: "亲测跑通 全流程红框图解",
      };
      applyTutorialDraft(scaffold, stepImages);
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch("/api/ai/tutorial-draft", {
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
          topic: project.topicKeyword,
          tutorialNotes: project.tutorialNotes,
          sourceLinks: project.tutorialSourceLinks,
          voiceRules: author.voiceRules,
          targetAudience: project.targetAudience,
          steps: steps.map((s, idx) => ({
            stepNumber: idx + 1,
            note: s.note,
            isMergedStrip: s.isMergedStrip,
            imageDataUrl: s.annotatedDataUrl || s.rawDataUrl,
          })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        draft?: GeneratedDraftPayload;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setNotice(data.error || "AI 整理教程失败，请重试");
        return;
      }
      applyTutorialDraft(data.draft, stepImages);
    } catch {
      setNotice("请求 AI 整理教程失败，请检查网络");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyForMuse = async () => {
    const prompt = [
      `【给 Muse 网页版 / 浏览器插件的实操教程协作任务】`,
      `主题：${project.topicKeyword || "未填写"}`,
      project.tutorialNotes ? `亲测避坑备注：${project.tutorialNotes}` : "",
      project.tutorialSourceLinks
        ? `关键链接：${project.tutorialSourceLinks}`
        : "",
      "",
      `步骤清单（共 ${steps.length} 张图）：`,
      ...steps.map(
        (s, i) =>
          `${i + 1}. ${s.isMergedStrip ? "[多步横向流程长图] " : ""}${
            s.note || "待补充操作说明"
          }`
      ),
      "",
      `请帮我：`,
      `1. 如果需要重绘或优化其中某张教程流程图，请按极简白底 + 清晰步骤箭头风格出图（我会直接 Cmd+V 贴回 X-Workflow）。`,
      `2. 按「开头直接给结果账本 -> 前置准备 -> 分步保姆级实操 -> 避坑总结」整理成适合 X Articles 的干货长文（禁用间隔号「·」和 AI 腔）。`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedMuse(true);
      setTimeout(() => setCopiedMuse(false), 2200);
    } catch {
      setCopiedMuse(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Tutorial Brief */}
      <section className="space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700">
            教程 / 白嫖攻略主题
          </label>
          <input
            type="text"
            value={project.topicKeyword}
            onChange={(e) =>
              updateTutorialMeta({ topicKeyword: e.target.value })
            }
            placeholder="例如：Google 学生优惠 30 块用上 Claude / Cursor + MCP 保姆级配置"
            className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="block text-xs text-zinc-500">
              亲测踩坑备注（选填）
            </label>
            <textarea
              rows={2}
              value={project.tutorialNotes ?? ""}
              onChange={(e) =>
                updateTutorialMeta({ tutorialNotes: e.target.value })
              }
              placeholder="比如：必须开美区节点、虚拟卡亲测能过、实测省了 140 块..."
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs text-zinc-500">
              关键官网 / 原帖链接（最多 3 条，自动附正文末尾）
            </label>
            <textarea
              rows={2}
              value={project.tutorialSourceLinks ?? ""}
              onChange={(e) =>
                updateTutorialMeta({ tutorialSourceLinks: e.target.value })
              }
              placeholder="每行粘贴一个关键网址..."
              className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Batch Screenshot Wall + Horizontal 5:2 Stitcher */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              实测步骤截图（{steps.length} 张 · 支持直接 Cmd+V 粘贴截图）
            </h2>
            <p className="text-xs text-zinc-500">
              先批量丢进截图 → AI 自动脱敏加红框 → 勾选 2–4 张可横向拼成 1 张带「→」指示的流程长图
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50">
              <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
              批量上传截图
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  if (e.target.files) void ingestImageFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={batchAnnotating || steps.length === 0}
              onClick={() => void handleBatchAiAnnotate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
            >
              {batchAnnotating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {batchAnnotating ? "AI 脱敏标红框中..." : "AI 全部脱敏 & 标红框"}
            </button>

            <button
              type="button"
              disabled={stitching || selectedIds.length < 2}
              onClick={() => void handleStitchSelected()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              {stitching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Columns3 className="h-3.5 w-3.5" />
              )}
              横向拼成流程长图 ({selectedIds.length}/4)
            </button>
          </div>
        </div>

        {notice && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2 text-xs text-indigo-900">
            {notice}
          </div>
        )}

        {steps.length === 0 ? (
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files) void ingestImageFiles(e.dataTransfer.files);
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-zinc-200 bg-zinc-50/50 px-6 py-12 text-center transition hover:border-indigo-300 hover:bg-indigo-50/20"
          >
            <ImagePlus className="h-7 w-7 text-zinc-400" />
            <div className="text-sm font-medium text-zinc-700">
              拖入多张实测截图，或直接按 Cmd+V 粘贴
            </div>
            <p className="text-xs text-zinc-500">
              AI 会自动帮你把邮箱/账号/卡号打码脱敏、画上点击红框，还能把连续几步横向拼成一张长图
            </p>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                if (e.target.files) void ingestImageFiles(e.target.files);
                e.target.value = "";
              }}
              className="hidden"
            />
          </label>
        ) : (
          <div className="space-y-3">
            {steps.map((step, idx) => {
              const isSelected = selectedIds.includes(step.id);
              const isBusy = busyStepId === step.id;
              const previewUrl = step.annotatedDataUrl || step.rawDataUrl;
              const redactCount = step.boxes.filter(
                (b) => b.tool === "redact"
              ).length;
              const redCount = step.boxes.filter(
                (b) => b.tool === "redbox"
              ).length;

              return (
                <div
                  key={step.id}
                  className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 transition ${
                    isSelected
                      ? "border-indigo-400 bg-indigo-50/30"
                      : "border-zinc-200 bg-white"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelectForMerge(step.id)}
                    aria-label={`勾选步骤 ${idx + 1} 用于横向拼图`}
                    className="h-4 w-4 accent-indigo-600"
                  />

                  <button
                    type="button"
                    onClick={() => setEditingStepId(step.id)}
                    className="group relative h-20 w-36 shrink-0 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50"
                  >
                    <img
                      src={previewUrl}
                      alt={step.note || `步骤 ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition group-hover:opacity-100">
                      微调
                    </span>
                  </button>

                  <div className="min-w-[200px] flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                        图 {idx + 1}
                      </span>
                      {step.isMergedStrip && (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                          横向流程长图
                        </span>
                      )}
                      {(redactCount > 0 || redCount > 0) && (
                        <span className="text-[11px] text-emerald-700">
                          已脱敏 {redactCount} 处 · 红框 {redCount} 个
                        </span>
                      )}
                    </div>

                    <input
                      type="text"
                      value={step.note}
                      onChange={(e) =>
                        updateTutorialStep(step.id, { note: e.target.value })
                      }
                      placeholder="一句话备注这一步点哪里（可留空，AI 看图也能自动写）"
                      className="w-full rounded-lg border border-zinc-200 bg-zinc-50/50 px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {!step.isMergedStrip && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          if (!isApiReady) {
                            setNotice("请先配置 API Key 后使用 AI 自动脱敏与红框");
                            onOpenSettings();
                            return;
                          }
                          void analyzeOneStep(step);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        AI 脱敏红框
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingStepId(step.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50"
                    >
                      <Edit3 className="h-3 w-3" />
                      微调
                    </button>

                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveTutorialStep(step.id, "up")}
                      aria-label={`上移步骤 ${idx + 1}`}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === steps.length - 1}
                      onClick={() => moveTutorialStep(step.id, "down")}
                      aria-label={`下移步骤 ${idx + 1}`}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds((prev) =>
                          prev.filter((x) => x !== step.id)
                        );
                        removeTutorialStep(step.id);
                      }}
                      aria-label={`删除步骤 ${idx + 1}`}
                      className="rounded p-1 text-zinc-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Action Bar: Generate Full Tutorial or Collaborate with Muse Web */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
        <button
          type="button"
          onClick={() => void handleCopyForMuse()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100"
        >
          {copiedMuse ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              已复制给 Muse 网页版（生完图可直接 Cmd+V 贴回）
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              复制给 Muse 网页版做图/协同
            </>
          )}
        </button>

        <button
          type="button"
          disabled={generating}
          onClick={() => void handleGenerateTutorialDraft()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {generating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {generating
            ? "AI 看图整理教程中..."
            : isApiReady
            ? `AI 看图生成完整保姆级教程（${currentProvider.shortName}）`
            : "带入全部截图 进入写稿"}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </section>

      <ScreenshotEditorModal
        open={Boolean(editingStep)}
        sectionTitle={editingStep?.note || "实操步骤截图"}
        initialImageUrl={editingStep?.rawDataUrl}
        initialBoxes={editingStep?.boxes}
        onClose={() => setEditingStepId(null)}
        onSave={(dataUrl, _redCount, savedBoxes) => {
          if (editingStep) {
            updateTutorialStep(editingStep.id, {
              annotatedDataUrl: dataUrl,
              boxes: savedBoxes ?? editingStep.boxes,
            });
          }
        }}
      />
    </div>
  );
}
