export interface HotSourceItem {
  source: string;
  rank?: number;
  title: string;
  url?: string;
  url_type?: "search" | "article" | "question" | "hn_item";
  discussion_url?: string;
  heat?: string;
  tag?: string;
  published_at?: string;
  comments?: number;
}

export const HOT_SOURCE_TIMEOUT_MS = 12_000;
/** Weibo and Baidu stay inside the 15–30 minute window. */
export const FAST_HOT_SOURCE_CACHE_MS = 20 * 60 * 1000;
/** Zhihu, Hacker News, and Google News stay inside the 30–60 minute window. */
export const SLOW_HOT_SOURCE_CACHE_MS = 45 * 60 * 1000;
export const HOT_SOURCE_CACHE_MS = FAST_HOT_SOURCE_CACHE_MS;
export const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export const PRIORITY_HOT_SOURCES = [
  "微博热搜",
  "百度热搜",
  "Hacker News",
  "Google News 英文",
  "Google News 中文",
  "知乎热榜",
] as const;

const LIMIT = 20;

export function cacheTtlMs(source: string): number {
  return source === "微博热搜" || source === "百度热搜"
    ? FAST_HOT_SOURCE_CACHE_MS
    : SLOW_HOT_SOURCE_CACHE_MS;
}

function omitEmpty(item: HotSourceItem): HotSourceItem {
  const out: HotSourceItem = { source: item.source, title: item.title };
  if (item.rank != null) out.rank = item.rank;
  if (item.url) out.url = item.url;
  if (item.url_type) out.url_type = item.url_type;
  if (item.discussion_url) out.discussion_url = item.discussion_url;
  if (item.heat) out.heat = item.heat;
  if (item.tag) out.tag = item.tag;
  if (item.published_at) out.published_at = item.published_at;
  if (item.comments != null) out.comments = item.comments;
  return out;
}

export function trimWeiboHot(payload: unknown, limit = LIMIT): HotSourceItem[] {
  const realtime = (payload as { data?: { realtime?: Array<Record<string, unknown>> } })
    ?.data?.realtime;
  if (!Array.isArray(realtime)) return [];
  return realtime.slice(0, limit).flatMap((row, index) => {
    const title = String(row.word || row.note || "").trim();
    if (!title) return [];
    const rank = Number(row.realpos);
    return [
      omitEmpty({
        source: "微博热搜",
        rank: Number.isFinite(rank) && rank > 0 ? rank : index + 1,
        title,
        url: `https://s.weibo.com/weibo?q=${encodeURIComponent(title)}`,
        url_type: "search",
        heat: row.num != null ? String(row.num) : undefined,
        tag: row.icon_desc ? String(row.icon_desc) : undefined,
      }),
    ];
  });
}

export function trimBaiduHot(payload: unknown, limit = LIMIT): HotSourceItem[] {
  const cards = (payload as { data?: { cards?: Array<{ content?: unknown[] }> } })?.data?.cards;
  const rows: Array<Record<string, unknown>> = [];
  for (const card of cards ?? []) {
    for (const layer of card.content ?? []) {
      const inner = (layer as { content?: unknown[] }).content;
      if (Array.isArray(inner)) {
        for (const row of inner) {
          if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
        }
      }
    }
  }
  return rows.slice(0, limit).flatMap((row, index) => {
    const title = String(row.word || "").trim();
    if (!title) return [];
    const rank = Number(row.index);
    return [
      omitEmpty({
        source: "百度热搜",
        rank: Number.isFinite(rank) && rank > 0 ? rank : index + 1,
        title,
        url: row.url ? String(row.url) : undefined,
        url_type: "search",
        tag:
          [row.newHotName, row.labelTagName, row.hotTag]
            .map((value) => (value == null ? "" : String(value).trim()))
            .find(Boolean) || undefined,
      }),
    ];
  });
}

