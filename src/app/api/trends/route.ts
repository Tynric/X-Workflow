import { NextResponse } from "next/server";
import { getDefaultHotTopics, mergeTrendResults, parseRssItems } from "@/lib/research";
import { getRssSources } from "@/lib/sources";
import {
  buildCleanFallbackSummary,
  needsChineseTranslation,
  translateSingleToZh,
} from "@/lib/topicSummary";
import type { HotTopic, TrendChannel } from "@/types/workflow";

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

function buildFallbackZhSummary(title: string, _source: string, summary?: string): string {
  return buildCleanFallbackSummary(title, summary);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") || "").trim();
  const channel = (searchParams.get("channel") || "all") as TrendChannel;

  const liveTopics: HotTopic[] = [];

  const rssSources = getRssSources().filter(
    (s) => channel === "all" || s.channel === channel
  );

  const rssPromises = rssSources.map(async (src) => {
    if (!src.rssUrl) return [] as HotTopic[];
    try {
      const res = await fetch(src.rssUrl, {
        signal: AbortSignal.timeout(4500),
        headers: { "User-Agent": "X-Workflow/0.3" },
      });
      if (!res.ok) return [] as HotTopic[];
      const xml = await res.text();
      const parsed = parseRssItems(xml, 3);
      return parsed.map((item, idx) => {
        const score = src.category === "official-labs" ? 93 - idx * 2 : 87 - idx * 2;
        const cleanTitle = item.title.replace(/·/g, " ");
        return {
          id: `rss-${src.id}-${idx}`,
          title: cleanTitle,
          zhSummary: buildFallbackZhSummary(cleanTitle, src.name, item.summary),
          summary: (item.summary || `${src.name} 最新动态`).replace(/·/g, " "),
          recommendScore: score,
          tag: query || src.categoryLabel,
          source: src.name,
          channel: src.channel,
          url: item.link || src.url,
          heat: `推荐 ${score}`,
        } satisfies HotTopic;
      });
    } catch {
      return [] as HotTopic[];
    }
  });

  const hnPromise = (async (): Promise<HotTopic[]> => {
    if (channel !== "all" && channel !== "leaderboards") return [];
    try {
      const hnUrl = query
        ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
            query
          )}&tags=story&hitsPerPage=4`
        : `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=4`;
      const res = await fetch(hnUrl, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const data = (await res.json()) as { hits?: HnHit[] };
      return (data.hits ?? [])
        .filter((h) => Boolean(h.title))
        .map((hit) => {
          const pts = hit.points ?? 50;
          const score = Math.min(96, Math.max(76, Math.round(75 + pts / 25)));
          const cleanTitle = (hit.title ?? "").replace(/·/g, " ");
          return {
            id: `hn-${hit.objectID}`,
            title: cleanTitle,
            zhSummary: buildFallbackZhSummary(
              cleanTitle,
              "Hacker News",
              `HN 热度 ${pts} 赞 ${hit.num_comments ?? 0} 条技术社区讨论`
            ),
            summary: `Hacker News ${pts} 赞 ${hit.num_comments ?? 0} 评论`,
            recommendScore: score,
            tag: "榜单与开源",
            source: "Hacker News",
            channel: "leaderboards",
            url:
              hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
            heat: `推荐 ${score}`,
          } satisfies HotTopic;
        });
    } catch {
      return [];
    }
  })();

  const redditPromise = (async (): Promise<HotTopic[]> => {
    if (channel !== "all" && channel !== "reddit") return [];
    try {
      const url = query
        ? `https://www.reddit.com/search.json?q=${encodeURIComponent(
            query
          )}&sort=hot&limit=4`
        : `https://www.reddit.com/r/technology+artificial+stocks+LocalLLaMA/hot.json?limit=5`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4500),
        headers: { "User-Agent": "X-Workflow/0.3" },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        data?: { children?: RedditChild[] };
      };
      return (data.data?.children ?? []).map((child) => {
        const post = child.data;
        const score = Math.min(94, Math.max(74, Math.round(74 + post.score / 200)));
        const cleanTitle = post.title.replace(/·/g, " ");
        return {
          id: `rd-${post.id}`,
          title: cleanTitle,
          zhSummary: buildFallbackZhSummary(
            cleanTitle,
            post.subreddit_name_prefixed,
            `${post.subreddit_name_prefixed} 热议 ${post.score} 赞 ${post.num_comments} 评论`
          ),
          summary: `${post.subreddit_name_prefixed} ${post.score} 赞 ${post.num_comments} 评论`,
          recommendScore: score,
          tag: "Reddit",
          source: post.subreddit_name_prefixed,
          channel: "reddit",
          url: `https://www.reddit.com${post.permalink}`,
          heat: `推荐 ${score}`,
        } satisfies HotTopic;
      });
    } catch {
      return [];
    }
  })();

  const chineseNewsPromise = (async (): Promise<HotTopic[]> => {
    if (channel !== "all" && channel !== "chinese") return [];
    try {
      const url = query
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(
            query
          )}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`
        : `https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4500),
        headers: { "User-Agent": "X-Workflow/0.3" },
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssItems(xml, 5).map((item, idx) => {
        const score = 91 - idx * 2;
        const cleanTitle = item.title.replace(/·/g, " ");
        return {
          id: `zh-news-${idx}-${Date.now()}`,
          title: cleanTitle,
          zhSummary: buildCleanFallbackSummary(cleanTitle, item.summary),
          summary: item.source ? `${item.source}` : "中文报道",
          recommendScore: score,
          tag: query || "中文区",
          source: item.source || "中文快讯",
          channel: "chinese",
          url: item.link,
          heat: `推荐 ${score}`,
        } satisfies HotTopic;
      });
    } catch {
      return [];
    }
  })();

  const youtubePromise = (async (): Promise<HotTopic[]> => {
    if (channel !== "all" && channel !== "youtube") return [];
    try {
      const ytQuery = query
        ? `site:youtube.com ${query}`
        : `site:youtube.com AI model OR tech review OR stock market`;
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
        ytQuery
      )}&hl=en-US&gl=US&ceid=US:en`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4500),
        headers: { "User-Agent": "X-Workflow/0.3" },
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssItems(xml, 4).map((item, idx) => {
        const score = 86 - idx * 2;
        const cleanTitle = item.title.replace(/·/g, " ");
        return {
          id: `yt-${idx}-${Date.now()}`,
          title: cleanTitle,
          zhSummary: buildFallbackZhSummary(cleanTitle, "YouTube"),
          summary: `YouTube 热门视频与评测素材`,
          recommendScore: score,
          tag: "YouTube",
          source: "YouTube",
          channel: "youtube",
          url: item.link,
          heat: `推荐 ${score}`,
        } satisfies HotTopic;
      });
    } catch {
      return [];
    }
  })();

  const settled = await Promise.allSettled([
    ...rssPromises,
    hnPromise,
    redditPromise,
    chineseNewsPromise,
    youtubePromise,
  ]);

  for (const res of settled) {
    if (res.status === "fulfilled" && res.value.length > 0) {
      liveTopics.push(...res.value);
    }
  }

  const fallbackAll = getDefaultHotTopics(query);
  const combined = mergeTrendResults({
    query,
    live: liveTopics,
    fallback: fallbackAll,
    channel,
    limit: 18,
  });

  // Translate English topic summaries/titles into concise Chinese gist in parallel (no boilerplate instructions)
  const enriched = await Promise.all(
    combined.map(async (item) => {
      const candidateText = item.zhSummary || item.title;
      if (!needsChineseTranslation(candidateText)) {
        return item;
      }
      const translated = await translateSingleToZh(item.title);
      if (!translated) return item;
      return {
        ...item,
        zhSummary: translated,
      };
    })
  );

  return NextResponse.json({
    query,
    channel,
    liveCount: liveTopics.length,
    topics: enriched,
  });
}
