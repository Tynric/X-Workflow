import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PRIORITY_HOT_SOURCES, cacheTtlMs } from "@/lib/hotSources";
import type { HotSourceItem } from "@/lib/hotSources";
import {
  HOT_RULE_VERSION,
  HOT_SNAPSHOT_AT,
  scoreHotSnapshot,
} from "@/lib/hotRecommend";

const snapshot = JSON.parse(
  readFileSync(path.join(__dirname, "fixtures/hot-snapshot-2026-11-30.json"), "utf8")
) as HotSourceItem[];

describe("hot topic recommendation", () => {
  it("reproduces the frozen 12:05 snapshot order, scores, and vetoes", () => {
    const first = scoreHotSnapshot(snapshot, HOT_SNAPSHOT_AT);
    const second = scoreHotSnapshot(snapshot, HOT_SNAPSHOT_AT);
    expect(second).toEqual(first);
    expect(first.rule_version).toBe("2026-11-30-v1");
    expect(first.zh.map((card) => card.title)).toEqual([
      "神舟二十三号返回与出舱细节",
      "小米、海信、海尔回应电视仍有开机广告",
      "34 米人行横道绿灯仅 12 秒：如何确定更合理的行人通行时间",
      "暖冬 / 「坏回暖」，南方多省或达 30℃",
      "阿斯麦「卖老设备保代差」与张朝阳称庆幸没做大模型",
    ]);
    expect(first.en.map((card) => card.title)).toEqual([
      "Why I can't sell you a €1 email inbox",
      "Anthropic 理论密码分析进展，以及 AI 科研/数学边界",
      "Claude and I found a dwarf planet candidate",
    ]);
    const expectedZh = [4.2, 4.0, 3.8, 3.6, 3.6];
    const expectedEn = [4.3, 4.1, 4.1];
    first.zh.forEach((card, index) => {
      expect(Math.abs(card.score - expectedZh[index])).toBeLessThanOrEqual(0.1);
      expect(card.why.trim().length).toBeGreaterThan(0);
      expect(card.why).toContain("中文主战场不在 X");
      expect(card.why).not.toContain("也会火");
      expect(card.content_mode_hint).toBe("X 长文");
      expect(JSON.stringify(card)).not.toMatch(/点赞|曝光|收藏/);
    });
    first.en.forEach((card, index) => {
      expect(Math.abs(card.score - expectedEn[index])).toBeLessThanOrEqual(0.1);
      expect(card.benchmark_ref).toBe("暂无合格英文长文对标");
      expect(card.content_mode_hint).toBe("X 长文");
    });
    expect(first.en[1].why).toContain("超级智能是否到来");
    expect(first.en[1].english_priority_tags).toContain("超级智能是否到来");
    expect(first.zh[0].battlefield).toContain("微博");
    expect(first.zh[0].score_breakdown).toMatchObject({ H: 5, F: 4, W: 4, G: 4, T: 4, R: 0 });

    const reasons = first.filtered.map((item) => `${item.reason}:${item.title}`);
    expect(reasons.some((item) => item.startsWith("entertainment:") && item.includes("霍家"))).toBe(true);
    expect(reasons.some((item) => item.startsWith("sports:") && item.includes("男篮"))).toBe(true);
    expect(reasons.some((item) => item.startsWith("low_writability:") && item.includes("代购"))).toBe(true);
    expect(reasons.some((item) => item.startsWith("high_politics:") && item.includes("金正恩"))).toBe(true);
    expect(reasons.some((item) => item.startsWith("accusation:") && item.includes("间谍"))).toBe(true);
    const recommended = [...first.zh, ...first.en].map((card) => card.title).join("\n");
    expect(recommended).not.toMatch(/霍家|男篮|代购|金正恩|间谍|Huang hearing/);
    expect(first.zh.some((card) => card.zone === "en")).toBe(false);
    expect(first.en.some((card) => card.zone === "zh")).toBe(false);
    expect(HOT_RULE_VERSION).toBe(first.rule_version);
  });

  it("keeps a cross-zone topic as two cards and does not blend the score", () => {
    const result = scoreHotSnapshot(
      [
        {
          source: "微博热搜",
          rank: 4,
          title: "神舟返回窗口",
          url: "https://s.weibo.com/weibo?q=shenzhou",
          url_type: "search",
          heat: "1000",
        },
        {
          source: "Google News 英文",
          rank: 6,
          title: "神舟返回窗口 is now on English wires",
          url: "https://news.google.com/rss/articles/shenzhou-en",
          url_type: "article",
        },
      ],
      HOT_SNAPSHOT_AT
    );
    expect(result.zh).toHaveLength(1);
    expect(result.en).toHaveLength(1);
    expect(result.zh[0].topic_id).not.toBe(result.en[0].topic_id);
    expect(result.zh[0].rank_sources.join(" ")).not.toContain("Google News");
    expect(result.en[0].rank_sources.join(" ")).not.toContain("微博");
    expect(result.zh[0].related_topic_id).toBe(result.en[0].topic_id);
    expect(result.en[0].why).toContain("英文区需单独判断");
    expect(result.zh[0].why).toContain("中文主战场不在 X");
    expect(result.zh[0].why).not.toContain("也会火");
  });

  it("uses only the priority sources and the report cache windows", () => {
    expect([...PRIORITY_HOT_SOURCES]).toEqual([
      "微博热搜",
      "百度热搜",
      "Hacker News",
      "Google News 英文",
      "Google News 中文",
      "知乎热榜",
    ]);
    expect(PRIORITY_HOT_SOURCES.join(" ")).not.toMatch(/bilibili|reddit|rsshub|dailyhot|toutiao|bbc/i);
    expect(cacheTtlMs("微博热搜")).toBeGreaterThanOrEqual(15 * 60 * 1000);
    expect(cacheTtlMs("百度热搜")).toBeLessThanOrEqual(30 * 60 * 1000);
    expect(cacheTtlMs("知乎热榜")).toBeGreaterThanOrEqual(30 * 60 * 1000);
    expect(cacheTtlMs("Hacker News")).toBeLessThanOrEqual(60 * 60 * 1000);
    expect(cacheTtlMs("Google News 英文")).toBe(cacheTtlMs("知乎热榜"));
  });
});
