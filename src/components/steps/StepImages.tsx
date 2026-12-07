"use client";

import { useState } from "react";
import { ImageIcon, Loader2 } from "lucide-react";
import { autoVisualPack, type SectionVisualReport } from "@/lib/autoVisualPack";
import { StepVisual } from "@/components/steps/StepVisual";
import { useWorkflowStore } from "@/store/useWorkflowStore";

interface StepImagesProps {
  onOpenSettings: () => void;
}

export function StepImages({ onOpenSettings }: StepImagesProps) {
  const { project, setHandoffNotice, setStep } = useWorkflowStore();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reports, setReports] = useState<SectionVisualReport[]>([]);

  const generate = async () => {
    setBusy(true);
    const result = await autoVisualPack();
    setNotice(result.summary);
    setReports(result.reports);
    setHandoffNotice(result.summary);
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-zinc-900">一键生图</h2>
        <p className="text-xs text-zinc-500">
          只挂和正文对得上、图注完整的图。对不上就留空，并说明原因。
        </p>
      </div>
      <button
        type="button"
        onClick={() => void generate()}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
        一键生图
      </button>
      {notice && (
        <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700">
          {notice}
        </p>
      )}
      <ul className="space-y-2 text-xs text-zinc-600">
        {(reports.length > 0 ? reports : project.sections.map((section) => ({
          sectionId: section.id,
          heading: section.heading,
          status: section.imageDataUrl ? "attached" as const : "empty" as const,
          reason: section.imageDataUrl
            ? section.imageCaption || ""
            : "已留空。没有对题且图注完整的图，不会拿别的图凑。",
        }))).map((item) => (
          <li key={item.sectionId} className="rounded-lg border border-zinc-200 px-3 py-2">
            <span className="font-medium text-zinc-800">{item.heading || "未命名小节"}</span>
            <span> · {item.status === "empty" ? item.reason : `已配图：${item.reason}`}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => setStep(4)}
        className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white"
      >
        去发布
      </button>
      <details className="rounded-xl border border-zinc-200 px-4 py-3 text-xs">
        <summary className="cursor-pointer font-medium text-zinc-800">微调封面</summary>
        <div className="pt-4">
          <StepVisual onOpenSettings={onOpenSettings} />
        </div>
      </details>
    </div>
  );
}