export function trimFirebaseHnItem(
  item: Record<string, unknown>,
  rank: number
): HotSourceItem | null {
  const title = String(item.title || "").trim();
  if (!title) return null;
  const storyUrl = item.url ? String(item.url) : "";
  const itemUrl = item.id ? `https://news.ycombinator.com/item?id=${item.id}` : "";
  const time = Number(item.time);
  return omitEmpty({
    source: "Hacker News",
    rank,
    title,
    url: storyUrl || itemUrl || undefined,
    url_type: storyUrl ? "article" : itemUrl ? "hn_item" : undefined,
    discussion_url: storyUrl && itemUrl ? itemUrl : undefined,
    heat: item.score != null ? String(item.score) : undefined,
    published_at: Number.isFinite(time) && time > 0 ? new Date(time * 1000).toISOString() : undefined,
  });
}

export function trimHackerNews(payload: unknown, limit = LIMIT): HotSourceItem[] {
  const hits = (payload as { hits?: Array<Record<string, unknown>> })?.hits;
  if (!Array.isArray(hits)) return [];
  return hits.slice(0, limit).flatMap((hit, index) => {
    const title = String(hit.title || "").trim();
    if (!title) return [];
    const storyUrl = hit.url ? String(hit.url) : "";
    const itemUrl = hit.objectID
      ? `https://news.ycombinator.com/item?id=${hit.objectID}`
      : "";
    const comments = Number(hit.num_comments);
    return [
      omitEmpty({
        source: "Hacker News",
        rank: index + 1,
        title,
        url: storyUrl || itemUrl || undefined,
        url_type: storyUrl ? "article" : itemUrl ? "hn_item" : undefined,
        discussion_url: storyUrl && itemUrl ? itemUrl : undefined,
        heat: hit.points != null ? String(hit.points) : undefined,
        comments: Number.isFinite(comments) ? comments : undefined,
        published_at: hit.created_at ? String(hit.created_at) : undefined,
      }),
    ];
  });
}

export function trimGoogleNewsRss(
  xml: string,
  source: string,
  limit = LIMIT
): HotSourceItem[] {
  const items: HotSourceItem[] = [];
  const rss = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const match of rss) {
    if (items.length >= limit) break;
    const block = match[1].replace(/<description\b[\s\S]*?<\/description>/gi, "");
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const link = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? "";
    const date = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "";
    const src = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? "";
    const cleanTitle = title.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "").trim();
    const cleanLink = link.replace(/<!\[CDATA\[|\]\]>/g, "").trim();
    if (!cleanTitle) continue;
    items.push(
      omitEmpty({
        source,
        rank: items.length + 1,
        title: cleanTitle,
        url: cleanLink || undefined,
        url_type: "article",
        tag: src.replace(/<[^>]+>/g, "").trim() || undefined,
        published_at: date.trim() || undefined,
      })
    );
  }
  return items;
}

export function trimZhihuHot(payload: unknown, limit = LIMIT): HotSourceItem[] {
  const rows = (payload as { data?: Array<Record<string, unknown>> })?.data;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, limit).flatMap((row, index) => {
    const target = (row.target ?? {}) as Record<string, unknown>;
    const title = String(target.title || row.title || "").trim();
    if (!title) return [];
    const id = target.id ?? row.card_id;
    return [
      omitEmpty({
        source: "知乎热榜",
        rank: index + 1,
        title,
        url: id ? `https://www.zhihu.com/question/${id}` : undefined,
        url_type: id ? "question" : undefined,
        heat: row.detail_text ? String(row.detail_text) : undefined,
      }),
    ];
  });
}

