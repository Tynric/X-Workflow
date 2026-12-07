import {
  getLayoutPreset,
  parseCoverPills,
  RING_DOT_COLORS,
  splitTwoToneTitle,
  TIER_PILL_COLORS,
} from "@/lib/coverLayouts";
import type { CoverConfig, CoverFont, CoverTheme } from "@/types/workflow";

const THEME_PALETTES: Record<
  CoverTheme,
  { bgFrom: string; bgTo: string; text: string; subText: string; accent: string }
> = {
  "pure-white": {
    bgFrom: "#ffffff",
    bgTo: "#ffffff",
    text: "#18181b",
    subText: "#71717a",
    accent: "#E04F3E",
  },
  "midnight-glow": {
    bgFrom: "#0A0E1A",
    bgTo: "#05070D",
    text: "#ffffff",
    subText: "#94a3b8",
    accent: "#818cf8",
  },
  obsidian: {
    bgFrom: "#111215",
    bgTo: "#18181b",
    text: "#ffffff",
    subText: "#a1a1aa",
    accent: "#f59e0b",
  },
  "minimal-light": {
    bgFrom: "#ffffff",
    bgTo: "#eef2ff",
    text: "#18181b",
    subText: "#52525b",
    accent: "#4f46e5",
  },
  "cyber-blue": {
    bgFrom: "#0f172a",
    bgTo: "#1e3a8a",
    text: "#ffffff",
    subText: "#cbd5e1",
    accent: "#38bdf8",
  },
  "sunset-grid": {
    bgFrom: "#18181b",
    bgTo: "#7c2d12",
    text: "#ffffff",
    subText: "#fed7aa",
    accent: "#fb923c",
  },
};

