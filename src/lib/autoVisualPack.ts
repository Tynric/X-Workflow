import { attachSourceImages, writeCoverDataUrl } from "@/lib/articleHandoff";
import { countArticleChars, buildCompleteCaption, isCaptionSemanticallyComplete } from "@/lib/publishing";
import { validateProviderConfig } from "@/lib/providers";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";
import type { ArticleSection } from "@/types/workflow";

export interface SectionVisualReport {
  sectionId: string;
  heading: string;
  status: "kept" | "attached" | "empty";
  reason: string;
}

export interface VisualPackResult {
  ok: boolean;
  summary: string;
  reports: SectionVisualReport[];
}

const PLACEHOLDER_CAPTION = /请填写说明|证据图\s*\d+|建议配|建议截取|^原文配图/;

function claimFrom(section: ArticleSection): string {
  return section.heading.trim() || section.content.trim().split(/[。！？.!?]/)[0] || "";
}

export async function autoVisualPack(
  fetchImpl: typeof fetch = fetch
): Promise<VisualPackResult> {
  const store = useWorkflowStore.getState();
  const project = store.project;
  if (!project.activeTitle.trim() || countArticleChars(project) < 40) {
    return {
      ok: false,
      summary: "请先定稿主标题和正文，再一键生图。",
      reports: [],
    };
  }

  store.updateCover({ title: project.activeTitle.trim() });
  const settings = useSettingsStore.getState();
  const provider = settings.providers[settings.activeProvider];
  const apiReady =
    settings.collabMode === "api" && validateProviderConfig(provider).valid;
  let coverNotice = "未配置生图 API，已用通用模板生成 1500×600 封面，标题为成稿主标题。不必填写 API Key。";
  if (apiReady) {
    try {
      const res = await fetchImpl("/api/ai/cover-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: project.activeTitle,
          subtitle: project.cover.subtitle,
          provider: {
            id: provider.id,
            protocol: provider.protocol,
            apiKey: provider.apiKey,
            baseUrl: provider.baseUrl,
            model: provider.model,
          },
        }),
      });
      const data = (await res.json()) as { imageDataUrl?: string; error?: string };
      if (res.ok && data.imageDataUrl) {
        store.updateCover({ aiBgDataUrl: data.imageDataUrl });
        coverNotice = "已用生图底图合成 5:2 封面，标题为成稿主标题。";
      } else {
        coverNotice = `生图接口失败（${data.error || res.status}），已改用通用模板生成 5:2 封面，标题为成稿主标题。`;
      }
    } catch {
      coverNotice = "生图接口失败（网络），已改用通用模板生成 5:2 封面，标题为成稿主标题。";
    }
  }

  const composed = writeCoverDataUrl(useWorkflowStore.getState().project);
  if (composed.includes("合成失败")) coverNotice = composed;

  const current = useWorkflowStore.getState().project;
  const tutorial = current.track === "tutorial" || (current.tutorialSteps?.length ?? 0) > 0;
  const review = current.mode === "tool-review" || current.mode === "agent-review";
  let imageNotice = "";
  if (!tutorial && !review) {
    imageNotice = await attachSourceImages(
      useWorkflowStore.getState().project,
      useWorkflowStore.getState().updateSection,
      fetchImpl
    );
  }

  const reports: SectionVisualReport[] = [];
  const after = useWorkflowStore.getState().project;
  for (const section of after.sections) {
    const claim = claimFrom(section);
    if (section.imageDataUrl) {
      const built = buildCompleteCaption({
        audience: after.targetAudience,
        what:
          section.imageSourceTitle ||
          (after.targetAudience === "en"
            ? section.imageIsManual
              ? "a screenshot of the working screen"
              : "the figure in the source"
            : section.imageIsManual
              ? "操作界面截图"
              : "原文中的配图"),
        claim,
        sourceTitle: section.imageSourceTitle,
        manual: Boolean(section.imageIsManual) || tutorial,
      });
      const caption = isCaptionSemanticallyComplete(section.imageCaption).ok
        ? section.imageCaption
        : built;
      if (caption) {
        if (caption !== section.imageCaption) {
          store.updateSection(section.id, { imageCaption: caption });
        }
        reports.push({
          sectionId: section.id,
          heading: section.heading,
          status: section.imageIsManual ? "kept" : "attached",
          reason: caption,
        });
        continue;
      }
      if (!section.imageIsManual) {
        store.updateSection(section.id, {
          imageDataUrl: undefined,
          imageCaption: "",
          imageSourceUrl: undefined,
          imageSourceTitle: undefined,
        });
      }
      reports.push({
        sectionId: section.id,
        heading: section.heading,
        status: "empty",
        reason: `「${section.heading || "这一节"}」自动图注不完整，已改为留空，避免把占位说明发出去。`,
      });
      continue;
    }
    if (section.imageCaption && PLACEHOLDER_CAPTION.test(section.imageCaption)) {
      store.updateSection(section.id, { imageCaption: "" });
    }
    const reason = tutorial
      ? "教程轨还没有实测截图，未用新闻图或 AI 图代替。"
      : imageNotice || `未在原文中找到能直接解释「${section.heading || claim || "这一判断"}」的图，该节已留空。`;
    reports.push({
      sectionId: section.id,
      heading: section.heading,
      status: "empty",
      reason,
    });
  }

  const attached = reports.filter((item) => item.status !== "empty").length;
  const summary = [
    coverNotice,
    attached > 0
      ? `正文 ${attached} 张对题配图。`
      : `正文 0 张对题配图，${reports.length} 节留空。长文可以不配正文图，不会用装饰图充数。`,
    imageNotice,
  ]
    .filter(Boolean)
    .join(" ");

  return { ok: true, summary, reports };
}
