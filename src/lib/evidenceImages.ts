import type { ArticleProject, ArticleSection, BodyImageItem } from "@/types/workflow";

export interface ImagePlaceholderRef {
  index: number; // 1-based order across the article
  sectionId: string;
  sectionIndex: number;
  rawMatch: string;
  alt: string;
  path: string; // e.g. "images/01.png"
}

const MD_IMAGE_REGEX = /!\[([^\]]*)\]\(([^)]+)\)/g;

export function formatEvidencePlaceholder(
  index: number,
  caption?: string,
  audience?: ArticleProject["targetAudience"]
): string {
  const num = String(Math.max(1, index)).padStart(2, "0");
  const alt =
    caption?.trim() ||
    (audience === "en" ? `Figure ${index}: what this shows` : `证据图${index}：请填写说明`);
  return `![${alt}](images/${num}.png)`;
}

/**
 * Scans all article sections in order for Markdown image placeholders
 * such as `![说明](images/01.png)`.
 */
export function extractImagePlaceholders(
  sections: ArticleSection[]
): ImagePlaceholderRef[] {
  const refs: ImagePlaceholderRef[] = [];
  let counter = 0;

  sections.forEach((sec, sIdx) => {
    const text = sec.content || "";
    MD_IMAGE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MD_IMAGE_REGEX.exec(text)) !== null) {
      counter += 1;
      refs.push({
        index: counter,
        sectionId: sec.id,
        sectionIndex: sIdx,
        rawMatch: match[0],
        alt: match[1].trim() || `证据图${counter}`,
        path: match[2].trim(),
      });
    }
  });

  return refs;
}

export function sortByFilename<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    })
  );
}

export interface ResolvedBodyImage {
  order: number; // 1-based
  refPath: string; // e.g. "images/01.png"
  fileName: string; // e.g. "01.png"
  alt: string;
  dataUrl: string;
  sectionId?: string;
}

/**
 * Resolves all body images in order by matching imported `project.bodyImages`
 * (sorted by filename) against Markdown image placeholders in sections,
 * falling back to section-attached `imageDataUrl`s so nothing is lost.
 */
export function resolveBodyImages(project: ArticleProject): ResolvedBodyImage[] {
  const placeholders = extractImagePlaceholders(project.sections);
  const imported: BodyImageItem[] = project.bodyImages ?? [];

  if (placeholders.length > 0 && imported.length > 0) {
    return placeholders
      .map((ref, idx) => {
        const img = imported[idx];
        if (!img) return null;
        const cleanFileName =
          ref.path.replace(/^images\//i, "").trim() ||
          `${String(idx + 1).padStart(2, "0")}.png`;
        return {
          order: idx + 1,
          refPath: `images/${cleanFileName}`,
          fileName: cleanFileName,
          alt: ref.alt,
          dataUrl: img.dataUrl,
          sectionId: ref.sectionId,
        } satisfies ResolvedBodyImage;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }

  if (imported.length > 0) {
    return imported.map((img, idx) => {
      const extMatch = img.filename.match(/\.(png|jpe?g|webp)$/i);
      const ext = extMatch ? extMatch[1].toLowerCase().replace("jpeg", "jpg") : "png";
      const fileName = `${String(idx + 1).padStart(2, "0")}.${ext}`;
      return {
        order: idx + 1,
        refPath: `images/${fileName}`,
        fileName,
        alt: img.filename.replace(/\.[^.]+$/, ""),
        dataUrl: img.dataUrl,
      };
    });
  }

  // Fallback to section-attached screenshots
  const fromSections: ResolvedBodyImage[] = [];
  let counter = 0;
  for (const sec of project.sections) {
    if (!sec.imageDataUrl) continue;
    counter += 1;
    const extMatch = sec.imageDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);/i);
    const ext = extMatch
      ? extMatch[1].toLowerCase().replace("jpeg", "jpg")
      : "png";
    const fileName = `${String(counter).padStart(2, "0")}.${ext}`;
    fromSections.push({
      order: counter,
      refPath: `images/${fileName}`,
      fileName,
        alt:
          sec.imageCaption?.trim() ||
          sec.heading.trim() ||
          (project.targetAudience === "en" ? `Figure ${counter}: what this shows` : `证据图${counter}`),
      dataUrl: sec.imageDataUrl,
      sectionId: sec.id,
    });
  }
  return fromSections;
}
