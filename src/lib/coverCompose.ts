export const COVER_WIDTH = 1500;
export const COVER_HEIGHT = 600;

export interface CoverTitlePlan {
  fontSize: number;
  lines: string[];
  /** True only when the canvas itself had to drop extra lines. The published title stays full. */
  shortenedOnCanvas: boolean;
}

function charWidth(char: string, fontSize: number): number {
  return /[\u4e00-\u9fa5]/.test(char) ? fontSize : fontSize * 0.55;
}

function wrapTitle(title: string, fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const char of title) {
    const next = width + charWidth(char, fontSize);
    if (next > maxWidth && line) {
      lines.push(line);
      line = char;
      width = charWidth(char, fontSize);
    } else {
      line += char;
      width = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Plan how the full activeTitle sits on the 1500×600 cover. Does not invent a short title. */
export function planCoverTitleLines(title: string, maxWidth = 1280): CoverTitlePlan {
  const full = title.trim() || "未命名";
  let fontSize = full.length > 48 ? 36 : full.length > 28 ? 48 : 64;
  let lines = wrapTitle(full, fontSize, maxWidth);
  while (lines.length > 4 && fontSize > 28) {
    fontSize -= 4;
    lines = wrapTitle(full, fontSize, maxWidth);
  }
  if (lines.length > 4) {
    return { fontSize, lines: lines.slice(0, 4), shortenedOnCanvas: true };
  }
  return { fontSize, lines, shortenedOnCanvas: false };
}
