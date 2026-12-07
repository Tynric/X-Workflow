import { beforeEach, describe, expect, it } from "vitest";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";

describe("Zustand stores", () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.getState().resetAllSettings();
    useWorkflowStore.getState().resetToSample();
  });

  it("switches AI collab mode and updates provider settings", () => {
    const store = useSettingsStore.getState();
    expect(store.collabMode).toBe("web");
    expect(store.activeProvider).toBe("google");

    store.setCollabMode("api");
    store.setActiveProvider("grok");
    store.updateProvider("grok", {
      apiKey: "xai-test-key-123456",
      model: "grok-3-mini",
    });

    const next = useSettingsStore.getState();
    expect(next.collabMode).toBe("api");
    expect(next.activeProvider).toBe("grok");
    expect(next.providers.grok.apiKey).toBe("xai-test-key-123456");
    expect(next.providers.grok.model).toBe("grok-3-mini");

    next.resetProvider("grok");
    expect(useSettingsStore.getState().providers.grok.apiKey).toBe("");
    expect(useSettingsStore.getState().providers.grok.model).toBe("grok-3");
  });

  it("keeps the finished title when a model also returns a short cover title", () => {
    useWorkflowStore.getState().applyGeneratedDraft({
      titleCandidates: ["The full finished title that must stay"],
      activeTitle: "The full finished title that must stay",
      intro: "The result comes first.",
      sections: [{ heading: "Claim", content: "Evidence sits next to the claim." }],
      cta: "Check the source before you switch.",
      coverTitle: "Short cover",
      coverSubtitle: "A stake, not an instruction",
    });
    const project = useWorkflowStore.getState().project;
    expect(project.activeTitle).toBe("The full finished title that must stay");
    expect(project.cover.title).toBe("The full finished title that must stay");
    expect(project.cover.title).not.toBe("Short cover");
  });

  it("manages workflow steps, sections, and blank project creation", () => {
    const wf = useWorkflowStore.getState();
    expect(wf.currentStep).toBe(1);
    const initialCount = wf.project.sections.length;

    wf.setStep(2);
    wf.addSection();
    expect(useWorkflowStore.getState().currentStep).toBe(2);
    expect(useWorkflowStore.getState().project.sections.length).toBe(
      initialCount + 1
    );

    const addedId = useWorkflowStore.getState().project.sections.at(-1)!.id;
    wf.updateSection(addedId, { heading: "新增测试章节", content: "测试正文" });
    expect(
      useWorkflowStore.getState().project.sections.find((s) => s.id === addedId)
        ?.heading
    ).toBe("新增测试章节");

    wf.removeSection(addedId);
    expect(useWorkflowStore.getState().project.sections.length).toBe(
      initialCount
    );

    wf.beginArticleFromTopic("本地模型能不能日更长文");
    const drafted = useWorkflowStore.getState();
    expect(drafted.currentStep).toBe(2);
    expect(drafted.project.topicKeyword).toBe("本地模型能不能日更长文");
    expect(drafted.project.selectedHotTopic?.title).toBe("本地模型能不能日更长文");
    expect(drafted.webPasteRequested).toBe(true);
    expect(drafted.project.activeTitle).toContain("本地模型能不能日更长文");

    wf.createBlankProject("agent-review");
    const blank = useWorkflowStore.getState().project;
    expect(blank.mode).toBe("agent-review");
    expect(blank.sections.length).toBe(3);
  });
});
