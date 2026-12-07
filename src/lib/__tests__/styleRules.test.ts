import { describe, expect, it } from "vitest";
import {
  DEFAULT_VOICE_RULES,
  checkVoiceViolations,
  sanitizeVoiceText,
} from "@/lib/styleRules";

describe("voice rules & anti-AI-slop linter", () => {
  it("includes key user voice rules", () => {
    expect(DEFAULT_VOICE_RULES).toContain("禁用间隔号「·」");
    expect(DEFAULT_VOICE_RULES).toContain("禁止铺垫开场");
    expect(DEFAULT_VOICE_RULES).toContain("首评链接");
    expect(DEFAULT_VOICE_RULES).not.toContain("中文 X 科技博主");
  });

  it("strips middle dots and forbidden AI-slop openers", () => {
    const dirty = "先说人话：OpenAI · Anthropic 都在抢桌面入口";
    const clean = sanitizeVoiceText(dirty);
    expect(clean).not.toContain("·");
    expect(clean).not.toContain("先说人话");
    expect(clean).toBe("OpenAI Anthropic 都在抢桌面入口");
  });

  it("detects voice violations accurately", () => {
    const warnings = checkVoiceViolations(
      "不得不说 OpenAI · 新模型很强，你怎么看？评论区聊聊"
    );
    expect(warnings.map((w) => w.rule)).toEqual([
      "禁用间隔号",
      "禁止铺垫表态",
      "结尾收束规范",
      "中文套话",
    ]);
    expect(checkVoiceViolations("这篇只是赋能一下。").map((item) => item.rule)).toContain(
      "中文用词提示"
    );
    expect(checkVoiceViolations("这篇只是赋能一下。").map((item) => item.rule)).not.toContain(
      "中文套话"
    );
    expect(
      checkVoiceViolations("据悉先说人话，你怎么看。").map((item) => item.rule)
    ).toContain("中文套话");

    expect(
      checkVoiceViolations("这件事严重在入口被操作系统直接接管 第三方工具活不下去")
    ).toEqual([]);
  });

  it("flags an English cluster of three tells and only hints at one banned word", () => {
    const one = checkVoiceViolations("The patch still needs a human review. Don't leverage the demo.");
    expect(one.map((warning) => warning.rule)).toContain("英文用词提示");
    expect(one.map((warning) => warning.rule)).not.toContain("英文套话");

    const cluster = checkVoiceViolations(
      "Let's dive in. It's not a tool, it's a mindset. Moreover, let that sink in."
    );
    expect(cluster.map((warning) => warning.rule)).toContain("英文套话");

    const bait = checkVoiceViolations("What do you think? Follow me and RT the first tweet. Certainly!");
    expect(bait.map((warning) => warning.rule)).toContain("英文套话");
    expect(bait.map((warning) => warning.rule)).toContain("结尾收束规范");

    expect(checkVoiceViolations("On Tuesday, Nvidia announced a pause.").map((item) => item.rule)).toContain(
      "英文用词提示"
    );
    expect(
      checkVoiceViolations("In conclusion, let me know in the comments. What do you think?").map(
        (item) => item.rule
      )
    ).toEqual(expect.arrayContaining(["英文套话", "结尾收束规范"]));

    const vagueClose = checkVoiceViolations("Thoughts?");
    expect(vagueClose.map((warning) => warning.rule)).toContain("结尾收束规范");
    expect(vagueClose.map((warning) => warning.rule)).not.toContain("英文套话");

    const tiedQuestion = checkVoiceViolations(
      "Would you ship the patch that still fails the existing test?"
    );
    expect(tiedQuestion.map((warning) => warning.rule)).not.toContain("结尾收束规范");

    expect(sanitizeVoiceText("Para one.\n\nPara two still stands.")).toBe(
      "Para one.\n\nPara two still stands."
    );
    const cleaned = sanitizeVoiceText("Let's dive in. Gemini's toolchain change is the story.");
    expect(cleaned.toLowerCase()).not.toContain("dive in");
    expect(cleaned).toContain("Gemini's toolchain change is the story");
  });
});
