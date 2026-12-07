import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { exportToDocxBlob, exportToMarkdown } from "@/lib/exporter";
import { formatXArticleHtml, formatXPostBody } from "@/lib/publishing";
import { createSampleProject } from "@/lib/templates";

async function blobBytes(blob: Blob): Promise<Buffer> {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  return Buffer.from(buffer);
}

function docxXml(buffer: Buffer): string {
  let xml = "";
  let offset = 0;
  while (offset + 30 < buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString();
    const start = offset + 30 + nameLength + extraLength;
    const data = buffer.subarray(start, start + compressedSize);
    const raw = method === 0 ? data : inflateRawSync(data);
    if (name.endsWith(".xml")) xml += raw.toString("utf8");
    offset = start + compressedSize;
  }
  return xml;
}

describe("article exporter", () => {
  it("exports markdown with title, author, intro, sections, and CTA", () => {
    const project = createSampleProject();
    const md = exportToMarkdown(project, "@Tynric_carter");

    expect(md).toContain(`# ${project.activeTitle}`);
    expect(md).toContain("> 作者：@Tynric_carter");
    expect(md).toContain(`## ${project.sections[0].heading}`);
    expect(md).toContain(project.cta);
    project.titleZhGloss = "这是仅作者可见的标题概要";
    project.introZhGloss = "这是仅作者可见的引言概要";
    project.ctaZhGloss = "这是仅作者可见的收束概要";
    project.sections[0].zhGloss = "这是仅作者可见的段落概要";
    const hidden = exportToMarkdown(project, "@Tynric_carter");
    expect(hidden).not.toContain("仅作者可见");
    expect(formatXArticleHtml(project)).not.toContain("仅作者可见");
    expect(formatXPostBody(project)).not.toContain("仅作者可见");
  });

  it("generates a non-empty .docx Blob", async () => {
    const project = createSampleProject();
    project.titleZhGloss = "这是仅作者可见的标题概要";
    project.sections[0].zhGloss = "这是仅作者可见的段落概要";
    const blob = await exportToDocxBlob(project, "@Tynric_carter");

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(1000);
    const xml = docxXml(await blobBytes(blob));
    expect(xml).toContain(project.activeTitle);
    expect(xml).not.toContain("仅作者可见");
  });
});
