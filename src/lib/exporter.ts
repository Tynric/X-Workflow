import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import { resolveBodyImages } from "@/lib/evidenceImages";
import { figureImageFileName } from "@/lib/publishing";
import type { ArticleProject } from "@/types/workflow";

const MD_IMAGE = /!\[([^\]]*)\]\(([^)]+)\)/g;

function rewriteMarkdownImages(
  content: string,
  hasImage: boolean,
  audience: ArticleProject["targetAudience"],
  figureNumber: number
): { text: string; usedImage: boolean } {
  let usedImage = false;
  const text = content.replace(MD_IMAGE, (_match, alt: string) => {
    if (!hasImage || usedImage) return "";
    usedImage = true;
    const label = alt.trim() || (audience === "en" ? "what this shows" : "证据图");
    return `![${label}](images/${figureImageFileName(figureNumber, audience)})`;
  });
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), usedImage };
}

export function exportToMarkdown(
  project: ArticleProject,
  authorHandle?: string
): string {
  const lines: string[] = [];
  const title = project.activeTitle.trim() || "未命名 X 长文";
  const isEnglish = project.targetAudience === "en";
  lines.push(`# ${title}`);
  if (authorHandle?.trim()) {
    lines.push(
      isEnglish
        ? `> Author: ${authorHandle.trim()}`
        : `> 作者：${authorHandle.trim()}`
    );
  }
  lines.push("");

  const coverDataUrl = project.cover.dataUrl || project.cover.aiBgDataUrl;
  if (coverDataUrl) {
    lines.push(`![${title}](images/00-cover.png)`);
    lines.push("");
  }

  if (project.intro.trim()) {
    lines.push(project.intro.trim());
    lines.push("");
  }

  const resolvedImages = resolveBodyImages(project);
  let figureNumber = 0;

  for (const section of project.sections) {
    if (section.heading.trim()) {
      lines.push(`## ${section.heading.trim()}`);
      lines.push("");
    }
    const hasImage = Boolean(
      section.imageDataUrl || resolvedImages.some((image) => image.sectionId === section.id)
    );
    const nextFigure = figureNumber + 1;
    const content = section.content.trim();
    const rewritten = content
      ? rewriteMarkdownImages(content, hasImage, project.targetAudience, nextFigure)
      : { text: "", usedImage: false };
    if (rewritten.text) {
      lines.push(rewritten.text);
      lines.push("");
    }
    if (hasImage && !rewritten.usedImage) {
      const alt =
        section.imageCaption?.trim() ||
        section.heading.trim() ||
        (isEnglish ? `Figure ${nextFigure}: what this shows` : `证据图${nextFigure}`);
      lines.push(`![${alt}](images/${figureImageFileName(nextFigure, project.targetAudience)})`);
      lines.push("");
    }
    if (hasImage) figureNumber += 1;
  }

  if (project.cta.trim()) {
    lines.push("---");
    lines.push("");
    lines.push(project.cta.trim());
    lines.push("");
  }

  const keyLinks = (project.firstReplyLinks ?? []).filter(Boolean).slice(0, 3);
  if (keyLinks.length > 0) {
    lines.push("## 参考出处");
    lines.push("");
    for (const link of keyLinks) {
      lines.push(`- ${link}`);
    }
  }

  return lines.join("\n").trim() + "\n";
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a self-contained HTML file with cover and all body images embedded
 * as Base64 data URLs so images render immediately without external dependencies.
 */
export function exportToStandaloneHtml(
  project: ArticleProject,
  authorHandle?: string
): string {
  const title = project.activeTitle.trim() || "未命名 X 长文";
  const isEnglish = project.targetAudience === "en";
  const resolvedImages = resolveBodyImages(project);
  let figureNumber = 0;

  const bodyParts: string[] = [];
  bodyParts.push(`<h1>${escapeHtmlAttr(title)}</h1>`);
  if (authorHandle?.trim()) {
    bodyParts.push(
      `<p class="author">作者：${escapeHtmlAttr(authorHandle.trim())}</p>`
    );
  }

  const coverDataUrl = project.cover.dataUrl || project.cover.aiBgDataUrl;
  if (coverDataUrl) {
    bodyParts.push(
      `<figure class="cover"><img src="${coverDataUrl}" alt="${escapeHtmlAttr(
        title
      )}" /></figure>`
    );
  }

  if (project.intro.trim()) {
    for (const para of project.intro.trim().split(/\n+/)) {
      if (para.trim()) bodyParts.push(`<p>${escapeHtmlAttr(para.trim())}</p>`);
    }
  }

  for (const section of project.sections) {
    if (section.heading.trim()) {
      bodyParts.push(`<h2>${escapeHtmlAttr(section.heading.trim())}</h2>`);
    }
    const content = section.content.trim();
    const hasInlinePlaceholder = /!\[[^\]]*\]\([^)]+\)/.test(content);
    let usedSectionImage = false;
    if (content) {
      for (const line of content.split(/\n+/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
        if (imgMatch) {
          const alt = imgMatch[1].trim() || (isEnglish ? "what this shows" : "证据图");
          const matched = resolvedImages.find((img) => img.sectionId === section.id);
          const dataUrl = section.imageDataUrl || matched?.dataUrl;
          if (dataUrl && !usedSectionImage) {
            usedSectionImage = true;
            figureNumber += 1;
            bodyParts.push(
              `<figure><img src="${dataUrl}" alt="${escapeHtmlAttr(
                alt
              )}" /><figcaption>${escapeHtmlAttr(alt)}</figcaption></figure>`
            );
          } else {
            bodyParts.push(
              `<p>${escapeHtmlAttr(
                isEnglish ? `[Image not attached: ${alt}]` : `[待补图：${alt}]`
              )}</p>`
            );
          }
        } else {
          bodyParts.push(`<p>${escapeHtmlAttr(trimmed)}</p>`);
        }
      }
    }
    if (!hasInlinePlaceholder && section.imageDataUrl) {
      figureNumber += 1;
      const matched =
        resolvedImages.find((img) => img.sectionId === section.id) ??
        resolvedImages[figureNumber - 1];
      const alt =
        section.imageCaption?.trim() ||
        section.heading.trim() ||
        (isEnglish ? `Figure ${figureNumber}: what this shows` : `证据图${figureNumber}`);
      bodyParts.push(
        `<figure><img src="${
          matched?.dataUrl || section.imageDataUrl
        }" alt="${escapeHtmlAttr(alt)}" /><figcaption>${escapeHtmlAttr(
          alt
        )}</figcaption></figure>`
      );
    }
  }

  if (project.cta.trim()) {
    bodyParts.push(`<hr />`);
    for (const para of project.cta.trim().split(/\n+/)) {
      if (para.trim()) bodyParts.push(`<p>${escapeHtmlAttr(para.trim())}</p>`);
    }
  }

  const keyLinks = (project.firstReplyLinks ?? []).filter(Boolean).slice(0, 3);
  if (keyLinks.length > 0) {
    bodyParts.push(`<h2>参考出处</h2><ul>`);
    for (const link of keyLinks) {
      const safe = escapeHtmlAttr(link);
      bodyParts.push(`<li><a href="${safe}">${safe}</a></li>`);
    }
    bodyParts.push(`</ul>`);
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlAttr(title)}</title>
  <style>
    body { max-width: 780px; margin: 40px auto; padding: 0 20px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; color: #18181b; line-height: 1.75; }
    h1 { font-size: 28px; line-height: 1.3; margin-bottom: 8px; }
    h2 { font-size: 20px; margin-top: 32px; margin-bottom: 12px; }
    .author { color: #71717a; font-size: 14px; margin-top: 0; }
    figure { margin: 20px 0; text-align: center; }
    figure img { max-width: 100%; border-radius: 12px; border: 1px solid #e4e4e7; }
    figcaption { font-size: 12px; color: #71717a; margin-top: 6px; }
    hr { border: none; border-top: 1px solid #e4e4e7; margin: 28px 0; }
  </style>
</head>
<body>
${bodyParts.join("\n")}
</body>
</html>
`;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) return null;
  const base64 = match[2];
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildDocxDocument(
  project: ArticleProject,
  authorHandle?: string
): Document {
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      text: project.activeTitle.trim() || "未命名 X 长文",
      heading: HeadingLevel.TITLE,
      spacing: { after: 200 },
    })
  );

  if (authorHandle?.trim()) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `作者：${authorHandle.trim()}`,
            color: "666666",
            size: 20,
          }),
        ],
        spacing: { after: 240 },
      })
    );
  }

  if (project.cover.dataUrl) {
    const coverBytes = dataUrlToUint8Array(project.cover.dataUrl);
    if (coverBytes) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              type: "png",
              data: coverBytes,
              transformation: {
                width: 600,
                height: 240,
              },
            }),
          ],
          spacing: { after: 280 },
        })
      );
    }
  }

  if (project.intro.trim()) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: project.intro.trim(), size: 22 })],
        spacing: { after: 240 },
      })
    );
  }

  for (const section of project.sections) {
    if (section.heading.trim()) {
      children.push(
        new Paragraph({
          text: section.heading.trim(),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 120 },
        })
      );
    }

    if (section.content.trim()) {
      for (const para of section.content.split(/\n+/)) {
        if (!para.trim()) continue;
        children.push(
          new Paragraph({
            children: [new TextRun({ text: para.trim(), size: 22 })],
            spacing: { after: 160 },
          })
        );
      }
    }

    if (section.imageDataUrl) {
      const imgBytes = dataUrlToUint8Array(section.imageDataUrl);
      if (imgBytes) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                type: "png",
                data: imgBytes,
                transformation: {
                  width: 560,
                  height: 315,
                },
              }),
            ],
            spacing: { after: 100 },
          })
        );
      }
    }

    if (section.imageCaption?.trim()) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: section.imageCaption.trim(),
              italics: true,
              color: "666666",
              size: 18,
            }),
          ],
          spacing: { after: 200 },
        })
      );
    }
  }

  if (project.cta.trim()) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: project.cta.trim(),
            bold: true,
            size: 22,
          }),
        ],
        spacing: { before: 240, after: 120 },
      })
    );
  }

  return new Document({
    sections: [{ children }],
  });
}

export async function exportToDocxBlob(
  project: ArticleProject,
  authorHandle?: string
): Promise<Blob> {
  const doc = buildDocxDocument(project, authorHandle);
  return Packer.toBlob(doc);
}
