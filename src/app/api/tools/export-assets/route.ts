import { execFile } from "child_process";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import {
  buildChineseExportDirName,
  formatFigureFileStem,
  parseDataUrlImage,
} from "@/lib/publishing";
import { needsChineseTranslation, translateSingleToZh } from "@/lib/topicSummary";

interface ExportAssetsBody {
  title: string;
  bodyText: string;
  markdownContent?: string;
  htmlContent?: string;
  firstReplyLinks: string[];
  coverDataUrl?: string;
  sectionImages: Array<{ index: number; heading: string; dataUrl: string }>;
  imagesDirFiles?: Array<{ fileName: string; dataUrl: string }>;
  openInFinder?: boolean;
  targetAudience?: "zh-CN" | "zh-TW" | "en";
}

function decodeBase64Image(
  dataUrl: string
): { buffer: Buffer; ext: "png" | "jpg" | "webp" } | null {
  const parsed = parseDataUrlImage(dataUrl);
  if (!parsed) return null;
  return {
    buffer: Buffer.from(parsed.base64, "base64"),
    ext: parsed.ext,
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ExportAssetsBody;
    const rawTitle = (body.title || "未命名文章").trim();
    const chineseTitle = needsChineseTranslation(rawTitle)
      ? (await translateSingleToZh(rawTitle, 2200)) || rawTitle
      : rawTitle;
    const dirName = buildChineseExportDirName(chineseTitle);
    const exportDir = path.join(process.cwd(), "exports", dirName);

    await mkdir(exportDir, { recursive: true });

    const savedFiles: string[] = [];

    await writeFile(
      path.join(exportDir, "正文全文.txt"),
      body.bodyText || "",
      "utf-8"
    );
    savedFiles.push("正文全文.txt");

    if (body.markdownContent) {
      await writeFile(
        path.join(exportDir, "文章.md"),
        body.markdownContent,
        "utf-8"
      );
      savedFiles.push("文章.md");
    }

    if (body.htmlContent) {
      await writeFile(
        path.join(exportDir, "文章-内嵌图片.html"),
        body.htmlContent,
        "utf-8"
      );
      savedFiles.push("文章-内嵌图片.html");
    }

    if (body.firstReplyLinks?.length > 0) {
      await writeFile(
        path.join(exportDir, "关键参考链接.txt"),
        body.firstReplyLinks.slice(0, 3).join("\n"),
        "utf-8"
      );
      savedFiles.push("关键参考链接.txt");
    }

    const needImagesDir =
      Boolean(body.markdownContent) || (body.imagesDirFiles?.length ?? 0) > 0;
    const imagesDir = path.join(exportDir, "images");
    if (needImagesDir) {
      await mkdir(imagesDir, { recursive: true });
    }

    if (body.coverDataUrl) {
      const decoded = decodeBase64Image(body.coverDataUrl);
      if (decoded) {
        const coverName = `00-封面-5比2.${decoded.ext}`;
        await writeFile(path.join(exportDir, coverName), decoded.buffer);
        savedFiles.push(coverName);
        if (needImagesDir) {
          await writeFile(path.join(imagesDir, "00-cover.png"), decoded.buffer);
          savedFiles.push("images/00-cover.png");
        }
      }
    }

    if (body.imagesDirFiles && body.imagesDirFiles.length > 0) {
      for (const item of body.imagesDirFiles) {
        const decoded = decodeBase64Image(item.dataUrl);
        if (!decoded) continue;
        const safeName = path.basename(item.fileName || "image.png");
        await writeFile(path.join(imagesDir, safeName), decoded.buffer);
        savedFiles.push(`images/${safeName}`);
      }
    }

    let figCounter = 0;
    for (const img of body.sectionImages ?? []) {
      const decoded = decodeBase64Image(img.dataUrl);
      if (!decoded) continue;
      figCounter += 1;
      const filename = `${formatFigureFileStem(figCounter, body.targetAudience)}.${decoded.ext}`;
      await writeFile(path.join(exportDir, filename), decoded.buffer);
      savedFiles.push(filename);
    }

    // Automatically open the exported folder in Finder on macOS so user can drag images straight into X
    if (body.openInFinder !== false && process.platform === "darwin") {
      execFile("open", [exportDir], () => {
        // non-blocking
      });
    }

    return NextResponse.json({
      ok: true,
      exportDir,
      savedFiles,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "导出本地发布包失败" },
      { status: 500 }
    );
  }
}
