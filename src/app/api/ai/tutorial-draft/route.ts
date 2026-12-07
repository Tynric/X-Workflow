import { NextResponse } from "next/server";
import { parseDraftFromAIResponse, voiceRulesForAudience } from "@/lib/research";
import { DEFAULT_VOICE_RULES, SYSTEM_PROMPT_EN } from "@/lib/styleRules";
import type { ProviderConfig } from "@/types/workflow";

export const maxDuration = 120;

interface TutorialDraftRequest {
  provider: Pick<
    ProviderConfig,
    "id" | "protocol" | "apiKey" | "baseUrl" | "model"
  >;
  topic: string;
  tutorialNotes?: string;
  sourceLinks?: string;
  voiceRules?: string;
  targetAudience?: "zh-CN" | "zh-TW" | "en";
  steps: Array<{
    stepNumber: number;
    note: string;
    isMergedStrip?: boolean;
    imageDataUrl?: string;
  }>;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TutorialDraftRequest;
    if (!body?.provider?.apiKey?.trim()) {
      return NextResponse.json(
        { error: "请先在右上角设置中填写 API Key" },
        { status: 400 }
      );
    }

    const steps = body.steps ?? [];
    const english = body.targetAudience === "en";
    const rules = english
      ? voiceRulesForAudience("en", body.voiceRules || "")
      : body.voiceRules?.trim() || DEFAULT_VOICE_RULES;

    const stepLines = steps
      .map((s) =>
        english
          ? `Step ${s.stepNumber}${s.isMergedStrip ? " (merged strip)" : ""}: ${
              s.note || "Describe only what the screenshot shows."
            }`
          : `配图 ${s.stepNumber}${s.isMergedStrip ? "（多步横向流程长图）" : ""}：${
              s.note || "请结合对应截图写出具体操作步骤"
            }`
      )
      .join("\n");

    const prompt = english
      ? [
          `Write an English X Article tutorial from these verified steps and screenshots. The body must be strictly longer than 3000 English words. Do not invent steps I did not record.`,
          `Topic: ${body.topic || "a tool I actually ran"}`,
          body.tutorialNotes ? `Notes from the run:\n${body.tutorialNotes}` : "",
          body.sourceLinks ? `Source links:\n${body.sourceLinks}` : "",
          "",
          `Steps (${steps.length}):`,
          stepLines || "No screenshots yet. Write setup, the core action, and the failure point.",
          "",
          `Voice rules:`,
          rules,
          `- Open on the result, the time, or the cost. No throat-clearing.`,
          `- Each section is about 180 to 280 English words: what to click, what to type, and what breaks.`,
          `- Close with who should use it and one check they can do today. A question is not the preferred ending. No follow/RT funnel.`,
          `- Also return titleZhGloss, introZhGloss, sections[].zhGloss, and ctaZhGloss in brief Simplified Chinese. Those glosses stay off the published article.`,
          `- Return only this JSON:`,
          `{`,
          `  "titleCandidates": ["object plus result", "the failure people hit", "who should skip it"],`,
          `  "activeTitle": "object plus a falsifiable result",`,
          `  "titleZhGloss": "标题概要",`,
          `  "intro": "the result in the first sentence",`,
          `  "introZhGloss": "引言概要",`,
          `  "sections": [`,
          `    { "heading": "short claim", "content": "180 to 280 English words", "zhGloss": "这段概要", "imageCaption": "the real screenshot for this step" }`,
          `  ],`,
          `  "cta": "one check for today",`,
          `  "ctaZhGloss": "收束概要",`,
          `  "coverTitle": "3 to 7 English words",`,
          `  "coverSubtitle": "6 to 12 English words",`,
          `  "firstReplyLinks": ["at most 3 real source links"]`,
          `}`,
        ]
          .filter(Boolean)
          .join("\n")
      : [
      `请根据我亲自实测的操作步骤与截图，写一篇能让人忍不住收藏和关注的 X 平台保姆级技术 / 实操 / 攻略长文。`,
      `主题：${body.topic || "工具与 Agent 实操教程"}`,
      body.tutorialNotes ? `我的亲测笔记与踩坑点：\n${body.tutorialNotes}` : "",
      body.sourceLinks ? `相关官网/参考链接：\n${body.sourceLinks}` : "",
      "",
      `我整理好的实测配图清单（共 ${steps.length} 张，正文的 sections 数组请尽量与这 ${Math.max(
        steps.length,
        3
      )} 个核心步骤/模块一一对应，方便每段精准挂载对应图片）：`,
      stepLines || "暂未上传截图，请按前置准备 -> 核心实操 -> 避坑要点 写出完整步骤。",
      "",
      `写作风格硬性要求：`,
      rules,
      `- 篇幅硬性要求：全文正文必须大于 3000 字（建议 3500 到 4800 字），着重拆解具体方法、工作流步骤、关键参数配置、常见报错排查与验收标准，绝不偷工减料`,
      `- 开头直接交代结果、省多少钱或实测耗时，不铺垫不说废话`,
      `- 每一段把具体点哪里、填什么、为什么这么配、踩坑怎么排查讲透，结合我的避坑备注提醒容易翻车的地方`,
      `- 结尾冷静总结适用人群与注意事项，不写评论区互动话术`,
      `- 严格只返回 JSON：`,
      `{`,
      `  "titleCandidates": ["高点击标题1", "高点击标题2", "高点击标题3"],`,
      `  "activeTitle": "主推标题",`,
      `  "intro": "开头直接给结果、账本和适用场景（250到350字）",`,
      `  "sections": [`,
      `    { "heading": "步骤/方法小标题", "content": "具体保姆级实操与方法论拆解（500到800字，段间留空行）", "imageCaption": "对应截图说明" }`,
      `  ],`,
      `  "cta": "冷静收束结论",`,
      `  "coverTitle": "14字以内封面主标题",`,
      `  "coverSubtitle": "一句封面副标题",`,
      `  "firstReplyLinks": ["最多3条关键官网或工具链接"]`,
      `}`,
    ]
      .filter(Boolean)
      .join("\n");

