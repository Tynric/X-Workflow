import { NextResponse } from "next/server";
import {
  AI_GENERATE_TIMEOUT_MS,
  alignDraftSources,
  httpStatusForDraftParse,
  parseDraftFromAIResponse,
  stripAuthorGloss,
  voiceRulesForAudience,
} from "@/lib/research";
import { SYSTEM_PROMPT_EN, SYSTEM_PROMPT_ZH } from "@/lib/styleRules";
import type { ProviderConfig } from "@/types/workflow";

export const maxDuration = 120;

interface GenerateRequestBody {
  provider: Pick<ProviderConfig, "id" | "protocol" | "apiKey" | "baseUrl" | "model">;
  prompt: string;
  voiceRules?: string;
  targetAudience?: "zh-CN" | "zh-TW" | "en";
}

async function callGemini(
  provider: GenerateRequestBody["provider"],
  prompt: string,
  systemInstruction: string
): Promise<string> {
  const base = provider.baseUrl.replace(/\/$/, "");
  const url = `${base}/models/${encodeURIComponent(
    provider.model
  )}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 16384,
      },
    }),
    signal: AbortSignal.timeout(AI_GENERATE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API 错误 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  return (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
  );
}

async function callOpenAICompatible(
  provider: GenerateRequestBody["provider"],
  prompt: string,
  systemInstruction: string
): Promise<string> {
  const base = provider.baseUrl.replace(/\/$/, "");
  const url = `${base}/chat/completions`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: prompt },
      ],
      temperature: 0.65,
      max_tokens: 16384,
    }),
    signal: AbortSignal.timeout(AI_GENERATE_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API 错误 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? "";
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as GenerateRequestBody;
    if (!body?.provider?.apiKey?.trim()) {
      return NextResponse.json(
        { error: "请先在右上角设置中填写 API Key，或切换到网页版 AI 协同模式。" },
        { status: 400 }
      );
    }

    const rules = voiceRulesForAudience(body.targetAudience, body.voiceRules || "");
    const systemInstruction =
      body.targetAudience === "en"
        ? `${SYSTEM_PROMPT_EN}\n\n${rules}`
        : `${SYSTEM_PROMPT_ZH}\n\n${rules}`;

    const rawText =
      body.provider.protocol === "gemini"
        ? await callGemini(body.provider, body.prompt, systemInstruction)
        : await callOpenAICompatible(
            body.provider,
            body.prompt,
            systemInstruction
          );

    const parsed = parseDraftFromAIResponse(rawText);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: parsed.reason, rawText: parsed.raw },
        { status: httpStatusForDraftParse(parsed) }
      );
    }
    const aligned = alignDraftSources(parsed.draft, body.prompt || "");
    const draft = body.targetAudience === "en" ? aligned : stripAuthorGloss(aligned);

    return NextResponse.json({ draft, rawText });
  } catch (err) {
    const message = err instanceof Error ? err.message : "调用 AI 接口失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
