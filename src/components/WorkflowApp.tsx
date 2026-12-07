"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { DraftsModal } from "@/components/DraftsModal";
import { LiveChecksModal } from "@/components/LiveChecksModal";
import { SettingsModal } from "@/components/SettingsModal";
import { StepIndicator } from "@/components/StepIndicator";
import { TopBar } from "@/components/TopBar";
import { StepDraft } from "@/components/steps/StepDraft";
import { StepExport } from "@/components/steps/StepExport";
import { StepImages } from "@/components/steps/StepImages";
import { MainPath } from "@/components/steps/MainPath";
import { useWorkflowStore } from "@/store/useWorkflowStore";
import type { WorkflowStep } from "@/types/workflow";

export function WorkflowApp() {
  const { currentStep, setStep } = useWorkflowStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [liveChecksOpen, setLiveChecksOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);

  const goPrev = () => {
    if (currentStep > 1) setStep((currentStep - 1) as WorkflowStep);
  };

  const goNext = () => {
    if (currentStep < 4) setStep((currentStep + 1) as WorkflowStep);
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-zinc-900">
      <TopBar
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenLiveChecks={() => setLiveChecksOpen(true)}
        onOpenDrafts={() => setDraftsOpen(true)}
      />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-10">
        <StepIndicator currentStep={currentStep} onStepChange={setStep} />

        <div className="flex-1">
          {currentStep === 1 && <MainPath />}
          {currentStep === 2 && (
            <StepDraft onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {currentStep === 3 && (
            <StepImages onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {currentStep === 4 && <StepExport />}
        </div>

        <footer className="flex items-center justify-between border-t border-zinc-100 pt-6">
          <button
            type="button"
            onClick={goPrev}
            disabled={currentStep === 1}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:pointer-events-none disabled:opacity-30"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            上一步
          </button>

          <button
            type="button"
            onClick={goNext}
            disabled={currentStep === 4}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:pointer-events-none disabled:opacity-30"
          >
            下一步
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </footer>
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
      <LiveChecksModal
        open={liveChecksOpen}
        onClose={() => setLiveChecksOpen(false)}
      />
      <DraftsModal open={draftsOpen} onClose={() => setDraftsOpen(false)} />
    </div>
  );
}