    const base = body.provider.baseUrl.replace(/\/$/, "");
    let rawText = "";

    // Attach up to 6 step images so multimodal models can actually read the UI details
    const visualSteps = steps.filter((s) => Boolean(s.imageDataUrl)).slice(0, 6);

    if (body.provider.protocol === "gemini") {
      const endpoint = `${base}/models/${encodeURIComponent(
        body.provider.model
      )}:generateContent?key=${encodeURIComponent(body.provider.apiKey.trim())}`;

      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [{ text: prompt }];

      for (const s of visualSteps) {
        const parsed = s.imageDataUrl ? parseDataUrl(s.imageDataUrl) : null;
        if (parsed) {
          parts.push({ text: `【配图 ${s.stepNumber}：${s.note || "实操截图"}】` });
          parts.push({
            inlineData: { mimeType: parsed.mimeType, data: parsed.base64 },
          });
        }
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(120000),
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          ...(english
            ? { systemInstruction: { parts: [{ text: SYSTEM_PROMPT_EN }] } }
            : {}),
          generationConfig: { temperature: 0.4, maxOutputTokens: 16384 },
        }),
      });
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return NextResponse.json(
          { error: data.error?.message || `Gemini 生成教程失败（HTTP ${res.status}）` },
          { status: 502 }
        );
      }
      rawText =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("\n") ?? "";
    } else {
      const endpoint = `${base}/chat/completions`;
      const contentParts: Array<
        { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }
      > = [{ type: "text", text: prompt }];

      for (const s of visualSteps) {
        if (s.imageDataUrl) {
          contentParts.push({
            type: "text",
            text: `【配图 ${s.stepNumber}：${s.note || "实操截图"}】`,
          });
          contentParts.push({
            type: "image_url",
            image_url: { url: s.imageDataUrl },
          });
        }
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${body.provider.apiKey.trim()}`,
        },
        signal: AbortSignal.timeout(120000),
        body: JSON.stringify({
          model: body.provider.model,
          temperature: 0.4,
          max_tokens: 16384,
          messages: [
            ...(english
              ? [{ role: "system", content: SYSTEM_PROMPT_EN }]
              : []),
            { role: "user", content: contentParts },
          ],
        }),
      });
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return NextResponse.json(
          { error: data.error?.message || `模型生成教程失败（HTTP ${res.status}）` },
          { status: 502 }
        );
      }
      rawText = data.choices?.[0]?.message?.content ?? "";
    }

    const parsed = parseDraftFromAIResponse(rawText);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: parsed.reason, rawText: parsed.raw },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, draft: parsed.draft });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "生成实操教程失败" },
      { status: 500 }
    );
  }
}
