import { describe, expect, it } from "vitest";
import {
  trimBaiduHot,
  trimFirebaseHnItem,
  trimGoogleNewsRss,
  trimHackerNews,
  trimWeiboHot,
  trimZhihuHot,
} from "@/lib/hotSources";

describe("hot source trims", () => {
  it("keeps short Weibo fields and marks the link as a search page", () => {
    const items = trimWeiboHot({
      data: {
        realtime: [
          { word: "黎曼猜想", realpos: 1, num: 100, icon_desc: "热", icon: "https://img" },
        ],
      },
    });
    expect(items[0]).toMatchObject({
      source: "微博热搜",
      title: "黎曼猜想",
      heat: "100",
      url_type: "search",
    });
    expect(JSON.stringify(items[0])).not.toContain("https://img");
  });

  it("reads Baidu's nested content and does not invent heat", () => {
    const items = trimBaiduHot({
      data: {
        cards: [
          {
            content: [
              {
                content: [{ word: "黄金", index: 2, url: "https://m.baidu.com/s?word=黄金" }],
              },
            ],
          },
        ],
      },
    });
    expect(items[0].title).toBe("黄金");
    expect(items[0].url_type).toBe("search");
    expect(items[0].heat).toBeUndefined();
  });

  it("drops Hacker News comment ids and Google News descriptions", () => {
    const hn = trimHackerNews({
      hits: [{ title: "Gemini tools", url: "https://ai.google.dev/gemini", points: 10, kids: [1, 2] }],
    });
    expect(JSON.stringify(hn[0])).not.toContain("kids");
    const firebase = trimFirebaseHnItem(
      { id: 7, title: "Lean boundary", score: 40, kids: [9, 10], url: "https://example.org/lean" },
      1
    );
    expect(firebase?.heat).toBe("40");
    expect(JSON.stringify(firebase)).not.toContain("kids");
    const xml = `<rss><channel><item><title>Gemini toolchain</title><link>https://news.google.com/articles/1</link><description><![CDATA[<p>huge html body</p>]]></description><pubDate>Mon, 30 Nov 2026</pubDate></item></channel></rss>`;
    const news = trimGoogleNewsRss(xml, "Google News 英文");
    expect(news[0].title).toBe("Gemini toolchain");
    expect(JSON.stringify(news[0])).not.toContain("huge html");
  });

  it("uses the Zhihu question id and omits the excerpt", () => {
    const items = trimZhihuHot({
      data: [
        {
          detail_text: "10 万热度",
          target: { id: 99, title: "机器验证", excerpt: "a very long excerpt that must not be forwarded" },
        },
      ],
    });
    expect(items[0].url).toBe("https://www.zhihu.com/question/99");
    expect(items[0].url_type).toBe("question");
    expect(JSON.stringify(items[0])).not.toContain("excerpt");
  });
});
