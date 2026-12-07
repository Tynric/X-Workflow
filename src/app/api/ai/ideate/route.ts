import { NextResponse } from "next/server";
import { REWRITE_PARAGRAPH_EN, REWRITE_PARAGRAPH_ZH } from "@/lib/promptPacks";
import { voiceRulesForAudience } from "@/lib/research";
import { scriptRuleFor } from "@/lib/promptPacks";
import { SYSTEM_PROMPT_EN, SYSTEM_PROMPT_ZH, sanitizeVoiceText } from "@/lib/styleRules";
import type { ProviderConfig } from "@/types/workflow";

export const maxDuration = 120;

interface IdeateRequest {
  task:
    | "angles-and-formats"
    | "tailor-formats"
    | "summarize-topics"
    | "section-assist"
    | "localize-article"
    | "cover-copy"
    | "rewrite-paragraph"
    | "gloss-paragraph";
  provider: Pick<
    ProviderConfig,
    "id" | "protocol" | "apiKey" | "baseUrl" | "model"
  >;
  voiceRules?: string;
  // For angles-and-formats & tailor-formats
  topic?: string;
  zhSummary?: string;
  selectedAngle?: string;
  // For summarize-topics
  topics?: Array<{ id: string; title: string; source: string }>;
  // For section-assist
  action?: "continue" | "add-opinion" | "rewrite";
  articleTitle?: string;
  sectionHeading?: string;
  sectionContent?: string;
  userOpinion?: string;
  paragraphId?: string;
  paragraphText?: string;
  paragraphGloss?: string;
  sourcesJson?: string;
  articleContext?: string;
  userNote?: string;
  referenceInput?: string;
  // For localize-article
  targetLanguage?: "zh-CN" | "zh-TW" | "en";
  targetAudience?: "zh-CN" | "zh-TW" | "en";
  articlePayload?: {
    activeTitle: string;
    intro: string;
    sections: Array<{ heading: string; content: string; imageCaption?: string }>;
    cta: string;
    cover?: {
      title: string;
      subtitle: string;
      badge: string;
      pills?: string;
    };
  };
}

