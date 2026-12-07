import { renderCoverDataUrl } from "@/lib/coverSnapshot";
import { isSourceRelevantToTopic } from "@/lib/imageExtract";
import {
  collectCitationLinks,
  isCaptionComplete,
  selectKeySourceLinks,
  runPublishChecks,
} from "@/lib/publishing";
import { validateProviderConfig } from "@/lib/providers";
import { buildDraftPrompt, selectOnTopicIntel, type GeneratedDraftPayload } from "@/lib/research";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";
import type { ArticleProject, ArticleSection, IntelItem } from "@/types/workflow";

function sourceUrlsFor(project: ArticleProject): Array<{ url: string; title?: string; primary?: boolean }> {
  const primaryUrl = project.selectedHotTopic?.url?.trim();
  if (primaryUrl && !primaryUrl.includes("news.google.com")) {
    return [
      {
        url: primaryUrl,
        title: project.selectedHotTopic?.source || "本文核心原文",
        primary: true,
      },
    ];
  }
  const topic =
    project.selectedHotTopic?.title || project.topicKeyword || project.activeTitle;
  const rawLinks = [
    ...(project.firstReplyLinks ?? []),
    ...(project.intelItems ?? [])
      .filter((item) => item.selected && item.url)
      .map((item) => item.url as string),
  ];
  return selectKeySourceLinks(rawLinks, topic, primaryUrl, 2).map((url) => ({
    url,
    title: project.intelItems?.find((item) => item.url === url)?.title || "核心出处",
  }));
}

export async function attachSourceImages(
  project: ArticleProject,
  updateSection: (id: string, patch: Partial<ArticleSection>) => void,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const topic =
    project.selectedHotTopic?.title || project.topicKeyword || project.activeTitle;
  const sourceUrls = sourceUrlsFor(project);
  if (sourceUrls.length === 0) {
    return "没有可核的原文链接，配图已留空。发布前需要手动上传。";
  }
  try {
    const res = await fetchImpl("/api/tools/find-images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        primaryUrl: project.selectedHotTopic?.url,
        sourceUrls,
        sections: project.sections.map((section) => ({
          id: section.id,
          heading: section.heading,
          content: section.content,
        })),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      message?: string;
      error?: string;
      sectionMatches?: Record<
        string,
        { dataUrl: string; caption: string; sourceUrl: string; sourceTitle: string }
      >;
    };
    if (!res.ok || !data.ok) {
      return data.error || `配图请求失败（HTTP ${res.status}），已留空。发布前需要手动上传。`;
    }
    const matches = data.sectionMatches ?? {};
    let count = 0;
    let skipped = 0;
    const topicText = `${topic} ${project.intro} ${project.sections
      .map((section) => `${section.heading} ${section.content}`)
      .join(" ")}`;
    for (const [sectionId, match] of Object.entries(matches)) {
      if (!match?.dataUrl) continue;
      const section = project.sections.find((item) => item.id === sectionId);
      const captionOk = isCaptionComplete(match.caption).ok;
      const relevant = isSourceRelevantToTopic({
        url: match.sourceUrl,
        title: `${match.sourceTitle} ${match.caption}`,
        topicContext: `${section?.heading || ""} ${section?.content || ""} ${topicText}`,
        primaryUrl: project.selectedHotTopic?.url,
      });
      if (!captionOk || !relevant) {
        skipped += 1;
        continue;
      }
      count += 1;
      updateSection(sectionId, {
        imageDataUrl: match.dataUrl,
        imageCaption: match.caption,
        imageSourceUrl: match.sourceUrl,
        imageSourceTitle: match.sourceTitle,
        imageIsManual: false,
      });
    }
    if (count === 0) {
      const why = skipped
        ? `找到 ${skipped} 张图，但图注不完整或和正文对不上，已留空。`
        : data.message || "没有对题配图，已留空。发布前需要手动上传。";
      return why;
    }
    return data.message || `已挂上 ${count} 张对题配图，请核对后再发布。`;
  } catch {
    return "配图请求失败，已留空。发布前需要手动上传。";
  }
}

export function writeCoverDataUrl(project: ArticleProject): string {
  const title = project.activeTitle.trim();
  const previous = project.cover.dataUrl;
  const dataUrl = renderCoverDataUrl({
    title,
    subtitle: project.cover.subtitle,
    badge: project.cover.badge,
  });
  if (!dataUrl) {
    return "底图已拿到，但 5:2 合成失败，未写入发布封面。请留在封面页重试，或换一套模板。";
  }
  useWorkflowStore.getState().updateCover({
    dataUrl,
    title,
    subtitle: project.cover.subtitle,
  });
  return previous && previous === dataUrl
    ? "已生成 5:2 封面，标题为成稿主标题。"
    : "已用通用模板生成 1500×600 封面，标题为成稿主标题。";
}

export async function gatherPublicIntel(
  query: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ items: IntelItem[]; notice: string }> {
  try {
    const res = await fetchImpl("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, topic: query }),
    });
    if (!res.ok) {
      return {
        items: [],
        notice: `公开检索失败（HTTP ${res.status}）。没有写入未核实的占位情报。`,
      };
    }
    const data = (await res.json()) as { items?: IntelItem[]; notice?: string };
    const items = selectOnTopicIntel(Array.isArray(data.items) ? data.items : [], query);
    return {
      items,
      notice:
        data.notice ||
        (items.length > 0
          ? `已收集 ${items.length} 条公开出处，写稿只能引用这些链接。`
          : "公开源没有对上这个选题。没有写入未核实的占位情报。"),
    };
  } catch {
    return { items: [], notice: "公开检索失败。没有写入未核实的占位情报。" };
  }
}

export async function generateLockedDraft(): Promise<{ ok: boolean; error?: string }> {
  const settings = useSettingsStore.getState();
  const provider = settings.providers[settings.activeProvider];
  if (settings.collabMode !== "api" || !validateProviderConfig(provider).valid) {
    return { ok: false, error: "未配置 API Key" };
  }
  const project = useWorkflowStore.getState().project;
  const prompt = buildDraftPrompt({ project, author: settings.author });
  try {
    const res = await fetch("/api/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: {
          id: provider.id,
          protocol: provider.protocol,
          apiKey: provider.apiKey,
          baseUrl: provider.baseUrl,
          model: provider.model,
        },
        prompt,
        voiceRules: settings.author.voiceRules,
        targetAudience: project.targetAudience,
      }),
    });
    const data = (await res.json()) as { draft?: GeneratedDraftPayload; error?: string };
    if (!res.ok || !data.draft) {
      return { ok: false, error: data.error || "AI 生成失败" };
    }
    useWorkflowStore.getState().applyGeneratedDraft(data.draft);
    await finishArticleHandoff();
    return { ok: true };
  } catch {
    return { ok: false, error: "网络请求失败" };
  }
}

export async function finishArticleHandoff(): Promise<void> {
  const store = useWorkflowStore.getState();
  store.setFirstReplyLinks(collectCitationLinks(store.project));
  const imageNotice = await attachSourceImages(
    useWorkflowStore.getState().project,
    useWorkflowStore.getState().updateSection
  );
  const coverNotice = writeCoverDataUrl(useWorkflowStore.getState().project);
  const report = runPublishChecks(useWorkflowStore.getState().project);
  const readyNote = report.ready
    ? "核查通过，可以交接给 X。仍需在 X 上自行点发布。"
    : "核查未通过，填入 X 已停用。";
  useWorkflowStore.getState().setHandoffNotice(`${imageNotice} ${coverNotice} ${readyNote}`);
  useWorkflowStore.getState().setStep(4);
}
