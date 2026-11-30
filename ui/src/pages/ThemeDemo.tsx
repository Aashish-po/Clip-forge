import { useTheme } from "../lib/theme";
import { PageHeader } from "../components/ui";
import { Check, Circle, Moon, Sun } from "lucide-react";

function ThemeSwatch({
  label,
  varName,
  className,
}: {
  label: string;
  varName: string;
  className?: string;
}) {
  return (
    <div className={`swatch${className ? ` ${className}` : ""}`}>
      <span
        className="swatch-chip"
        style={{ background: `var(${varName})` }}
        aria-hidden="true"
      />
      <div className="swatch-text">
        <span className="swatch-label">{label}</span>
        <span className="swatch-var mono">{varName}</span>
      </div>
    </div>
  );
}

function PreviewPanel({ theme }: { theme: "dark" | "light" }) {
  return (
    <section
      className="preview-panel"
      data-preview={theme}
      aria-label={`${theme} theme preview`}
    >
      <header className="preview-head">
        <h2 className="card-title">
          {theme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
          {theme === "dark" ? "Dark theme" : "Light theme"}
        </h2>
        <span className="chip">{theme}</span>
      </header>

      <div className="preview-body">
        <h3 className="preview-title">Sample heading</h3>
        <p className="preview-sub">
          The quick brown fox jumps over the lazy dog. This is body text used to
          check contrast and readability in the {theme} theme.
        </p>

        <div className="preview-actions">
          <button type="button" className="btn-primary">
            Primary
          </button>
          <button type="button" className="btn-secondary">
            Secondary
          </button>
          <button type="button" className="btn-danger">
            Danger
          </button>
        </div>

        <div className="preview-input">
          <label className="field-label" htmlFor={`preview-${theme}`}>
            Example input
          </label>
          <input
            id={`preview-${theme}`}
            className="input"
            type="text"
            placeholder="Type something…"
          />
        </div>

        <div className="preview-chips">
          <span className="chip selected">
            <Check size={12} /> Selected
          </span>
          <span className="chip">Default</span>
          <span className="chip ok">Ready</span>
          <span className="badge">Badge</span>
        </div>

        <div className="preview-status">
          <span className="status-dot" aria-hidden="true" />
          <span className="muted small">Status line with a dot</span>
        </div>

        <div className="preview-notice notice ok" role="status">
          <span>Info notice — everything looks good.</span>
        </div>
      </div>
    </section>
  );
}

export default function ThemeDemo() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="page">
      <PageHeader
        title="Theme"
        subtitle="Switch between dark and light, and preview every core token in both themes."
        actions={
          <div className="theme-switch" role="group" aria-label="Choose theme">
            <button
              type="button"
              className={`theme-switch-btn${theme === "dark" ? " active" : ""}`}
              aria-pressed={theme === "dark"}
              onClick={() => setTheme("dark")}
            >
              <Moon size={16} />
              Dark
            </button>
            <button
              type="button"
              className={`theme-switch-btn${theme === "light" ? " active" : ""}`}
              aria-pressed={theme === "light"}
              onClick={() => setTheme("light")}
            >
              <Sun size={16} />
              Light
            </button>
          </div>
        }
      />

      <section className="card stack" aria-labelledby="tokens-title">
        <div>
          <h2 id="tokens-title" className="card-title">
            Color tokens
          </h2>
          <p className="muted small">
            These CSS variables are shared by both themes. Change them once and
            every page follows.
          </p>
        </div>

        <div className="token-grid">
          <ThemeSwatch label="Background" varName="--bg" />
          <ThemeSwatch label="Surface 1" varName="--surface-1" />
          <ThemeSwatch label="Surface 2" varName="--surface-2" />
          <ThemeSwatch label="Border" varName="--border" />
          <ThemeSwatch label="Text primary" varName="--text-primary" />
          <ThemeSwatch label="Text secondary" varName="--text-secondary" />
          <ThemeSwatch label="Text muted" varName="--text-muted" />
          <ThemeSwatch label="Primary" varName="--primary-500" />
          <ThemeSwatch label="Primary hover" varName="--primary-hover" />
          <ThemeSwatch label="Danger" varName="--danger" />
          <ThemeSwatch label="Accent amber" varName="--accent-amber" />
          <ThemeSwatch label="Highlight lime" varName="--highlight-lime" />
        </div>
      </section>

      <div className="theme-previews">
        <PreviewPanel theme="dark" />
        <PreviewPanel theme="light" />
      </div>

      <section className="card stack" aria-labelledby="usage-title">
        <h2 id="usage-title" className="card-title">
          How it works
        </h2>
        <ol className="checklist">
          <li>
            <span className="check-dot done" aria-hidden="true">
              <Check size={12} />
            </span>
            <div>
              <span className="strong">Tokens live in theme.css</span>
              <p className="muted small">
                The dark palette is the default on :root; light overrides live on
                [data-theme="light"].
              </p>
            </div>
          </li>
          <li>
            <span className="check-dot done" aria-hidden="true">
              <Check size={12} />
            </span>
            <div>
              <span className="strong">ThemeProvider applies the attribute</span>
              <p className="muted small">
                A React context sets data-theme on the document and remembers
                your choice in localStorage.
              </p>
            </div>
          </li>
          <li>
            <span className="check-dot" aria-hidden="true">
              <Circle size={12} />
            </span>
            <div>
              <span className="strong">Every component uses tokens</span>
              <p className="muted small">
                Buttons, inputs, cards and layout read var(--...) so they switch
                instantly with no reload.
              </p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}