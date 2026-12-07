import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { idbStorage } from "@/lib/idbStorage";
import { selectKeySourceLinks } from "@/lib/publishing";
import {
  buildAngleOptions,
  buildAutoFilledDraft,
  buildDefaultFormatSuggestions,
  buildQueryTopic,
  clipTopicLabel,
  alignDraftSources,
  compileIntelToReference,
  getDefaultHotTopics,
  stripAuthorGloss,
  preferChineseTopicLabel,
  type GeneratedDraftPayload,
} from "@/lib/research";
import {
  convertToSimplified,
  convertToTraditional,
  type TargetAudience,
} from "@/lib/scriptConvert";
import { createSampleProject, defaultSectionsForAudience, getContentModeMeta } from "@/lib/templates";
import type {
  AngleOption,
  ArticleProject,
  ArticleSection,
  BodyImageItem,
  ContentMode,
  CoverConfig,
  FormatSuggestion,
  HotTopic,
  IntelItem,
  TopicStage,
  TutorialStepItem,
  WorkflowStep,
  WorkflowTrack,
} from "@/types/workflow";

export interface UndoEntry {
  label: string;
  snapshot: ArticleProject;
}

export interface WorkflowState {
  currentStep: WorkflowStep;
  project: ArticleProject;
  drafts: ArticleProject[];
  undoStack: UndoEntry[];
  webPasteRequested: boolean;
  pendingApiGenerate: boolean;
  handoffNotice: string | null;
  setWebPasteRequested: (requested: boolean) => void;
  setPendingApiGenerate: (pending: boolean) => void;
  setHandoffNotice: (notice: string | null) => void;
  beginArticleFromTopic: (
    title: string,
    options?: { requestWebPaste?: boolean }
  ) => void;
  setStep: (step: WorkflowStep) => void;
  setTrack: (track: WorkflowTrack) => void;
  updateTutorialMeta: (patch: {
    topicKeyword?: string;
    tutorialNotes?: string;
    tutorialSourceLinks?: string;
  }) => void;
  addTutorialSteps: (steps: TutorialStepItem[]) => void;
  updateTutorialStep: (id: string, patch: Partial<TutorialStepItem>) => void;
  removeTutorialStep: (id: string) => void;
  moveTutorialStep: (id: string, direction: "up" | "down") => void;
  replaceTutorialStepsWithMerged: (
    idsToReplace: string[],
    mergedStep: TutorialStepItem
  ) => void;
  applyTutorialDraft: (
    payload: GeneratedDraftPayload,
    stepImages: Array<{ dataUrl: string; caption: string }>
  ) => void;
  setTargetAudience: (audience: TargetAudience) => void;
  convertProjectScript: (target: "zh-CN" | "zh-TW") => void;
  setTopicStage: (stage: TopicStage) => void;
  setSearchQuery: (query: string) => void;
  setHotTopics: (topics: HotTopic[]) => void;
  updateHotTopicSummaries: (
    summaries: Array<{ id: string; zhSummary: string; recommendScore: number }>
  ) => void;
  setAngleAndFormatSuggestions: (
    angles: AngleOption[],
    formats?: FormatSuggestion[]
  ) => void;
  pickHotTopic: (topic: HotTopic) => void;
  pickAngle: (angle: string) => void;
  pickFormat: (mode: ContentMode) => void;
  setIntelItems: (items: IntelItem[]) => void;
  toggleIntelItem: (id: string) => void;
  addManualIntel: (title: string, snippet: string, url?: string) => void;
  commitIntelAndStartDraft: () => void;
  autoFillDraftFromIntel: () => void;
  applyGeneratedDraft: (payload: GeneratedDraftPayload) => void;
  applyLocalizedVersion: (
    targetLanguage: TargetAudience,
    payload: GeneratedDraftPayload & { coverBadge?: string; coverPills?: string }
  ) => void;
  setMode: (mode: ContentMode) => void;
  updateBrief: (
    patch: Partial<
      Pick<ArticleProject, "topicKeyword" | "referenceInput" | "angleInput">
    >
  ) => void;
  selectTopic: (topicId: string) => void;
  setActiveTitle: (title: string) => void;
  setIntro: (intro: string) => void;
  setCta: (cta: string) => void;
  setFirstReplyLinks: (links: string[]) => void;
  removeFirstReplyLink: (url: string) => void;
  setBodyImages: (images: BodyImageItem[]) => void;
  removeBodyImage: (id: string) => void;
  addSection: () => void;
  updateSection: (id: string, patch: Partial<ArticleSection>) => void;
  removeSection: (id: string) => void;
  moveSection: (id: string, direction: "up" | "down") => void;
  updateCover: (patch: Partial<CoverConfig>) => void;
  pushUndoSnapshot: (label: string) => void;
  undoLastChange: () => void;
  saveCurrentToDrafts: () => void;
  switchDraft: (draftId: string) => void;
  createNewDraft: (mode?: ContentMode) => void;
  duplicateDraft: (draftId: string) => void;
  deleteDraft: (draftId: string) => void;
  resetToSample: () => void;
  createBlankProject: (mode: ContentMode) => void;
}