const FONT_FAMILIES: Record<CoverFont, string> = {
  sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
  serif: '"Songti SC", "Noto Serif SC", Georgia, serif',
  mono: '"SF Mono", Menlo, Consolas, monospace',
  impact: '"PingFang SC", "Hiragino Sans GB", Impact, sans-serif',
};

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapCoverText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const tokens = text.match(/[A-Za-z0-9'’-]+\s*|./g) ?? Array.from(text);
  const lines: string[] = [];
  let line = "";
  for (const tok of tokens) {
    const test = line + tok;
    if (ctx.measureText(test.trimEnd()).width > maxWidth && line.trim().length > 0) {
      lines.push(line.trimEnd());
      line = tok.trimStart();
    } else {
      line = test;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.slice(0, 3);
}

/**
 * Renders the 1500x600 5:2 cover PNG offscreen so switching between Chinese
 * and English on Step 4 immediately refreshes the cover image (including
 * title, subtitle, badge, and bottom pill labels) without visiting Step 3.
 */
export async function renderCoverOffscreen(
  cover: CoverConfig,
  authorHandle: string
): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const W = 1500;
  const H = 600;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const theme = THEME_PALETTES[cover.theme] ?? THEME_PALETTES["pure-white"];
  const layout = cover.layout ?? "tier-verdict";
  const preset = getLayoutPreset(layout);
  const fontFamily = FONT_FAMILIES[cover.font ?? "sans"] ?? FONT_FAMILIES.sans;

  const bgImg = cover.aiBgDataUrl ? await loadImage(cover.aiBgDataUrl) : null;
  const logoImg = cover.brandLogoDataUrl
    ? await loadImage(cover.brandLogoDataUrl)
    : null;
  const hasPhotoBg = Boolean(bgImg);

  if (bgImg) {
    const targetRatio = W / H;
    const imgRatio = bgImg.naturalWidth / bgImg.naturalHeight;
    let sx = 0;
    let sy = 0;
    let sw = bgImg.naturalWidth;
    let sh = bgImg.naturalHeight;
    if (imgRatio > targetRatio) {
      sw = bgImg.naturalHeight * targetRatio;
      sx = (bgImg.naturalWidth - sw) / 2;
    } else {
      sh = bgImg.naturalWidth / targetRatio;
      sy = (bgImg.naturalHeight - sh) / 2;
    }
    ctx.drawImage(bgImg, sx, sy, sw, sh, 0, 0, W, H);
  } else {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.bgFrom);
    grad.addColorStop(1, theme.bgTo);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  if (!cover.hideText) {
    const textColor = hasPhotoBg ? "#ffffff" : theme.text;
    const subColor = hasPhotoBg ? "#e4e4e7" : theme.subText;

    if (hasPhotoBg) {
      const scrim = ctx.createLinearGradient(0, 0, W, H);
      scrim.addColorStop(0, "rgba(9,9,11,0.72)");
      scrim.addColorStop(0.6, "rgba(9,9,11,0.45)");
      scrim.addColorStop(1, "rgba(9,9,11,0.28)");
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);
    }

    const titleX = cover.titleX ?? preset.titleX;
    const titleY = cover.titleY ?? preset.titleY;
    const subtitleX = cover.subtitleX ?? preset.subtitleX;
    const subtitleY = cover.subtitleY ?? preset.subtitleY;
    const badgeX = cover.badgeX ?? preset.badgeX;
    const badgeY = cover.badgeY ?? preset.badgeY;
    const titleSize = cover.titleSize ?? preset.titleSize;
    const subtitleSize = cover.subtitleSize ?? 28;
    const badgeSize = cover.badgeSize ?? 22;

    if (layout === "left-editorial") {
      ctx.fillStyle = theme.accent;
      ctx.fillRect(80, 96, 8, 408);
    } else if (layout === "split-card" && !hasPhotoBg) {
      ctx.fillStyle = theme.accent;
      ctx.globalAlpha = 0.1;
      ctx.fillRect(W - 440, 0, 440, H);
      ctx.globalAlpha = 1;
    } else if (layout === "minimal-quote") {
      ctx.fillStyle = theme.accent;
      ctx.fillRect(100, 120, 72, 6);
    } else if (layout === "dark-app-split") {
      const glow = ctx.createRadialGradient(260, 290, 20, 260, 290, 320);
      glow.addColorStop(0, "rgba(129, 140, 248, 0.22)");
      glow.addColorStop(1, "rgba(129, 140, 248, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 620, H);
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.fillRect(375, 110, 2, 380);
    } else if (layout === "light-logo-split") {
      ctx.fillStyle = hasPhotoBg ? "rgba(255,255,255,0.28)" : "#e4e4e7";
      ctx.fillRect(120, 396, W - 240, 2);
    } else if (layout === "dark-rings") {
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(titleX, titleY + 42, 140, 5);
    } else if (layout === "editorial-grid") {
      if (!hasPhotoBg) {
        ctx.fillStyle = "rgba(24,24,27,0.07)";
        for (let gx = 48; gx < W - 40; gx += 32) {
          for (let gy = 48; gy < H - 40; gy += 32) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.strokeStyle = hasPhotoBg ? "rgba(255,255,255,0.25)" : "#e4e4e7";
      ctx.lineWidth = 2;
      ctx.strokeRect(48, 44, W - 96, H - 88);
      ctx.fillStyle = hasPhotoBg ? "rgba(255,255,255,0.25)" : "#e4e4e7";
      ctx.fillRect(130, 388, W - 260, 2);
    }

    const align = preset.align;

    if (!cover.hideBadge && cover.badge.trim()) {
      ctx.fillStyle = layout === "dark-app-split" ? theme.accent : subColor;
      ctx.font =
        layout === "dark-app-split"
          ? `700 ${Math.max(badgeSize, 26)}px ${fontFamily}`
          : `600 ${badgeSize}px ${fontFamily}`;
      ctx.textAlign = align;
      const badgeText =
        align === "center" && !cover.hideHandle
          ? `${cover.badge}   ${authorHandle}`
          : cover.badge;
      ctx.fillText(badgeText, badgeX, badgeY);
    }

    if (align !== "center" && !cover.hideHandle && authorHandle.trim()) {
      ctx.fillStyle = subColor;
      ctx.font = `600 ${badgeSize}px ${fontFamily}`;
      ctx.textAlign = "right";
      ctx.fillText(authorHandle, W - 90, 96);
    }

    if (!cover.hideTitle && cover.title.trim()) {
      const titleWeight = cover.font === "impact" ? "900" : "800";
      ctx.font = `${titleWeight} ${titleSize}px ${fontFamily}`;
      ctx.textAlign = align;
      const maxWidth =
        layout === "dark-app-split"
          ? 960
          : layout === "split-card"
          ? 840
          : align === "center"
          ? 1240
          : 1220;

      const useTwoTone =
        layout === "tier-verdict" ||
        layout === "outline-pills" ||
        layout === "light-logo-split";
      const lines = useTwoTone
        ? splitTwoToneTitle(cover.title).filter(Boolean)
        : wrapCoverText(ctx, cover.title, maxWidth);

      const lineHeight = Math.round(titleSize * 1.24);
      lines.forEach((line, i) => {
        ctx.fillStyle =
          useTwoTone && i === 1 && !hasPhotoBg ? theme.accent : textColor;
        ctx.fillText(line, titleX, titleY + i * lineHeight);
      });
    }

    if (!cover.hideSubtitle && cover.subtitle.trim()) {
      ctx.fillStyle =
        layout === "dark-rings" && !hasPhotoBg ? "#f59e0b" : subColor;
      ctx.font = `500 ${subtitleSize}px ${fontFamily}`;
      ctx.textAlign = align;
      ctx.fillText(cover.subtitle, subtitleX, subtitleY);
    }

    const displayPills = parseCoverPills(cover.pills, layout);
    if (displayPills.length > 0) {
      if (layout === "tier-verdict" || layout === "outline-pills") {
        ctx.font = `700 24px ${fontFamily}`;
        const padX = 28;
        const pillH = 50;
        const gap = 16;
        const widths = displayPills.map((p) =>
          Math.max(96, Math.round(ctx.measureText(p).width) + padX * 2)
        );
        const totalW =
          widths.reduce((s, w) => s + w, 0) + gap * (displayPills.length - 1);
        let curX = Math.round((W - totalW) / 2);
        const pillY = 438;
        displayPills.forEach((pill, i) => {
          const pw = widths[i];
          ctx.beginPath();
          ctx.roundRect(curX, pillY, pw, pillH, 12);
          if (layout === "tier-verdict") {
            ctx.fillStyle = TIER_PILL_COLORS[i % TIER_PILL_COLORS.length];
            ctx.fill();
            ctx.fillStyle = "#ffffff";
          } else {
            ctx.fillStyle = hasPhotoBg ? "rgba(255,255,255,0.14)" : "#ffffff";
            ctx.fill();
            ctx.strokeStyle = hasPhotoBg ? "rgba(255,255,255,0.45)" : "#d4d4d8";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = hasPhotoBg ? "#ffffff" : "#27272a";
          }
          ctx.textAlign = "center";
          ctx.fillText(pill, curX + pw / 2, pillY + 33);
          curX += pw + gap;
        });
      } else if (layout === "dark-rings") {
        ctx.font = `600 24px ${fontFamily}`;
        ctx.textAlign = "left";
        let curX = titleX;
        const dotY = 420;
        displayPills.slice(0, 4).forEach((pill, i) => {
          const color = RING_DOT_COLORS[i % RING_DOT_COLORS.length];
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(curX + 8, dotY - 7, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#e4e4e7";
          ctx.fillText(pill, curX + 24, dotY);
          curX += Math.round(ctx.measureText(pill).width) + 56;
        });
      } else if (
        layout === "dark-app-split" ||
        layout === "light-logo-split" ||
        layout === "editorial-grid"
      ) {
        ctx.font = `500 22px ${fontFamily}`;
        ctx.textAlign = "left";
        ctx.fillStyle = subColor;
        ctx.fillText(displayPills.join("   /   "), subtitleX, subtitleY + 56);
      }
    }
  }

  if (logoImg) {
    const logoSize = cover.brandLogoSize ?? preset.logoSize;
    const logoX = cover.brandLogoX ?? preset.logoX;
    const logoY = cover.brandLogoY ?? preset.logoY;
    const pad = Math.round(logoSize * 0.12);
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.beginPath();
    ctx.roundRect(
      logoX - pad,
      logoY - pad,
      logoSize + pad * 2,
      logoSize + pad * 2,
      Math.round(logoSize * 0.18)
    );
    ctx.fill();
    ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
  }

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}
