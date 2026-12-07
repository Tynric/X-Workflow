import { NextResponse } from "next/server";
import { loadHotSources } from "@/lib/hotSources";
import { HOT_RULE_VERSION, formatShanghaiTimestamp, scoreHotSnapshot } from "@/lib/hotRecommend";

export async function GET() {
  const loaded = await loadHotSources();
  const scored = scoreHotSnapshot(loaded.items, formatShanghaiTimestamp());
  return NextResponse.json({
    items: loaded.items.slice(0, 80),
    failed: loaded.failed,
    sources: loaded.sources,
    rule_version: HOT_RULE_VERSION,
    snapshot_at: scored.snapshot_at,
    zones: { zh: scored.zh, en: scored.en },
    filtered: scored.filtered,
  });
}
