import { NextResponse } from "next/server";
import { isResearchSnippetRelevant, parseRssItems } from "@/lib/research";
import { getRssSources } from "@/lib/sources";
import type { IntelItem, ProviderConfig } from "@/types/workflow";

interface HnHit {
  objectID: string;
  title?: string;
  url?: string;
  points?: number;
  num_comments?: number;
}

interface RedditChild {
  data: {
    id: string;
    title: string;
    selftext?: string;
    permalink: string;
    subreddit_name_prefixed: string;
    score: number;
    num_comments: number;
  };
}

interface ResearchBody {
  query?: string;
  topic?: string;
  angle?: string;
  models?: Array<
    Pick<ProviderConfig, "id" | "shortName" | "protocol" | "apiKey" | "baseUrl" | "model">
  >;
}

async function askModelForOppositionAndData(
  provider: NonNullable<ResearchBody["models"]>[number],
  topic: string
): Promise<IntelItem[]> {
  if (!provider.apiKey?.trim()) return [];
  const prompt = [
    `围绕「${topic}」做全面背景调研，请严格返回 JSON 数组（3 到 4 条），覆盖：1) 核心正方观点 2) 对立质疑观点 3) 关键数据或可核查事实。绝不编造链接。`,
    `格式：[{"kind":"x-pro|x-con|data","title":"一句话标题","snippet":"具体内容与依据"}]`,
  ].join("\n");

  try {
    const base = provider.baseUrl.replace(/\/$/, "");
    let raw = "";
    if (provider.protocol === "gemini") {
      const res = await fetch(
        `${base}/models/${encodeURIComponent(
          provider.model
        )}:generateContent?key=${encodeURIComponent(provider.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
          }),
          signal: AbortSignal.timeout(25000),
        }
      );
      if (!res.ok) return [];
      const d = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      raw =
        d.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ??
        "";
    } else {
      const payload: Record<string, unknown> = {
        model: provider.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
      };
      if (provider.id === "grok") {
        payload.search_parameters = { mode: "on", sources: [{ type: "x" }] };
      }
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) return [];
      const d = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      raw = d.choices?.[0]?.message?.content ?? "";
    }

    const jsonStr =
      raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ??
      raw.match(/\[[\s\S]*\]/)?.[0];
    if (!jsonStr) return [];
    const arr = JSON.parse(jsonStr) as Array<{
      kind?: string;
      title?: string;
      snippet?: string;
    }>;

    return arr.map((row, idx) => {
      const isCon = row.kind === "x-con";
      const isPro = row.kind === "x-pro";
      return {
        id: `intel-ai-${provider.id}-${Date.now()}-${idx}`,
        source: isCon ? "X 反方" : isPro ? "X 正方" : "数据资料",
        kind: isCon ? "x-con" : isPro ? "x-pro" : "data",
        title: String(row.title || `${provider.shortName} 调研要点`).replace(
          /·/g,
          " "
        ),
        snippet: String(row.snippet || "").replace(/·/g, " "),
        meta: `${provider.shortName} 调研`,
        selected: true,
      } satisfies IntelItem;
    });
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  let body: ResearchBody = {};
  try {
    body = (await request.json()) as ResearchBody;
  } catch {
    body = {};
  }

  const searchTerm = (body.query || body.topic || "AI").trim();

  const isIntelRelevant = (title: string, snippet: string, url?: string): boolean =>
    isResearchSnippetRelevant(title, snippet, url, searchTerm);

  const items: IntelItem[] = [];

  const rssSources = getRssSources();
  const curatedRssPromises = rssSources.map(async (src) => {
    if (!src.rssUrl) return [] as IntelItem[];
    try {
      const res = await fetch(src.rssUrl, {
        signal: AbortSignal.timeout(4500),
        headers: { "User-Agent": "X-Workflow/0.3" },
      });
      if (!res.ok) return [] as IntelItem[];
      const xml = await res.text();
      return parseRssItems(xml, 4)
        .filter((p) => isIntelRelevant(p.title, p.summary || "", p.link))
        .map((p, idx) => ({
          id: `intel-rss-${src.id}-${idx}`,
          source: "新闻资讯" as const,
          kind: "article" as const,
          title: p.title.replace(/·/g, " "),
          snippet: (p.summary || `${src.name} 原文报道`).replace(/·/g, " "),
          url: p.link || src.url,
          meta: src.name,
          selected: true,
        }));
    } catch {
      return [] as IntelItem[];
    }
  });

  const modelPromises = (body.models ?? []).map((m) =>
    askModelForOppositionAndData(m, searchTerm)
  );

  const [newsRes, ytRes, hnResult, redditResult, ...extraResults] =
    await Promise.allSettled([
      fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(
          searchTerm
        )}&hl=en-US&gl=US&ceid=US:en`,
        {
          signal: AbortSignal.timeout(5000),
          headers: { "User-Agent": "X-Workflow/0.3" },
        }
      ).then((r) => (r.ok ? r.text() : "")),

      fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(
          `site:youtube.com ${searchTerm}`
        )}&hl=en-US&gl=US&ceid=US:en`,
        {
          signal: AbortSignal.timeout(5000),
          headers: { "User-Agent": "X-Workflow/0.3" },
        }
      ).then((r) => (r.ok ? r.text() : "")),

      fetch(
        `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
          searchTerm
        )}&tags=story&hitsPerPage=4`,
        { signal: AbortSignal.timeout(5000) }
      ).then((r) => (r.ok ? r.json() : null)),

      fetch(
        `https://www.reddit.com/search.json?q=${encodeURIComponent(
          searchTerm
        )}&sort=relevance&limit=4`,
        {
          signal: AbortSignal.timeout(5000),
          headers: { "User-Agent": "X-Workflow/0.3" },
        }
      ).then((r) => (r.ok ? r.json() : null)),

      ...curatedRssPromises,
      ...modelPromises,
    ]);

  for (const r of extraResults) {
    if (r.status === "fulfilled" && r.value.length > 0) {
      items.push(...r.value);
    }
  }

  if (newsRes.status === "fulfilled" && newsRes.value) {
    for (const [i, n] of parseRssItems(newsRes.value, 5).entries()) {
      if (!isIntelRelevant(n.title, n.summary || "", n.link)) continue;
      items.push({
        id: `intel-gnews-${i}-${Date.now()}`,
        source: "新闻资讯",
        kind: "article",
        title: n.title.replace(/·/g, " "),
        snippet: (n.summary || (n.source ? `原文出处 ${n.source}` : "公开新闻报道")).replace(/·/g, " "),
        url: n.link,
        meta: n.source || "原文报道",
        selected: true,
      });
    }
  }

  if (ytRes.status === "fulfilled" && ytRes.value) {
    for (const [i, v] of parseRssItems(ytRes.value, 3).entries()) {
      if (!isIntelRelevant(v.title, v.summary || "", v.link)) continue;
      items.push({
        id: `intel-yt-${i}-${Date.now()}`,
        source: "YouTube",
        kind: "video",
        title: v.title.replace(/·/g, " "),
        snippet: (v.summary || "YouTube 相关视频解说与画面素材").replace(/·/g, " "),
        url: v.link,
        meta: "视频材料",
        selected: true,
      });
    }
  }

  if (hnResult.status === "fulfilled" && hnResult.value?.hits) {
    for (const hit of hnResult.value.hits as HnHit[]) {
      if (!hit.title) continue;
      if (!isIntelRelevant(hit.title, "", hit.url)) continue;
      items.push({
        id: `intel-hn-${hit.objectID}`,
        source: "Hacker News",
        kind: "data",
        title: hit.title.replace(/·/g, " "),
        snippet: `Hacker News ${hit.points ?? 0} 分 ${hit.num_comments ?? 0} 条评论`,
        url:
          hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        meta: `${hit.points ?? 0} pts`,
        selected: true,
      });
    }
  }

  if (redditResult.status === "fulfilled" && redditResult.value?.data?.children) {
    for (const child of redditResult.value.data.children as RedditChild[]) {
      const post = child.data;
      const fullSelftext = (post.selftext || "").trim().replace(/·/g, " ");
      if (!isIntelRelevant(post.title, fullSelftext, post.permalink)) continue;
      items.push({
        id: `intel-rd-${post.id}`,
        source: "Reddit",
        kind: "reddit",
        title: post.title.replace(/·/g, " "),
        snippet:
          fullSelftext ||
          `${post.subreddit_name_prefixed} ${post.score} 赞 ${post.num_comments} 评论`,
        url: `https://www.reddit.com${post.permalink}`,
        meta: post.subreddit_name_prefixed,
        selected: true,
      });
    }
  }

  const notice =
    items.length === 0
      ? "公开源没有对上这个选题。复制 Prompt 给 Grok / Gemini / ChatGPT / Muse，把结果粘贴回来即可，不要用空线索充正文。"
      : undefined;

  return NextResponse.json({
    query: searchTerm,
    count: items.length,
    notice,
    items: items.slice(0, 24),
  });
}