async function fetchText(url: string, headers: Record<string, string>): Promise<string> {
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(HOT_SOURCE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
}

export interface HotSourceStatus {
  source: string;
  count: number;
  cacheHit: boolean;
  ok: boolean;
  stale: boolean;
  ms: number;
}

interface SourceBucket {
  at: number;
  items: HotSourceItem[];
}

const sourceCache = new Map<string, SourceBucket>();

export function resetHotSourceCache(): void {
  sourceCache.clear();
}

export async function loadHotSources(now = Date.now()): Promise<{
  items: HotSourceItem[];
  failed: string[];
  sources: HotSourceStatus[];
}> {
  const headers = {
    "User-Agent": BROWSER_UA,
    Accept: "application/json, text/plain, */*",
  };
  const jobs: Array<[string, () => Promise<HotSourceItem[]>]> = [
    [
      "微博热搜",
      () =>
        fetchText("https://weibo.com/ajax/side/hotSearch", {
          ...headers,
          Referer: "https://weibo.com/",
        }).then((text) => trimWeiboHot(JSON.parse(text))),
    ],
    [
      "百度热搜",
      () =>
        fetchText("https://top.baidu.com/api/board?platform=wise&tab=realtime", {
          ...headers,
          Referer: "https://top.baidu.com/board?tab=realtime",
        }).then((text) => trimBaiduHot(JSON.parse(text))),
    ],
    ["Hacker News", () => loadHackerNews(headers)],
    [
      "Google News 英文",
      () =>
        fetchText("https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en", {
          ...headers,
          Accept: "application/rss+xml, application/xml, text/xml",
        }).then((xml) => trimGoogleNewsRss(xml, "Google News 英文")),
    ],
    [
      "Google News 中文",
      () =>
        fetchText("https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans", {
          ...headers,
          Accept: "application/rss+xml, application/xml, text/xml",
        }).then((xml) => trimGoogleNewsRss(xml, "Google News 中文")),
    ],
    [
      "知乎热榜",
      () =>
        fetchText("https://api.zhihu.com/topstory/hot-list?limit=30", {
          ...headers,
          Referer: "https://www.zhihu.com/",
        }).then((text) => trimZhihuHot(JSON.parse(text))),
    ],
  ];
  const settled = await Promise.all(
    jobs.map(async ([source, run]) => {
      const started = Date.now();
      const cached = sourceCache.get(source);
      if (cached && now - cached.at < cacheTtlMs(source)) {
        return {
          source,
          items: cached.items,
          status: {
            source,
            count: cached.items.length,
            cacheHit: true,
            ok: true,
            stale: false,
            ms: 0,
          } satisfies HotSourceStatus,
        };
      }
      try {
        const items = await run();
        if (items.length > 0) {
          sourceCache.set(source, { at: now, items });
          return {
            source,
            items,
            status: {
              source,
              count: items.length,
              cacheHit: false,
              ok: true,
              stale: false,
              ms: Date.now() - started,
            } satisfies HotSourceStatus,
          };
        }
      } catch {
        // One source failing must not drop the others.
      }
      if (cached && cached.items.length > 0) {
        return {
          source,
          items: cached.items,
          status: {
            source,
            count: cached.items.length,
            cacheHit: false,
            ok: false,
            stale: true,
            ms: Date.now() - started,
          } satisfies HotSourceStatus,
        };
      }
      return {
        source,
        items: [] as HotSourceItem[],
        status: {
          source,
          count: 0,
          cacheHit: false,
          ok: false,
          stale: false,
          ms: Date.now() - started,
        } satisfies HotSourceStatus,
      };
    })
  );
  const items = settled.flatMap((result) => result.items);
  const failed = settled.filter((result) => !result.status.ok).map((result) => result.source);
  return { items, failed, sources: settled.map((result) => result.status) };
}

async function loadHackerNews(headers: Record<string, string>): Promise<HotSourceItem[]> {
  try {
    const text = await fetchText(
      "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20&attributesToRetrieve=title,url,points,num_comments,objectID,created_at,author&attributesToHighlight=",
      headers
    );
    const items = trimHackerNews(JSON.parse(text));
    if (items.length > 0) return items;
  } catch {
    // Algolia is the default. The official Firebase API is only the fallback.
  }
  const idsText = await fetchText(
    'https://hacker-news.firebaseio.com/v0/topstories.json?orderBy="$key"&limitToFirst=20',
    headers
  );
  const parsed = JSON.parse(idsText) as unknown;
  const ids = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? Object.values(parsed as Record<string, unknown>)
      : [];
  const stories = await Promise.all(
    ids.slice(0, 20).map(async (id, index) => {
      const raw = await fetchText(
        `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
        headers
      );
      const story = JSON.parse(raw) as Record<string, unknown>;
      delete story.kids;
      return trimFirebaseHnItem(story, index + 1);
    })
  );
  return stories.filter((item): item is HotSourceItem => Boolean(item));
}