let sectionSeq = 0;

function makeSectionId(prefix: string, idx: number): string {
  sectionSeq += 1;
  return `${prefix}-${idx + 1}-${Date.now()}-${sectionSeq}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function cloneProject(project: ArticleProject): ArticleProject {
  return {
    ...project,
    hotTopics: project.hotTopics ? [...project.hotTopics] : [],
    angleOptions: project.angleOptions ? [...project.angleOptions] : [],
    formatSuggestions: project.formatSuggestions
      ? [...project.formatSuggestions]
      : [],
    intelItems: project.intelItems ? project.intelItems.map((i) => ({ ...i })) : [],
    topicCandidates: project.topicCandidates
      ? project.topicCandidates.map((t) => ({ ...t }))
      : [],
    titleCandidates: [...project.titleCandidates],
    sections: project.sections.map((s) => ({ ...s })),
    tutorialSteps: project.tutorialSteps
      ? project.tutorialSteps.map((st) => ({
          ...st,
          boxes: st.boxes.map((b) => ({ ...b })),
        }))
      : [],
    firstReplyLinks: [...(project.firstReplyLinks ?? [])],
    bodyImages: project.bodyImages
      ? project.bodyImages.map((img) => ({ ...img }))
      : [],
    cover: { ...project.cover },
  };
}

function upsertDraftList(
  drafts: ArticleProject[],
  proj: ArticleProject
): ArticleProject[] {
  const stamped = { ...cloneProject(proj), updatedAt: nowIso() };
  const rest = drafts.filter((d) => d.id !== stamped.id);
  return [stamped, ...rest].slice(0, 30);
}

function pushUndo(
  stack: UndoEntry[],
  label: string,
  project: ArticleProject
): UndoEntry[] {
  return [...stack.slice(-9), { label, snapshot: cloneProject(project) }];
}

function buildBlankProject(mode: ContentMode): ArticleProject {
  const meta = getContentModeMeta(mode);
  return {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode,
    targetAudience: "zh-CN",
    topicStage: "search",
    searchQuery: "",
    hotTopics: getDefaultHotTopics(),
    selectedHotTopic: null,
    angleOptions: [],
    formatSuggestions: buildDefaultFormatSuggestions(""),
    selectedAngle: "",
    intelItems: [],
    topicKeyword: "",
    referenceInput: "",
    angleInput: "",
    topicCandidates: [],
    selectedTopicId: null,
    titleCandidates: [],
    activeTitle: "",
    intro: "",
    sections: meta.defaultSections.map((s, idx) => ({
      id: `sec-${idx + 1}`,
      heading: s.heading,
      content: "",
    })),
    cta: "",
    firstReplyLinks: [],
    cover: {
      title: "",
      subtitle: "",
      badge: "X-WORKFLOW",
      theme: "minimal-light",
      layout: "left-editorial",
      font: "sans",
    },
    updatedAt: nowIso(),
  };
}

export const useWorkflowStore = create<WorkflowState>()(
  persist(
    (set) => ({
      currentStep: 1,
      project: createSampleProject(),
      drafts: [],
      undoStack: [],
      webPasteRequested: false,
      pendingApiGenerate: false,
      handoffNotice: null,

      setWebPasteRequested: (webPasteRequested) => set({ webPasteRequested }),

      setPendingApiGenerate: (pendingApiGenerate) => set({ pendingApiGenerate }),

      setHandoffNotice: (handoffNotice) => set({ handoffNotice }),

      beginArticleFromTopic: (rawTitle, options) =>
        set((state) => {
          const title = rawTitle.trim();
          if (!title) return state;
          const topic = buildQueryTopic(title);
          const label = preferChineseTopicLabel(topic.title, topic.zhSummary);
          const english = state.project.targetAudience === "en";
          const angle = english
            ? `Take a clear side on "${clipTopicLabel(label, 80)}" and use only facts you can point to.`
            : `就「${clipTopicLabel(label, 36)}」直接下判断，只写能核实的事实`;
          const base: ArticleProject = {
            ...state.project,
            track: "news",
            mode: "industry-news",
            topicStage: "research",
            searchQuery: title,
            selectedHotTopic: topic,
            topicKeyword: title,
            hotTopics: [
              topic,
              ...(state.project.hotTopics ?? []).filter((item) => item.title !== title),
            ].slice(0, 18),
            angleOptions: buildAngleOptions(label),
            formatSuggestions: buildDefaultFormatSuggestions(label),
            selectedAngle: angle,
            angleInput: angle,
            intelItems: [],
            referenceInput: "",
          };
          return {
            currentStep: 2,
            webPasteRequested: options?.requestWebPaste ?? true,
            pendingApiGenerate: false,
            handoffNotice: null,
            undoStack: [],
            project: {
              ...base,
              articleStatus: "placeholder",
              titleCandidates: [title],
              activeTitle: title,
              intro: "",
              sections: english
                ? defaultSectionsForAudience("industry-news", "en").map((section, idx) => ({
                    id: makeSectionId("sec-topic", idx),
                    heading: section.heading,
                    content: "",
                  }))
                : [
                    {
                      id: makeSectionId("sec-topic", 0),
                      heading: "",
                      content: "",
                    },
                  ],
              cta: "",
              firstReplyLinks: [],
              cover: {
                ...state.project.cover,
                title,
                subtitle: "",
                dataUrl: undefined,
              },
              updatedAt: nowIso(),
            },
          };
        }),

      setStep: (currentStep) => set({ currentStep }),

      setTrack: (track) =>
        set((state) => ({
          project: {
            ...state.project,
            track,
            mode: track === "tutorial" ? "tool-review" : state.project.mode,
            updatedAt: nowIso(),
          },
        })),

      updateTutorialMeta: (patch) =>
        set((state) => ({
          project: {
            ...state.project,
            ...patch,
            updatedAt: nowIso(),
          },
        })),

      addTutorialSteps: (newSteps) =>
        set((state) => ({
          project: {
            ...state.project,
            tutorialSteps: [...(state.project.tutorialSteps ?? []), ...newSteps],
            updatedAt: nowIso(),
          },
        })),

      updateTutorialStep: (id, patch) =>
        set((state) => ({
          project: {
            ...state.project,
            tutorialSteps: (state.project.tutorialSteps ?? []).map((st) =>
              st.id === id ? { ...st, ...patch } : st
            ),
            updatedAt: nowIso(),
          },
        })),

      removeTutorialStep: (id) =>
        set((state) => ({
          project: {
            ...state.project,
            tutorialSteps: (state.project.tutorialSteps ?? []).filter(
              (st) => st.id !== id
            ),
            updatedAt: nowIso(),
          },
        })),

      moveTutorialStep: (id, direction) =>
        set((state) => {
          const list = [...(state.project.tutorialSteps ?? [])];
          const idx = list.findIndex((st) => st.id === id);
          if (idx === -1) return state;
          const targetIdx = direction === "up" ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= list.length) return state;
          const [moved] = list.splice(idx, 1);
          list.splice(targetIdx, 0, moved);
          return {
            project: {
              ...state.project,
              tutorialSteps: list,
              updatedAt: nowIso(),
            },
          };
        }),

      replaceTutorialStepsWithMerged: (idsToReplace, mergedStep) =>
        set((state) => {
          const idSet = new Set(idsToReplace);
          const list = state.project.tutorialSteps ?? [];
          const firstIdx = list.findIndex((st) => idSet.has(st.id));
          if (firstIdx === -1) {
            return {
              project: {
                ...state.project,
                tutorialSteps: [...list, mergedStep],
                updatedAt: nowIso(),
              },
            };
          }
          const next: TutorialStepItem[] = [];
          for (let i = 0; i < list.length; i++) {
            if (i === firstIdx) next.push(mergedStep);
            if (!idSet.has(list[i].id)) next.push(list[i]);
          }
          return {
            project: {
              ...state.project,
              tutorialSteps: next,
              updatedAt: nowIso(),
            },
          };
        }),

      applyTutorialDraft: (payload, stepImages) =>
        set((state) => {
          const rawLinks = (state.project.tutorialSourceLinks ?? "")
            .split(/[\s,，\n]+/)
            .filter((s) => /^https?:\/\//i.test(s));
          const mergedLinks = selectKeySourceLinks(
            [...(payload.firstReplyLinks ?? []), ...rawLinks],
            state.project.topicKeyword || payload.activeTitle,
            rawLinks[0],
            3
          );
          return {
            currentStep: 2,
            undoStack: pushUndo(state.undoStack, "生成实操教程前", state.project),
            project: {
              ...state.project,
              track: "tutorial",
              mode: "tool-review",
              titleCandidates: payload.titleCandidates,
              activeTitle: payload.activeTitle,
              intro: payload.intro,
              sections: payload.sections.map((s, idx) => ({
                id: `sec-tut-${idx + 1}-${Date.now()}`,
                heading: s.heading,
                content: s.content,
                imageDataUrl: stepImages[idx]?.dataUrl,
                imageCaption: stepImages[idx]?.caption || s.imageCaption,
              })),
              cta: payload.cta,
              firstReplyLinks: mergedLinks,
              cover: {
                ...state.project.cover,
                layout: "outline-pills",
                theme: "pure-white",
                title: payload.activeTitle,
                subtitle: payload.coverSubtitle || "",
                pills: "前置准备 实操步骤 避坑指南",
              },
              updatedAt: nowIso(),
            },
          };
        }),

      setTargetAudience: (targetAudience) =>
        set((state) => {
          const chineseHeadings = new Set(
            getContentModeMeta(state.project.mode).defaultSections.map((section) => section.heading)
          );
          const untouched = state.project.sections.every(
            (section) => !section.content.trim() && (!section.heading.trim() || chineseHeadings.has(section.heading))
          );
          const sections =
            targetAudience === "en" && untouched
              ? defaultSectionsForAudience(state.project.mode, "en").map((section, idx) => ({
                  id: state.project.sections[idx]?.id ?? makeSectionId("sec-en", idx),
                  heading: section.heading,
                  content: "",
                  zhGloss: state.project.sections[idx]?.zhGloss,
                }))
              : state.project.sections;
          return {
            project: {
              ...state.project,
              targetAudience,
              sections,
              updatedAt: nowIso(),
            },
          };
        }),

      convertProjectScript: (target) =>
        set((state) => {
          const fn =
            target === "zh-TW" ? convertToTraditional : convertToSimplified;
          return {
            undoStack: pushUndo(
              state.undoStack,
              target === "zh-TW" ? "转繁体前" : "转简体前",
              state.project
            ),
            project: {
              ...state.project,
              targetAudience: target,
              activeTitle: fn(state.project.activeTitle),
              titleCandidates: state.project.titleCandidates.map(fn),
              intro: fn(state.project.intro),
              sections: state.project.sections.map((s) => ({
                ...s,
                heading: fn(s.heading),
                content: fn(s.content),
                imageCaption: s.imageCaption ? fn(s.imageCaption) : undefined,
              })),
              cta: fn(state.project.cta),
              cover: {
                ...state.project.cover,
                title: fn(state.project.cover.title),
                subtitle: fn(state.project.cover.subtitle),
                badge: fn(state.project.cover.badge),
              },
              updatedAt: nowIso(),
            },
          };
        }),

      setTopicStage: (topicStage) =>
        set((state) => ({
          project: {
            ...state.project,
            topicStage,
            updatedAt: nowIso(),
          },
        })),

      setSearchQuery: (searchQuery) =>
        set((state) => ({
          project: {
            ...state.project,
            searchQuery,
            updatedAt: nowIso(),
          },
        })),

      setHotTopics: (hotTopics) =>
        set((state) => ({
          project: {
            ...state.project,
            hotTopics,
            updatedAt: nowIso(),
          },
        })),

      updateHotTopicSummaries: (summaries) =>
        set((state) => {
          const map = new Map(summaries.map((s) => [s.id, s]));
          const updated = (state.project.hotTopics ?? [])
            .map((t) => {
              const hit = map.get(t.id);
              if (!hit) return t;
              return {
                ...t,
                zhSummary: hit.zhSummary || t.zhSummary,
                recommendScore: hit.recommendScore || t.recommendScore,
                heat: `推荐 ${hit.recommendScore || t.recommendScore}`,
              };
            })
            .sort((a, b) => b.recommendScore - a.recommendScore);
          return {
            project: {
              ...state.project,
              hotTopics: updated,
              updatedAt: nowIso(),
            },
          };
        }),

      setAngleAndFormatSuggestions: (angles, formats) =>
        set((state) => ({
          project: {
            ...state.project,
            angleOptions: angles.length > 0 ? angles : state.project.angleOptions,
            formatSuggestions:
              formats && formats.length > 0
                ? formats
                : state.project.formatSuggestions,
            updatedAt: nowIso(),
          },
        })),

      pickHotTopic: (topic) =>
        set((state) => {
          const label = preferChineseTopicLabel(topic.title, topic.zhSummary);
          return {
            project: {
              ...state.project,
              selectedHotTopic: topic,
              topicKeyword: topic.title,
              titleZhGloss: undefined,
              introZhGloss: undefined,
              ctaZhGloss: undefined,
              angleOptions: buildAngleOptions(label),
              formatSuggestions: buildDefaultFormatSuggestions(label),
              topicStage: "angle",
              updatedAt: nowIso(),
            },
          };
        }),

      pickAngle: (angle) =>
        set((state) => ({
          project: {
            ...state.project,
            selectedAngle: angle,
            angleInput: angle,
            topicStage: "format",
            updatedAt: nowIso(),
          },
        })),

      pickFormat: (mode) =>
        set((state) => {
          const nextProj: ArticleProject = {
            ...state.project,
            mode,
            topicStage: "research",
          };
          const autoFilled = buildAutoFilledDraft(nextProj);
          return {
            project: {
              ...nextProj,
              articleStatus: "placeholder",
              titleCandidates: autoFilled.titleCandidates,
              activeTitle: autoFilled.activeTitle,
              intro: autoFilled.intro,
              sections: autoFilled.sections.map((s, idx) => ({
                id: `sec-auto-${idx + 1}`,
                heading: s.heading,
                content: s.content,
                imageCaption: s.imageCaption,
              })),
              cta: autoFilled.cta,
              firstReplyLinks: autoFilled.firstReplyLinks ?? [],
              cover: {
                ...state.project.cover,
                title: autoFilled.activeTitle,
                subtitle:
                  autoFilled.coverSubtitle || state.project.cover.subtitle,
              },
              updatedAt: nowIso(),
            },
          };
        }),

      setIntelItems: (intelItems) =>
        set((state) => ({
          project: {
            ...state.project,
            intelItems,
            updatedAt: nowIso(),
          },
        })),

      toggleIntelItem: (id) =>
        set((state) => ({
          project: {
            ...state.project,
            intelItems: state.project.intelItems.map((item) =>
              item.id === id ? { ...item, selected: !item.selected } : item
            ),
            updatedAt: nowIso(),
          },
        })),

      addManualIntel: (title, snippet, url) =>
        set((state) => ({
          project: {
            ...state.project,
            intelItems: [
              {
                id: `intel-manual-${Date.now()}`,
                source: "网页剪藏",
                title: title.trim() || "手动补充情报",
                snippet: snippet.trim(),
                url: url?.trim() || undefined,
                selected: true,
              },
              ...state.project.intelItems,
            ],
            updatedAt: nowIso(),
          },
        })),

      commitIntelAndStartDraft: () =>
        set((state) => {
          const compiled = compileIntelToReference(state.project.intelItems);
          const autoFilled = buildAutoFilledDraft(state.project);
          const topicCtx =
            state.project.selectedHotTopic?.title ||
            state.project.topicKeyword ||
            autoFilled.activeTitle;
          return {
            currentStep: 2,
            project: {
              ...state.project,
              articleStatus: "placeholder",
              referenceInput: compiled || state.project.referenceInput,
              titleCandidates: autoFilled.titleCandidates,
              activeTitle: autoFilled.activeTitle,
              intro: autoFilled.intro,
              sections: autoFilled.sections.map((s, idx) => ({
                id: makeSectionId("sec-auto", idx),
                heading: s.heading,
                content: s.content,
                imageCaption: s.imageCaption,
              })),
              cta: autoFilled.cta,
              firstReplyLinks: selectKeySourceLinks(
                autoFilled.firstReplyLinks ?? [],
                topicCtx,
                state.project.selectedHotTopic?.url,
                3
              ),
              cover: {
                ...state.project.cover,
                title: autoFilled.activeTitle,
                subtitle:
                  autoFilled.coverSubtitle || state.project.cover.subtitle,
              },
              updatedAt: nowIso(),
            },
          };
        }),

      autoFillDraftFromIntel: () =>
        set((state) => {
          const compiled = compileIntelToReference(state.project.intelItems);
          const autoFilled = buildAutoFilledDraft(state.project);
          const topicCtx =
            state.project.selectedHotTopic?.title ||
            state.project.topicKeyword ||
            autoFilled.activeTitle;
          return {
            undoStack: pushUndo(state.undoStack, "自动填初稿前", state.project),
            project: {
              ...state.project,
              articleStatus: "placeholder",
              referenceInput: compiled || state.project.referenceInput,
              titleCandidates: autoFilled.titleCandidates,
              activeTitle: autoFilled.activeTitle,
              intro: autoFilled.intro,
              sections: autoFilled.sections.map((s, idx) => ({
                id: makeSectionId("sec-auto", idx),
                heading: s.heading,
                content: s.content,
                imageCaption: s.imageCaption,
              })),
              cta: autoFilled.cta,
              firstReplyLinks: selectKeySourceLinks(
                autoFilled.firstReplyLinks ?? [],
                topicCtx,
                state.project.selectedHotTopic?.url,
                3
              ),
              cover: {
                ...state.project.cover,
                title: autoFilled.activeTitle,
                subtitle:
                  autoFilled.coverSubtitle || state.project.cover.subtitle,
              },
              updatedAt: nowIso(),
            },
          };
        }),

      applyGeneratedDraft: (payload) =>
        set((state) => {
          const compiled = compileIntelToReference(state.project.intelItems);
          const intelLinks = (state.project.intelItems ?? [])
            .filter((i) => i.selected && i.url)
            .map((i) => i.url as string);
          const brief = [compiled, ...intelLinks].filter(Boolean).join("\n");
          const aligned = alignDraftSources(payload, brief);
          const english = state.project.targetAudience === "en";
          const draft = english ? aligned : stripAuthorGloss(aligned);
          return {
            currentStep: 2,
            undoStack: pushUndo(state.undoStack, "AI 覆盖全文前", state.project),
            project: {
              ...state.project,
              articleStatus: "draft",
              referenceInput: compiled || state.project.referenceInput,
              titleCandidates: draft.titleCandidates,
              activeTitle: draft.activeTitle,
              titleZhGloss: english ? draft.titleZhGloss : undefined,
              intro: draft.intro,
              introZhGloss: english ? draft.introZhGloss : undefined,
              sections: draft.sections.map((s, idx) => ({
                id: `sec-ai-${idx + 1}-${Date.now()}`,
                heading: s.heading,
                headingZhGloss: s.headingZhGloss,
                content: s.content,
                imageCaption: s.imageCaption,
                zhGloss: english ? s.zhGloss : undefined,
                paragraphs: s.paragraphs,
              })),
              cta: draft.cta,
              ctaZhGloss: english ? draft.ctaZhGloss : undefined,
              firstReplyLinks: draft.firstReplyLinks ?? [],
              cover: {
                ...state.project.cover,
                title: draft.activeTitle,
                subtitle: draft.coverSubtitle || "",
              },
              updatedAt: nowIso(),
            },
          };
        }),

      applyLocalizedVersion: (targetLanguage, payload) =>
        set((state) => {
          const english = targetLanguage === "en";
          const prevSections = state.project.sections;
          const nextSections =
            payload.sections.length > 0
              ? payload.sections.map((s, idx) => {
                  const prev = prevSections[idx];
                  const paragraphs = (s.paragraphs ?? []).map((paragraph) => ({
                    ...paragraph,
                    zhGloss: english ? paragraph.zhGloss : undefined,
                  }));
                  return {
                    id: prev?.id || makeSectionId("sec-loc", idx),
                    heading: s.heading,
                    headingZhGloss: english ? s.headingZhGloss : undefined,
                    content: s.content,
                    zhGloss: english ? s.zhGloss : undefined,
                    paragraphs: paragraphs.length > 0 ? paragraphs : undefined,
                    imageCaption: s.imageCaption ?? prev?.imageCaption,
                    imageDataUrl: prev?.imageDataUrl,
                    imageSourceUrl: prev?.imageSourceUrl,
                    imageSourceTitle: prev?.imageSourceTitle,
                    imageIsManual: prev?.imageIsManual,
                    redBoxCount: prev?.redBoxCount,
                  };
                })
              : prevSections;

          return {
            undoStack: pushUndo(
              state.undoStack,
              targetLanguage === "en" ? "切换英文版前" : "切换中文版前",
              state.project
            ),
            project: {
              ...state.project,
              targetAudience: targetLanguage,
              titleCandidates: payload.titleCandidates.length
                ? payload.titleCandidates
                : [payload.activeTitle],
              activeTitle: payload.activeTitle,
              titleZhGloss: english ? payload.titleZhGloss : undefined,
              intro: payload.intro,
              introZhGloss: english ? payload.introZhGloss : undefined,
              sections: nextSections,
              cta: payload.cta,
              ctaZhGloss: english ? payload.ctaZhGloss : undefined,
              cover: {
                ...state.project.cover,
                title: payload.activeTitle,
                subtitle:
                  payload.coverSubtitle ?? state.project.cover.subtitle,
                badge: payload.coverBadge ?? state.project.cover.badge,
                pills:
                  payload.coverPills !== undefined
                    ? payload.coverPills
                    : state.project.cover.pills,
              },
              updatedAt: nowIso(),
            },
          };
        }),

      setMode: (mode) =>
        set((state) => ({
          project: {
            ...state.project,
            mode,
            updatedAt: nowIso(),
          },
        })),

      updateBrief: (patch) =>
        set((state) => ({
          project: {
            ...state.project,
            ...patch,
            updatedAt: nowIso(),
          },
        })),

      selectTopic: (topicId) =>
        set((state) => {
          const picked = state.project.topicCandidates.find(
            (item) => item.id === topicId
          );
          return {
            project: {
              ...state.project,
              selectedTopicId: topicId,
              activeTitle: picked ? picked.title : state.project.activeTitle,
              updatedAt: nowIso(),
            },
          };
        }),

      setActiveTitle: (activeTitle) =>
        set((state) => ({
          project: {
            ...state.project,
            articleStatus: "draft",
            activeTitle,
            cover: { ...state.project.cover, title: activeTitle },
            updatedAt: nowIso(),
          },
        })),

      setIntro: (intro) =>
        set((state) => ({
          project: {
            ...state.project,
            articleStatus: "draft",
            intro,
            updatedAt: nowIso(),
          },
        })),

      setCta: (cta) =>
        set((state) => ({
          project: {
            ...state.project,
            articleStatus: "draft",
            cta,
            updatedAt: nowIso(),
          },
        })),

      setFirstReplyLinks: (links) =>
        set((state) => ({
          project: {
            ...state.project,
            firstReplyLinks: links,
            updatedAt: nowIso(),
          },
        })),

      removeFirstReplyLink: (url) =>
        set((state) => ({
          project: {
            ...state.project,
            firstReplyLinks: (state.project.firstReplyLinks ?? []).filter(
              (l) => l !== url
            ),
            updatedAt: nowIso(),
          },
        })),

      setBodyImages: (bodyImages) =>
        set((state) => ({
          project: {
            ...state.project,
            bodyImages,
            updatedAt: nowIso(),
          },
        })),

      removeBodyImage: (id) =>
        set((state) => ({
          project: {
            ...state.project,
            bodyImages: (state.project.bodyImages ?? []).filter(
              (img) => img.id !== id
            ),
            updatedAt: nowIso(),
          },
        })),

      addSection: () =>
        set((state) => ({
          project: {
            ...state.project,
            sections: [
              ...state.project.sections,
              {
                id: makeSectionId("sec", state.project.sections.length),
                heading: `章节 ${state.project.sections.length + 1}`,
                content: "",
              },
            ],
            updatedAt: nowIso(),
          },
        })),

      updateSection: (id, patch) =>
        set((state) => ({
          project: {
            ...state.project,
            articleStatus: "draft",
            sections: state.project.sections.map((section) =>
              section.id === id ? { ...section, ...patch } : section
            ),
            updatedAt: nowIso(),
          },
        })),

      removeSection: (id) =>
        set((state) => ({
          project: {
            ...state.project,
            sections: state.project.sections.filter(
              (section) => section.id !== id
            ),
            updatedAt: nowIso(),
          },
        })),

      moveSection: (id, direction) =>
        set((state) => {
          const list = [...state.project.sections];
          const idx = list.findIndex((s) => s.id === id);
          if (idx === -1) return state;
          const targetIdx = direction === "up" ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= list.length) return state;
          const [moved] = list.splice(idx, 1);
          list.splice(targetIdx, 0, moved);
          return {
            project: {
              ...state.project,
              sections: list,
              updatedAt: nowIso(),
            },
          };
        }),

      updateCover: (patch) =>
        set((state) => ({
          project: {
            ...state.project,
            cover: {
              ...state.project.cover,
              ...patch,
            },
            updatedAt: nowIso(),
          },
        })),

      pushUndoSnapshot: (label) =>
        set((state) => ({
          undoStack: pushUndo(state.undoStack, label, state.project),
        })),

      undoLastChange: () =>
        set((state) => {
          if (state.undoStack.length === 0) return state;
          const nextStack = state.undoStack.slice(0, -1);
          const last = state.undoStack[state.undoStack.length - 1];
          return {
            undoStack: nextStack,
            project: {
              ...cloneProject(last.snapshot),
              updatedAt: nowIso(),
            },
          };
        }),

      saveCurrentToDrafts: () =>
        set((state) => ({
          drafts: upsertDraftList(state.drafts, state.project),
        })),

      switchDraft: (draftId) =>
        set((state) => {
          const target = state.drafts.find((d) => d.id === draftId);
          if (!target) return state;
          const savedDrafts = upsertDraftList(state.drafts, state.project);
          const hasDraftContent = Boolean(
            target.activeTitle.trim() || target.intro.trim()
          );
          return {
            drafts: savedDrafts,
            project: cloneProject(target),
            currentStep: hasDraftContent ? 2 : 1,
            undoStack: [],
          };
        }),

      createNewDraft: (mode = "industry-news") =>
        set((state) => {
          const savedDrafts = upsertDraftList(state.drafts, state.project);
          const blank = buildBlankProject(mode);
          return {
            drafts: [blank, ...savedDrafts].slice(0, 30),
            project: blank,
            currentStep: 1,
            undoStack: [],
          };
        }),

      duplicateDraft: (draftId) =>
        set((state) => {
          const source =
            state.project.id === draftId
              ? state.project
              : state.drafts.find((d) => d.id === draftId);
          if (!source) return state;
          const copy: ArticleProject = {
            ...cloneProject(source),
            id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            activeTitle: source.activeTitle
              ? `${source.activeTitle}（副本）`
              : "未命名草稿（副本）",
            updatedAt: nowIso(),
          };
          return {
            drafts: [copy, ...state.drafts].slice(0, 30),
          };
        }),

      deleteDraft: (draftId) =>
        set((state) => {
          const remaining = state.drafts.filter((d) => d.id !== draftId);
          if (state.project.id !== draftId) {
            return { drafts: remaining };
          }
          const fallback = remaining[0]
            ? cloneProject(remaining[0])
            : createSampleProject();
          return {
            drafts: remaining,
            project: fallback,
            undoStack: [],
          };
        }),

      resetToSample: () =>
        set({
          currentStep: 1,
          project: createSampleProject(),
          undoStack: [],
          webPasteRequested: false,
          pendingApiGenerate: false,
          handoffNotice: null,
        }),

      createBlankProject: (mode) => {
        set({
          currentStep: 1,
          project: buildBlankProject(mode),
          undoStack: [],
          webPasteRequested: false,
          pendingApiGenerate: false,
          handoffNotice: null,
        });
      },
    }),
    {
      name: "x-workflow-project-v2",
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => ({
        currentStep: state.currentStep,
        project: state.project,
        drafts: state.drafts,
      }),
    }
  )
);
