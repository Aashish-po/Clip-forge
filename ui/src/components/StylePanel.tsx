/* The panel that changes how a clip looks, and the picture of the clip as it will come out. The
   numbers behind it live in lib/look.ts, which follows the server's own geometry. */

import {
  CAPTION_LOOK,
  FRAME_W,
  geometryFor,
  previewWords,
  type ClipLook,
} from "../lib/look";

interface PreviewProps {
  look: ClipLook;
  /** The clip's own cover frame, drawn behind everything. */
  cover?: string;
  /** The words the captions show: the clip's title or hook. */
  words: string;
}

/** The clip as it will look: the video band where the layout puts it, the big text, and the captions
    in their style. Drawn over the clip's own cover frame. */
export function ClipPreview({ look, cover, words }: PreviewProps) {
  const style = CAPTION_LOOK[look.style] ?? CAPTION_LOOK.bounce;
  const geo = geometryFor(look.layout);
  const shown = previewWords(words, style);
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

  return (
    <div
      className="relative mx-auto aspect-9/16 w-full max-w-55 overflow-hidden rounded-lg border border-line bg-black @container-size"
      aria-label={`Preview: ${look.style} captions, ${look.layout} layout`}
    >
      {/* the blurred fill behind a band that does not cover the frame */}
      {cover && !geo.fill && (
        <img
          src={cover}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl"
        />
      )}
      {/* the video itself */}
      <div
        className="absolute left-0 right-0 overflow-hidden bg-surface-3"
        style={{ top: pct(geo.top), height: pct(geo.band) }}
      >
        {cover ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[9px] text-fg-muted">
            No frame yet
          </div>
        )}
      </div>
      {/* the big text, in its white box */}
      {look.hook.trim() && (
        <div
          className="absolute left-1/2 w-[86%] -translate-x-1/2 -translate-y-1/2 rounded-md bg-white px-2 py-1 text-center text-[10px] leading-tight font-extrabold wrap-break-word text-ink"
          style={{ top: pct(geo.hook) }}
        >
          {look.hook}
        </div>
      )}
      {/* the captions */}
      {look.captions && (
        <div
          className="absolute left-1/2 w-[92%] -translate-x-1/2 -translate-y-1/2 text-center leading-none font-extrabold uppercase"
          style={{
            top: pct(geo.cap),
            fontFamily: `${style.font}, system-ui, sans-serif`,
            fontSize: `${(style.size / FRAME_W) * 100 * 0.78}cqw`,
            color: style.base,
            textTransform: style.upper ? "uppercase" : "none",
            WebkitTextStroke: "0.6px #000",
            paintOrder: "stroke fill",
          }}
        >
          {shown.slice(0, -1).join(" ")}{" "}
          <span style={{ color: style.active }}>{shown.at(-1)}</span>
        </div>
      )}
    </div>
  );
}

interface StylePanelProps {
  look: ClipLook;
  /** The styles and layouts the server offers, from `/api/status`. */
  styles: Record<string, string>;
  layouts: Record<string, string>;
  onChange: (changes: Partial<ClipLook>) => void;
  disabled?: boolean;
}

/** The controls: a caption style, a video layout, captions on or off, and the big text. */
export function StylePanel({
  look,
  styles,
  layouts,
  onChange,
  disabled = false,
}: StylePanelProps) {
  const styleKeys = Object.keys(styles).length
    ? Object.keys(styles)
    : Object.keys(CAPTION_LOOK);
  const layoutKeys = Object.keys(layouts);

  return (
    <div className="space-y-5">
      <div>
        <label className="mb-2 block text-xs font-semibold uppercase text-fg-muted">
          Caption style
        </label>
        <div className="grid grid-cols-3 gap-2">
          {styleKeys.map((key) => {
            const style = CAPTION_LOOK[key] ?? CAPTION_LOOK.bounce;
            const on = look.style === key;
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() => onChange({ style: key })}
                className={`rounded border p-2 text-center text-xs transition-colors disabled:opacity-50 ${
                  on
                    ? "border-primary-500 bg-surface-2"
                    : "border-line bg-surface-3"
                }`}
              >
                <span
                  className="mb-1 block truncate rounded bg-black/70 px-1 py-0.5 text-[10px] font-extrabold"
                  style={{
                    fontFamily: `${style.font}, sans-serif`,
                    color: style.base,
                  }}
                >
                  THE <span style={{ color: style.active }}>WORD</span>
                </span>
                <span className="font-semibold">{styles[key] ?? key}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          className="mb-2 block text-xs font-semibold uppercase text-fg-muted"
          htmlFor="clip-layout"
        >
          Video layout
        </label>
        <select
          id="clip-layout"
          className="input w-full"
          value={look.layout}
          disabled={disabled || !layoutKeys.length}
          onChange={(e) => onChange({ layout: e.target.value })}
        >
          {layoutKeys.length ? (
            layoutKeys.map((key) => (
              <option key={key} value={key}>
                {layouts[key]}
              </option>
            ))
          ) : (
            <option value={look.layout}>{look.layout}</option>
          )}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id="clip-captions"
          checked={look.captions}
          disabled={disabled}
          onChange={(e) => onChange({ captions: e.target.checked })}
        />
        <label htmlFor="clip-captions" className="text-sm">
          Burn captions into the clip
        </label>
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="clip-hook"
          className="text-xs font-semibold uppercase text-fg-muted"
        >
          Big text on top
        </label>
        <input
          id="clip-hook"
          type="text"
          className="input"
          maxLength={60}
          placeholder="Left empty, the clip keeps its own"
          value={look.hook}
          disabled={disabled}
          onChange={(e) => onChange({ hook: e.target.value })}
        />
      </div>
    </div>
  );
}
