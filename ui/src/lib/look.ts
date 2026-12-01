/* The look of a clip, as the server renders it. Kept apart from the panel so the numbers can be
   shared and tested without pulling in any component. */

export interface ClipLook {
  style: string;
  layout: string;
  captions: boolean;
  hook: string;
}

/** The caption styles the server can render, from `render.STYLES`. Kept here so the preview can show
    each one in its own font and colours before the clip is made again. */
export const CAPTION_LOOK: Record<
  string,
  { font: string; base: string; active: string; upper: boolean; per: number; size: number }
> = {
  bounce: { font: "Poppins", base: "#FFFFFF", active: "#00F0FF", upper: true, per: 3, size: 132 },
  hype: { font: "Anton", base: "#FFFFFF", active: "#3C3CFF", upper: true, per: 2, size: 152 },
  clean: { font: "Poppins", base: "#FFFFFF", active: "#7BC317", upper: false, per: 4, size: 100 },
};

export const FRAME_W = 1080;
export const FRAME_H = 1920;

/** Layouts that cover the whole frame, so there is no blurred fill behind them. `render._FILLS`. */
const FILLS = new Set(["crop", "left", "right", "gameplay"]);

export interface Geometry {
  /** How tall the video band is, as a share of the frame. */
  band: number;
  /** Where the band starts, as a share of the frame. */
  top: number;
  /** Where the big text sits, as a share of the frame. */
  hook: number;
  /** Where the captions sit, as a share of the frame. */
  cap: number;
  fill: boolean;
}

/** Where the video, heading and captions go. The same rules as `render.geometry`, in shares of the
    frame instead of pixels, so the preview can be drawn at any size. */
export function geometryFor(layout: string, srcW = 1920, srcH = 1080): Geometry {
  let chosen = layout;
  if (srcH >= srcW && chosen !== "crop") chosen = "crop";
  if (!FILLS.has(chosen) && !["blur", "zoom", "fit", "split"].includes(chosen)) {
    chosen = "blur";
  }
  let bandPx: number;
  if (chosen === "blur" || chosen === "fit") {
    bandPx = Math.min(FRAME_H, Math.round((FRAME_W * srcH) / Math.max(1, srcW) / 2) * 2);
  } else if (chosen === "zoom") {
    bandPx = 1000;
  } else {
    bandPx = FRAME_H;
  }
  const topPx = Math.floor((FRAME_H - bandPx) / 2);
  let hookPx: number;
  let capPx: number;
  if (FILLS.has(chosen)) {
    hookPx = 300;
    capPx = 1380;
  } else if (chosen === "split") {
    hookPx = 230;
    capPx = FRAME_H / 2;
  } else {
    hookPx = Math.max(230, topPx - 190);
    capPx = Math.min(1640, topPx + bandPx + 180);
  }
  return {
    band: bandPx / FRAME_H,
    top: topPx / FRAME_H,
    hook: hookPx / FRAME_H,
    cap: capPx / FRAME_H,
    fill: FILLS.has(chosen),
  };
}

/** The words shown in the preview: the first few of the title, the last one highlighted the way the
    renderer highlights the word being said. */
export function previewWords(
  text: string,
  look: (typeof CAPTION_LOOK)[string],
): string[] {
  const words = text
    .replace(/[^\p{L}\p{N}' ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, Math.max(1, Math.min(look.per, 4)));
  const shown = words.length ? words : ["wait", "for", "it"].slice(0, look.per);
  return look.upper ? shown.map((w) => w.toUpperCase()) : shown;
}

/** The look a clip already has, so the panel opens on what it was made with. */
export function lookOf(
  clip: {
    style?: string;
    layout?: string;
    captions?: boolean;
    hook?: string;
  } | null,
): ClipLook {
  return {
    style: clip?.style || "bounce",
    layout: clip?.layout || "blur",
    captions: clip?.captions !== false,
    hook: clip?.hook || "",
  };
}