async function callModel(
  provider: IdeateRequest["provider"],
  systemPrompt: string,
  userPrompt: string,
  options?: { timeoutMs?: number; maxOutputTokens?: number }
): Promise<string> {
  const timeoutMs = options?.timeoutMs ?? 35000;
  const maxOutputTokens = options?.maxOutputTokens;
  const base = provider.baseUrl.replace(/\/$/, "");
  if (provider.protocol === "gemini") {
    const url = `${base}/models/${encodeURIComponent(
      provider.model
    )}:generateContent?key=${encodeURIComponent(provider.apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.6,
          ...(maxOutputTokens ? { maxOutputTokens } : {}),
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Gemini API (${res.status})`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ??
      ""
    );
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.6,
      ...(maxOutputTokens ? { max_tokens: maxOutputTokens } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`API (${res.status})`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? "";
}

function extractJson(raw: string): unknown {
  const str =
    raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ??
    raw.match(/[\[{][\s\S]*[\]}]/)?.[0];
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as IdeateRequest;
    if (!body?.provider?.apiKey?.trim()) {
      return NextResponse.json(
        { error: "请先在右上角设置中填写 API Key" },
        { status: 400 }
      );
    }

    const rules = voiceRulesForAudience(body.targetAudience, body.voiceRules || "");

    if (body.task === "rewrite-paragraph" || body.task === "gloss-paragraph") {
      const english = body.targetAudience === "en";
      if (!english && body.task === "gloss-paragraph") {
        return NextResponse.json({ error: "中文稿没有概要层" }, { status: 400 });
      }
      const template = english ? REWRITE_PARAGRAPH_EN : REWRITE_PARAGRAPH_ZH;
      const prompt = template
        .replaceAll("{{VOICE_RULES_EN}}", rules)
        .replaceAll("{{VOICE_RULES_ZH}}", rules)
        .replaceAll("{{ACTIVE_TITLE}}", body.articleTitle || "")
        .replaceAll("{{SECTION_HEADING}}", body.sectionHeading || "")
        .replaceAll("{{PARAGRAPH_ID}}", body.paragraphId || "p-1")
        .replaceAll("{{ACTION}}", body.userNote ? "revise" : "rewrite")
        .replaceAll("{{USER_NOTE_BLOCK}}", body.userNote ? `User note: ${body.userNote}` : "")
        .replaceAll("{{SOURCES_JSON}}", body.sourcesJson || "[]")
        .replaceAll("{{ARTICLE_CONTEXT}}", body.articleContext || body.sectionContent || "")
        .replaceAll("{{CURRENT_EN}}", body.paragraphText || body.sectionContent || "")
        .replaceAll("{{CURRENT_TEXT}}", body.paragraphText || body.sectionContent || "")
        .replaceAll("{{CURRENT_ZH_GLOSS}}", english ? body.paragraphGloss || "" : "");
      const raw = await callModel(
        body.provider,
        english ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH,
        prompt
      );
      return NextResponse.json({ paragraph: extractJson(raw), raw });
    }

    if (body.task === "angles-and-formats") {
      const prompt = [
        `用户选定了以下选题，请严格围绕这个具体主题，量身定制 4 个切入点和 4 个内容形态（绝对不要套模板废话，禁用间隔号「·」）：`,
        `主题：${body.topic}`,
        body.zhSummary ? `中文大意：${body.zhSummary}` : "",
        "",
        `4 个切入点必须分别对应：`,
        `1. type="praise"（夸/推荐/看好）`,
        `2. type="oppose"（对立/质疑/泼冷水）`,
        `3. type="review"（测评/对比/教程）`,
        `4. type="life"（结合生活/对普通人的影响）`,
        "",
        `严格只返回 JSON：`,
        `{`,
        `  "angles": [`,
        `    { "id": "a1", "type": "praise", "typeLabel": "推荐 看好", "title": "具体切入标题", "description": "一句说清怎么写" }`,
        `  ],`,
        `  "formats": [`,
        `    { "id": "f1", "mode": "industry-news", "title": "具体形态名称", "description": "为什么适合用这种形态写这个主题" }`,
        `  ]`,
        `}`,
      ].join("\n");

      const raw = await callModel(
        body.provider,
        "你是顶级 X 爆款选题策划，禁用间隔号和 AI 腔，只返回合法 JSON。",
        prompt
      );
      const parsed = extractJson(raw) as {
        angles?: Array<{
          id: string;
          type: "praise" | "oppose" | "review" | "life";
          typeLabel: string;
          title: string;
          description: string;
        }>;
        formats?: Array<{
          id: string;
          mode: "rewrite" | "tool-review" | "industry-news" | "agent-review";
          title: string;
          description: string;
        }>;
      } | null;

      if (!parsed?.angles) {
        return NextResponse.json(
          { error: "AI 返回格式异常 请重试" },
          { status: 502 }
        );
      }

      return NextResponse.json({
        angles: parsed.angles.map((a, i) => ({
          ...a,
          id: a.id || `ai-angle-${i}`,
          title: sanitizeVoiceText(a.title),
          description: sanitizeVoiceText(a.description),
        })),
        formats: (parsed.formats ?? []).map((f, i) => ({
          ...f,
          id: f.id || `ai-fmt-${i}`,
          title: sanitizeVoiceText(f.title),
          description: sanitizeVoiceText(f.description),
        })),
      });
    }

    if (body.task === "tailor-formats") {
      const prompt = [
        `用户已经选定了主题和切入方向，请严格结合这两者，量身定制 4 个最适合 X 平台出爆款的内容形态方案，并把你最推荐的第 1 名排在数组最前面（禁用间隔号「·」和 AI 腔）：`,
        `主题：${body.topic || ""}`,
        body.zhSummary ? `中文大意：${body.zhSummary}` : "",
        body.selectedAngle
          ? `用户选定的切入方向：${body.selectedAngle}`
          : "切入方向：由你自动判断最犀利的角度",
        "",
        `mode 只能从 "industry-news" | "tool-review" | "agent-review" | "rewrite" 中选。`,
        `严格只返回 JSON：`,
        `{`,
        `  "formats": [`,
        `    { "id": "fmt-1", "mode": "industry-news", "title": "具体定制形态名称", "description": "结合当前主题与方向，说清文章怎么展开、为什么最容易爆" }`,
        `  ]`,
        `}`,
      ]
        .filter(Boolean)
        .join("\n");

      const raw = await callModel(
        body.provider,
        "你是顶级 X 长文主编，擅长为具体选题与切入方向定制最匹配的文章形态与结构，禁用间隔号，只返回合法 JSON。",
        prompt
      );
      const parsed = extractJson(raw) as {
        formats?: Array<{
          id?: string;
          mode: "rewrite" | "tool-review" | "industry-news" | "agent-review";
          title: string;
          description: string;
        }>;
      } | null;

      if (!parsed?.formats || parsed.formats.length === 0) {
        return NextResponse.json(
          { error: "AI 定制形态失败 请重试" },
          { status: 502 }
        );
      }

      return NextResponse.json({
        formats: parsed.formats.slice(0, 4).map((f, i) => ({
          id: f.id || `ai-fmt-${i + 1}`,
          mode:
            f.mode === "rewrite" ||
            f.mode === "tool-review" ||
            f.mode === "agent-review" ||
            f.mode === "industry-news"
              ? f.mode
              : "industry-news",
          title: sanitizeVoiceText(f.title),
          description: sanitizeVoiceText(f.description),
        })),
      });
    }

    if (body.task === "summarize-topics") {
      const list = (body.topics ?? []).slice(0, 15);
      const prompt = [
        `请把下面这些热点标题逐条总结成一句干练的中文大意（说人话 禁用间隔号），并按在 X 平台写长文的流量潜力给出 60 到 99 的推荐分（recommendScore）：`,
        JSON.stringify(list),
        "",
        `严格只返回 JSON 数组：[{"id":"...","zhSummary":"一句中文大意","recommendScore":92}]`,
      ].join("\n");

      const raw = await callModel(
        body.provider,
        "你是中文科技与财经编辑，只返回 JSON 数组，禁用间隔号。",
        prompt
      );
      const parsed = extractJson(raw) as Array<{
        id: string;
        zhSummary: string;
        recommendScore: number;
      }> | null;

      if (!Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "总结解析失败 请重试" },
          { status: 502 }
        );
      }
      return NextResponse.json({
        summaries: parsed.map((item) => ({
          id: item.id,
          zhSummary: sanitizeVoiceText(String(item.zhSummary || "")),
          recommendScore: Number(item.recommendScore) || 80,
        })),
      });
    }

    if (body.task === "section-assist") {
      const english = body.targetAudience === "en";
      const actionMap = english
        ? {
            continue:
              "Continue this section by about 220 to 380 English words. Add the method, the steps, and the failure point. Do not repeat. Do not build a tidy triad.",
            "add-opinion": `Fold this judgment into the section and develop the method in about 250 to 420 English words: "${
              body.userOpinion || ""
            }"`,
            rewrite:
              "Rewrite this section in about 280 to 450 English words. Keep verified facts. One claim, short paragraphs, concrete steps, no AI cadence.",
          }
        : {
            continue:
              "顺着当前段落继续往深处续写扩充 400 到 650 字，重点补充具体方法步骤、可落地操作细节、排查避坑点与验收标准，不要重复前文，不要整齐分点。",
            "add-opinion": `把我的这个新观点自然揉进这一段并充分展开（约 350 到 550 字），补充对应方法论或实操验证细节：「${
              body.userOpinion || ""
            }」`,
            rewrite:
              "换一个更有冲击力的角度重写这一整段（500 到 700 字），保留事实并强化方法拆解与实操细节，语气干练犀利，不要整齐排比。",
          };
      const instruction = actionMap[body.action ?? "continue"];
      const prompt = [
        `文章主标题：${body.articleTitle || ""}`,
        `当前段落小标题：${body.sectionHeading || ""}`,
        `当前段落内容：\n${body.sectionContent || ""}`,
        body.referenceInput
          ? `参考素材：\n${body.referenceInput.slice(0, 1500)}`
          : "",
        "",
        `任务：${instruction}`,
        `只输出更新后的段落正文纯文本（段间留空行），不要加解释，不要用间隔号「·」。`,
      ].join("\n");

      const raw = await callModel(
        body.provider,
        english ? `${SYSTEM_PROMPT_EN}\n\n${rules}` : `${SYSTEM_PROMPT_ZH}\n\n${rules}`,
        prompt,
        { timeoutMs: 120000, maxOutputTokens: 8192 }
      );
      const text = sanitizeVoiceText(raw);
      return NextResponse.json({ content: text });
    }

    if (body.task === "localize-article" && body.articlePayload) {
      const toEnglish = body.targetLanguage === "en";
      const chineseAudience = body.targetLanguage === "zh-TW" ? "zh-TW" : "zh-CN";
      const audienceRules = voiceRulesForAudience(
        toEnglish ? "en" : chineseAudience,
        body.voiceRules || ""
      );
      const scriptRule = toEnglish ? "" : scriptRuleFor(chineseAudience);
      const stripped = {
        activeTitle: body.articlePayload.activeTitle,
        intro: body.articlePayload.intro,
        sections: body.articlePayload.sections.map((section) => ({
          heading: section.heading,
          content: section.content,
          imageCaption: section.imageCaption,
        })),
        cta: body.articlePayload.cta,
      };
      const targetDesc = toEnglish
        ? "an idiomatic English X Article. The English body must be strictly longer than 3000 English words (3001 or more). If the source is shorter, expand the method, the steps, and the failure points until it clears that gate. Do not return a shorter article. Add a Simplified Chinese zhGloss for every paragraph. Do not publish the gloss. Do not stitch any previous gloss into the English body."
        : body.targetLanguage === "zh-TW"
        ? "地道繁體中文。正文漢字必須嚴格大於 3000 字（至少 3001 字）。原文更短時，把方法、步驟和踩坑補到超過 3000 字，不能交回兩千多字的縮寫。不要生成中文概要，也不要把原英文稿的 zhGloss 拼進正文。"
        : "地道简体中文。正文汉字必须严格大于 3000 字（至少 3001 字）。原文更短时，把方法、步骤和踩坑补到超过 3000 字，不能交回两千多字的缩写。不要生成中文概要，也不要把原英文稿的 zhGloss 拼进正文。";

      const prompt = [
        `请将以下文章正文以及 5:2 封面图里的全部文字（包括主标题、副标题、角标、底部小字标签 pills 以及每张配图图注 imageCaption）全部地道改写/转换为：${targetDesc}。`,
        `口吻：`,
        audienceRules,
        `严禁删减、压缩或概括任何方法论步骤、实操细节和段落。收束用可带走的结论或今天能做的一步，不要求评论。来源 0 到 3 条，不要编链接。`,
        `封面主标题用完整 activeTitle。coverTitle 只是可选排版提示，不能覆盖 activeTitle。coverPills 用空格分隔（保留原标签数量）。`,
        "",
        JSON.stringify({
          ...stripped,
          cover: body.articlePayload.cover,
        }),
        "",
        toEnglish
          ? `严格只返回 JSON：{"activeTitle":"...","titleZhGloss":"...","intro":"...","introZhGloss":"...","sections":[{"heading":"...","headingZhGloss":"...","paragraphs":[{"id":"p-s1-1","text":"...","zhGloss":"..."}],"imageCaption":"..."}],"cta":"...","ctaZhGloss":"...","coverTitle":"...","coverSubtitle":"...","coverBadge":"...","coverPills":"..."}`
          : `严格只返回 JSON：{"activeTitle":"...","intro":"...","sections":[{"heading":"...","paragraphs":[{"id":"p-s1-1","text":"..."}],"imageCaption":"..."}],"cta":"...","coverTitle":"...","coverSubtitle":"...","coverBadge":"...","coverPills":"..."}。不要输出 zhGloss，不要把原概要写进 text。`,
      ].join("\n");

      const raw = await callModel(
        body.provider,
        toEnglish
          ? `${SYSTEM_PROMPT_EN}\n\n${audienceRules}`
          : `${SYSTEM_PROMPT_ZH}\n\n${scriptRule}\n\n${audienceRules}`,
        prompt,
        { timeoutMs: 120000, maxOutputTokens: 16384 }
      );
      const parsed = extractJson(raw) as {
        activeTitle?: string;
        titleZhGloss?: string;
        intro?: string;
        introZhGloss?: string;
        sections?: Array<{
          heading?: string;
          headingZhGloss?: string;
          content?: string;
          zhGloss?: string;
          imageCaption?: string;
          paragraphs?: Array<{ id?: string; text?: string; en?: string; zhGloss?: string }>;
        }>;
        cta?: string;
        ctaZhGloss?: string;
        coverTitle?: string;
        coverSubtitle?: string;
        coverBadge?: string;
        coverPills?: string;
      } | null;

      if (!parsed?.activeTitle) {
        return NextResponse.json(
          { error: "跨区转换解析失败 请重试" },
          { status: 502 }
        );
      }

      return NextResponse.json({
        localized: {
          titleCandidates: [sanitizeVoiceText(parsed.activeTitle)],
          activeTitle: sanitizeVoiceText(parsed.activeTitle),
          titleZhGloss: toEnglish ? parsed.titleZhGloss?.trim() || undefined : undefined,
          intro: sanitizeVoiceText(parsed.intro || ""),
          introZhGloss: toEnglish ? parsed.introZhGloss?.trim() || undefined : undefined,
          sections: (parsed.sections ?? []).map((section, index) => {
            const sourceRows =
              section.paragraphs && section.paragraphs.length > 0
                ? section.paragraphs
                : [{ text: section.content || "", zhGloss: section.zhGloss }];
            const paragraphs = sourceRows
              .map((row, rowIndex) => {
                const text = sanitizeVoiceText(row.text || row.en || "");
                if (!text) return null;
                return {
                  id: row.id || `p-s${index + 1}-${rowIndex + 1}`,
                  text,
                  zhGloss: toEnglish ? row.zhGloss?.trim() || undefined : undefined,
                };
              })
              .filter((row): row is { id: string; text: string; zhGloss: string | undefined } => Boolean(row));
            return {
              heading: sanitizeVoiceText(section.heading || ""),
              headingZhGloss: toEnglish ? section.headingZhGloss?.trim() || undefined : undefined,
              content: paragraphs.map((row) => row.text).join("\n\n"),
              imageCaption: section.imageCaption ? sanitizeVoiceText(section.imageCaption) : undefined,
              zhGloss: toEnglish
                ? paragraphs.map((row) => row.zhGloss).filter(Boolean).join("\n") || undefined
                : undefined,
              paragraphs,
            };
          }),
          cta: sanitizeVoiceText(parsed.cta || ""),
          ctaZhGloss: toEnglish ? parsed.ctaZhGloss?.trim() || undefined : undefined,
          coverTitle: parsed.coverTitle ? sanitizeVoiceText(parsed.coverTitle) : undefined,
          coverSubtitle: parsed.coverSubtitle
            ? sanitizeVoiceText(parsed.coverSubtitle)
            : undefined,
          coverBadge: parsed.coverBadge
            ? sanitizeVoiceText(parsed.coverBadge)
            : undefined,
          coverPills:
            typeof parsed.coverPills === "string"
              ? sanitizeVoiceText(parsed.coverPills)
              : undefined,
        },
      });
    }

    if (body.task === "cover-copy") {
      const english = body.targetAudience === "en";
      const prompt = english
        ? [
            "Write a new 5:2 cover for this English X Article.",
            `Title: ${body.articleTitle || body.topic || "A falsifiable claim"}`,
            body.sectionContent ? `Core: ${body.sectionContent.slice(0, 400)}` : "",
            "",
            `Return JSON only: {"title":"3 to 7 English words with an object and a judgment","subtitle":"6 to 12 English words on the stake","badge":"2 to 4 words"}`,
          ].join("\n")
        : [
            `请根据以下文章主题，生成一套全新的 5:2 封面短文案（不要重复旧文案，要短狠准有冲击力，禁用间隔号「·」）：`,
            `文章标题：${body.articleTitle || body.topic || "AI 行业深度判断"}`,
            body.sectionContent ? `核心内容：${body.sectionContent.slice(0, 400)}` : "",
            "",
            `严格只返回 JSON：{"title":"8到16字中文冲击大标题","subtitle":"12到24字中文副标题","badge":"2到8字角标"}`,
          ].join("\n");

      const raw = await callModel(
        body.provider,
        `你是爆款封面标题文案专家。禁用间隔号和 AI 腔，只返回合法 JSON。`,
        prompt
      );
      const parsed = extractJson(raw) as {
        title?: string;
        subtitle?: string;
        badge?: string;
      } | null;

      if (!parsed?.title) {
        return NextResponse.json(
          { error: "封面文案生成失败 请重试" },
          { status: 502 }
        );
      }

      return NextResponse.json({
        coverCopy: {
          title: sanitizeVoiceText(parsed.title),
          subtitle: sanitizeVoiceText(parsed.subtitle || ""),
          badge: sanitizeVoiceText(parsed.badge || "DEEP DIVE"),
        },
      });
    }

    return NextResponse.json({ error: "不支持的任务类型" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI 处理失败" },
      { status: 500 }
    );
  }
}
