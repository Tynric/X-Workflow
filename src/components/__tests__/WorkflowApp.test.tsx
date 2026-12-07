import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowApp } from "@/components/WorkflowApp";
import { runPublishChecks } from "@/lib/publishing";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useWorkflowStore } from "@/store/useWorkflowStore";

describe("WorkflowApp full 7-upgrade experience", () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.getState().resetAllSettings();
    useWorkflowStore.getState().resetToSample();
  });

  it("recommends a topic, refines it, and does not publish a template", () => {
    render(<WorkflowApp />);
    expect(screen.getByText("建议先写")).toBeInTheDocument();
    expect(screen.getByText("中文区快捷标签（写成 X 长文，热度来自中文平台）")).toBeInTheDocument();
    expect(screen.queryByText("Where a Lean proof stops being understanding")).not.toBeInTheDocument();
    expect(screen.queryByText(/推荐 9/)).not.toBeInTheDocument();
    expect(screen.getByText("面向英文区")).toBeInTheDocument();
    fireEvent.click(screen.getByText("面向英文区"));
    expect(screen.getByText("Where a Lean proof stops being understanding")).toBeInTheDocument();
    expect(screen.queryByText("神舟返回与出舱细节")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByText("Nvidia hits pause on chip shipments to Southeast Asia")
    );
    expect(screen.getByText("把题目收束成一句")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "题目定了，生成英文长文" }));
    const filled = useWorkflowStore.getState().project;
    expect(filled.articleStatus).toBe("placeholder");
    expect(filled.topicKeyword).toContain("Nvidia");
    expect(filled.targetAudience).toBe("en");
    expect(runPublishChecks(filled).ready).toBe(false);
    expect(screen.getByText("网页版 Prompt（可直接选中复制）")).toBeInTheDocument();
    expect(screen.getAllByText("重写本段").length).toBeGreaterThan(0);
    expect(screen.getAllByText("按意见改本段").length).toBeGreaterThan(0);
  });

  it("turns a typed topic into a draft and fills a labeled web-AI paste", () => {
    render(<WorkflowApp />);
    fireEvent.change(screen.getByPlaceholderText(/自己写一个题目/), {
      target: { value: "Grok 4.5 对创作者写作流程的影响" },
    });
    fireEvent.click(screen.getByRole("button", { name: "用这个题目生成" }));

    expect(useWorkflowStore.getState().currentStep).toBe(2);
    expect(useWorkflowStore.getState().project.topicKeyword).toBe(
      "Grok 4.5 对创作者写作流程的影响"
    );
    expect(useWorkflowStore.getState().project.activeTitle).toContain("Grok 4.5");
    expect(screen.getByText("网页版 Prompt（可直接选中复制）")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/粘贴 AI 生成的/), {
      target: {
        value: `标题：Grok 4.5 把写长文的步骤压到一次对话里
备选标题：
- 创作者不该再自己排结构了
引言：模型变强之后，卡住创作者的不是没词，是没有判断。
## 写作流程被压成一次对话
判断仍然得自己下。
## 结构不是判断
模型把提纲写满，判断还是作者的。
## 出处要能打开
没有链接的数字不能进正文。
结尾：模型能把结构写满，写不满判断。
封面标题：写作流程被压扁
封面副标题：判断还是得自己下`,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "解析并填充全文" }));

    const project = useWorkflowStore.getState().project;
    expect(project.activeTitle).toBe("Grok 4.5 把写长文的步骤压到一次对话里");
    expect(project.intro).toContain("没有判断");
    expect(project.sections[0].heading).toBe("写作流程被压成一次对话");
    expect(project.sections[0].content).not.toContain("封面标题");
    expect(project.cta).toContain("写不满判断");
    expect(project.cover.title).toBe(project.activeTitle);
    expect(project.cover.subtitle).toBe("判断还是得自己下");
  });

  it("generates from a typed topic in API mode and stays a placeholder without a key", async () => {
    const topic = "本地模型能不能日更长文";
    const sentence = "这件事改变的是具体做法，不是又一个新名词。";
    const body = sentence.repeat(40);

    useSettingsStore.getState().setCollabMode("api");
    useSettingsStore.getState().updateProvider("google", {
      apiKey: "test-key-not-a-secret",
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/api/ai/generate")) {
        return new Response(
          JSON.stringify({
            draft: {
              titleCandidates: ["可发布标题"],
              activeTitle: "可发布标题",
              intro: sentence.repeat(8),
              sections: [
                { heading: "事实", content: body },
                { heading: "影响", content: body },
              ],
              cta: "格局已经改写。",
              firstReplyLinks: [],
              coverTitle: "可发布",
              coverSubtitle: "判断",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (String(url).includes("/api/tools/find-images")) {
        return new Response(
          JSON.stringify({
            ok: true,
            matchedCount: 0,
            message: "没有对题配图，已留空。发布前需要手动上传。",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowApp />);
    fireEvent.change(screen.getByPlaceholderText(/自己写一个题目/), {
      target: { value: topic },
    });
    fireEvent.click(screen.getByRole("button", { name: "用这个题目生成" }));

    await waitFor(() => {
      expect(useWorkflowStore.getState().project.activeTitle).toBe("可发布标题");
    });
    expect(useWorkflowStore.getState().currentStep).toBe(4);
    expect(useWorkflowStore.getState().project.articleStatus).toBe("draft");
    expect(useWorkflowStore.getState().project.intro).not.toContain("【提纲占位，尚未成稿】");
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/api/ai/generate"))
    ).toBe(true);
    expect(useWorkflowStore.getState().handoffNotice).toContain("已留空");

    vi.unstubAllGlobals();
    cleanup();
    useSettingsStore.getState().resetAllSettings();
    useWorkflowStore.getState().resetToSample();

    render(<WorkflowApp />);
    fireEvent.change(screen.getByPlaceholderText(/自己写一个题目/), {
      target: { value: topic },
    });
    fireEvent.click(screen.getByRole("button", { name: "用这个题目生成" }));
    const placeholder = useWorkflowStore.getState().project;
    expect(placeholder.articleStatus).toBe("placeholder");
    expect(placeholder.activeTitle).toBe(topic);
    expect(runPublishChecks(placeholder).ready).toBe(false);
    expect(screen.getAllByText("网页版 Prompt（可直接选中复制）").length).toBeGreaterThan(0);
  });

  it("renders Step 3 multi-layout/font 5:2 cover and Step 4 X Articles local asset pack", () => {
    render(<WorkflowApp />);

    // Point 6: Step 3 streamlined 5:2 cover studio (6 typography layouts + collapsible extras)
    fireEvent.click(screen.getByText("配图"));
    expect(screen.getByRole("button", { name: "一键生图" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("微调封面"));
    expect(screen.getByText("双色大字+五色药丸")).toBeInTheDocument();
    expect(screen.getByText("纯白极简+描边标签")).toBeInTheDocument();
    expect(screen.getByText("暗夜双栏大字")).toBeInTheDocument();
    expect(screen.getByText("白底双色大留白")).toBeInTheDocument();
    expect(screen.getByText("杂志衬线体")).toBeInTheDocument();
    expect(screen.getByText("重置位置")).toBeInTheDocument();
    expect(screen.getByLabelText("主标题字号")).toBeInTheDocument();
    expect(screen.getByLabelText("副标题字号")).toBeInTheDocument();
    expect(screen.getByLabelText("角标字号")).toBeInTheDocument();
    expect(screen.getByText("隐藏作者名")).toBeInTheDocument();
    expect(screen.getByText("换一版")).toBeInTheDocument();
    expect(screen.getByText("下载 5:2 封面")).toBeInTheDocument();
    expect(
      screen.getByText("进阶：上传底图 / AI 生图 / 品牌 Logo（选填）")
    ).toBeInTheDocument();

    // Point 7: Step 4 X Articles pack + 简/繁/EN conversion + pre-flight checks
    fireEvent.click(screen.getByText("发布"));
    expect(
      screen.getByText("发稿前核查（social_publishing）")
    ).toBeInTheDocument();
    expect(
      screen.getByText("中 / 英文一键 AI 切换（全文 + 5:2 封面图及小字同步更新）")
    ).toBeInTheDocument();
    expect(screen.getByText("AI 切换中文版")).toBeInTheDocument();
    expect(screen.getByText("AI 切换英文版")).toBeInTheDocument();
    expect(
      screen.getByText(
        "一键去 X 平台写文章（自动分标题 + H2 小标题 + 5:2 封面）"
      )
    ).toBeInTheDocument();
    expect(screen.getByText("单独复制主标题")).toBeInTheDocument();
    expect(screen.getByText("复制富文本正文（含 H2）")).toBeInTheDocument();
  });
});
