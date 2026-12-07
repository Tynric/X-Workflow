import { describe, expect, it } from "vitest";
import {
  extractImagePlaceholders,
  formatEvidencePlaceholder,
  resolveBodyImages,
  sortByFilename,
} from "@/lib/evidenceImages";
import { exportToMarkdown, exportToStandaloneHtml } from "@/lib/exporter";
import { createSampleProject } from "@/lib/templates";

describe("evidence image placeholders, filename mapping, and .md/.html image export", () => {
  it("formats and extracts ordered Markdown evidence image placeholders", () => {
    const p1 = formatEvidencePlaceholder(1, "实测性能对比");
    const p2 = formatEvidencePlaceholder(2, "配置界面");
    expect(p1).toBe("![实测性能对比](images/01-图一.png)");
    expect(p2).toBe("![配置界面](images/02-图二.png)");
    expect(formatEvidencePlaceholder(1, "what this shows", "en")).toBe(
      "![what this shows](images/01-figure-1.png)"
    );

    const project = createSampleProject();
    project.sections[0].content += `\n\n${p1}`;
    project.sections[1].content += `\n\n${p2}`;

    const refs = extractImagePlaceholders(project.sections);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({ index: 1, alt: "实测性能对比", path: "images/01-图一.png" });
    expect(refs[1]).toMatchObject({ index: 2, alt: "配置界面", path: "images/02-图二.png" });
  });

  it("sorts imported files naturally by filename and maps them to body placeholders", () => {
    const sorted = sortByFilename([
      { name: "10.png" },
      { name: "2.png" },
      { name: "1.png" },
    ]);
    expect(sorted.map((f) => f.name)).toEqual(["1.png", "2.png", "10.png"]);

    const project = createSampleProject();
    project.sections[0].content += "\n\n![证据图1](images/01.png)";
    project.sections[1].content += "\n\n![证据图2](images/02.png)";
    project.bodyImages = [
      { id: "b1", filename: "01-step.png", dataUrl: "data:image/png;base64,AAA" },
      { id: "b2", filename: "02-step.png", dataUrl: "data:image/png;base64,BBB" },
    ];

    const resolved = resolveBodyImages(project);
    expect(resolved).toHaveLength(2);
    expect(resolved[0]).toMatchObject({ fileName: "01-图一.png", dataUrl: "data:image/png;base64,AAA" });
    expect(resolved[1]).toMatchObject({ fileName: "02-图二.png", dataUrl: "data:image/png;base64,BBB" });
  });

  it("exports Markdown referencing images/ and standalone HTML with embedded Base64 images", () => {
    const project = createSampleProject();
    project.cover.dataUrl = "data:image/png;base64,COVERDATA";
    project.sections[0].content += "\n\n![证据图1](images/01.png)";
    project.bodyImages = [
      { id: "b1", filename: "01.png", dataUrl: "data:image/png;base64,IMG1DATA" },
    ];

    const md = exportToMarkdown(project, "@Tynric_carter");
    expect(md).toContain("images/00-cover.png");
    expect(md).toContain("![证据图1](images/01-图一.png)");
    expect(md).not.toContain("images/01.png)");

    const bare = createSampleProject();
    bare.targetAudience = "en";
    bare.sections[0].content = "Facts stay.\n\n![comparison table](images/01.png)";
    const bareMd = exportToMarkdown(bare, "@tester");
    expect(bareMd).not.toContain("images/01.png");
    expect(bareMd).not.toContain("(Figure");
    const bareHtml = exportToStandaloneHtml(bare, "@tester");
    expect(bareHtml).toContain("[Image not attached: comparison table]");
    expect(bareHtml).not.toContain("待补图");

    bare.sections[0].imageDataUrl = "data:image/png;base64,IMG1DATA";
    const withImage = exportToMarkdown(bare, "@tester");
    expect(withImage).toContain("images/01-figure-1.png");
    expect(withImage).not.toContain("images/01.png)");
    expect(resolveBodyImages(bare)[0].fileName).toBe("01-figure-1.png");

    const html = exportToStandaloneHtml(project, "@Tynric_carter");
    expect(html).toContain('src="data:image/png;base64,COVERDATA"');
    expect(html).toContain('src="data:image/png;base64,IMG1DATA"');
    expect(html).toContain("<figcaption>证据图1</figcaption>");
  });
});
