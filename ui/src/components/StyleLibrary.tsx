import { useState } from "react";
import { Button } from "./Button";
import ClipStage from "./ClipStage";
import { defaultLook, type ClipLook } from "../lib/look";
import {
  createTemplate, deleteTemplate, editTemplate, setDefaultTemplate,
  type TemplatePayload, type StyleTemplate,
} from "../lib/templates";

const BUILT_IN_IDS = new Set(["bounce", "hype", "clean"]);

interface StyleLibraryProps {
  payload: TemplatePayload | null;
  loading: boolean;
  loadError: string;
  onReload: () => void;
  onChange: (payload: TemplatePayload) => void;
  clipLook: ClipLook["look"] | null;
  onApply: (template: StyleTemplate) => void;
}

export default function StyleLibrary({
  payload, loading, loadError, onReload, onChange, clipLook, onApply,
}: StyleLibraryProps) {
  const initial = payload?.templates.find((item) => item.id === payload.default);
  const [selectedId, setSelectedId] = useState(initial?.id || "");
  const [name, setName] = useState(initial?.name || "");
  const [look, setLook] = useState(() => structuredClone(initial?.look || defaultLook().look));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selected = payload?.templates.find((item) => item.id === selectedId);
  const selectedIsBuiltIn = !!selected && BUILT_IN_IDS.has(selected.id);
  const dirty = !!selected && (name !== selected.name || JSON.stringify(look) !== JSON.stringify(selected.look));

  const choose = (template: StyleTemplate) => {
    setSelectedId(template.id);
    setName(template.name);
    setLook(structuredClone(template.look));
    setConfirmDelete(false);
    setError("");
    setMessage("");
  };

  const newStyle = (fromClip = false) => {
    setSelectedId("");
    setName(fromClip ? "Clip style" : "New style");
    setLook(structuredClone(fromClip && clipLook ? clipLook : defaultLook().look));
    setConfirmDelete(false);
    setError("");
    setMessage("");
  };

  const save = async (copy = false) => {
    if (!payload || busy || !name.trim()) return;
    setBusy("save");
    setError("");
    setMessage("");
    const cleanName = name.trim();
    const updateExisting = !!selected && !selectedIsBuiltIn && !copy;
    try {
      const data = updateExisting
        ? await editTemplate(selected.id, cleanName, look)
        : await createTemplate(cleanName, look);
      const priorIds = new Set(payload.templates.map((item) => item.id));
      const saved = updateExisting
        ? data.templates.find((item) => item.id === selected.id)
        : data.templates.find((item) => !priorIds.has(item.id) && item.name === cleanName);
      onChange(data);
      if (saved) choose(saved);
      setMessage("Style saved. Apply it to a clip when you are ready.");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not save this style.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!selected || selectedIsBuiltIn || busy) return;
    setBusy("delete");
    setError("");
    setMessage("");
    try {
      onChange(await deleteTemplate(selected.id));
      setSelectedId("");
      setName("");
      setLook(defaultLook().look);
      setConfirmDelete(false);
      setMessage("Style deleted.");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not delete this style.");
    } finally {
      setBusy(null);
    }
  };

  const setDefault = async () => {
    if (!selected || busy) return;
    setBusy("default");
    setError("");
    setMessage("");
    try {
      onChange(await setDefaultTemplate(selected.id));
      setMessage("Default style updated.");
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Could not set the default.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack" aria-busy={loading || !!busy}>
      <div className="row-between-wrap gap-3">
        <div>
          <h2 className="card-title">Saved styles</h2>
          <p className="muted small">Create reusable looks, then apply them to the clip you are editing.</p>
        </div>
        <div className="row gap-2">
          <Button onClick={() => newStyle()} disabled={!!busy}>New style</Button>
          <Button onClick={() => newStyle(true)} variant="secondary" disabled={!clipLook || !!busy}>From current clip</Button>
        </div>
      </div>
      {loading && <p role="status" className="muted small">Loading saved styles…</p>}
      {loadError && <div className="notice error" role="alert">{loadError} <button type="button" className="btn-secondary" onClick={onReload} disabled={loading}>Retry styles</button></div>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {message && <p className="notice ok" role="status">{message}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="card p-5" aria-label="Style designer">
          <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset disabled={!payload || loading || !!busy} className="stack min-w-0 border-0 p-0">
              <div className="row gap-3 items-end">
                <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-fg-muted" htmlFor="template-name">
                  Style name
                  <input id="template-name" name="style-name" className="input" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
                </label>
                <button type="submit" className="btn-primary" disabled={!name.trim() || !!busy}>{busy === "save" ? "Saving…" : selectedIsBuiltIn ? "Save a copy" : "Save style"}</button>
                {selected && !selectedIsBuiltIn && <Button onClick={() => void save(true)} variant="secondary" disabled={!!busy || !name.trim()}>Save a copy</Button>}
              </div>
              <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
                <ClipStage look={look} />
                <div className="grid content-start gap-3 sm:grid-cols-2">
                  <label className="text-xs text-fg-muted">Caption font
                    <select id="template-font" className="input mt-1 w-full" value={look.cap.font} onChange={(event) => setLook({ ...look, cap: { ...look.cap, font: event.target.value } })}>
                      {[...new Set([look.cap.font, ...Object.keys(payload?.fonts || {})])].map((font) => <option key={font} value={font}>{font}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-fg-muted">Animation
                    <select id="template-animation" className="input mt-1 w-full" value={look.cap.anim} onChange={(event) => setLook({ ...look, cap: { ...look.cap, anim: event.target.value as typeof look.cap.anim } })}>
                      {(payload?.anims.length ? payload.anims : ["pop", "box", "fill", "none"]).map((anim) => <option key={anim} value={anim}>{anim}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-fg-muted">Layout
                    <select id="template-layout" className="input mt-1 w-full" value={look.layout} onChange={(event) => setLook({ ...look, layout: event.target.value })}>
                      {[...new Set([look.layout, ...Object.keys(payload?.layouts || {})])].map((key) => <option key={key} value={key}>{payload?.layouts[key] || key}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-fg-muted">Caption size
                    <input id="template-caption-size" className="input mt-1 w-full" type="range" min="44" max="200" value={look.cap.size} onChange={(event) => setLook({ ...look, cap: { ...look.cap, size: Number(event.target.value) } })} />
                  </label>
                  <label className="text-xs text-fg-muted">Highlight
                    <input className="input mt-1 w-full" type="color" value={"#" + look.cap.hi} onChange={(event) => setLook({ ...look, cap: { ...look.cap, hi: event.target.value.slice(1).toUpperCase() } })} />
                  </label>
                  <label className="text-xs text-fg-muted">Caption colour
                    <input className="input mt-1 w-full" type="color" value={"#" + look.cap.color} onChange={(event) => setLook({ ...look, cap: { ...look.cap, color: event.target.value.slice(1).toUpperCase() } })} />
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input id="template-captions" type="checkbox" checked={look.cap.show} onChange={(event) => setLook({ ...look, cap: { ...look.cap, show: event.target.checked } })} />
                    Show captions
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input id="template-uppercase" type="checkbox" checked={look.cap.upper} onChange={(event) => setLook({ ...look, cap: { ...look.cap, upper: event.target.checked } })} />
                    Uppercase captions
                  </label>
                </div>
              </div>
            </fieldset>
          </form>
          {selected && <div className="row mt-4 gap-2">
            <Button onClick={() => onApply(selected)} disabled={!clipLook || dirty || !!busy}>Apply style to clip</Button>
            <Button onClick={() => void setDefault()} variant="secondary" disabled={dirty || !!busy}>Set default</Button>
            {!selectedIsBuiltIn && <Button onClick={() => setConfirmDelete(true)} variant="secondary" disabled={!!busy}>Delete style</Button>}
          </div>}
          {!clipLook && <p className="mt-3 muted small">Open a clip in the Clip editor tab to apply a saved style. You can create styles without a clip.</p>}
          {dirty && <p className="mt-3 muted small">Save your style changes before applying it to a clip.</p>}
          {confirmDelete && selected && <div className="notice error mt-4" role="alert">
            <p>Delete “{selected.name}”? This cannot be undone.</p>
            <div className="row mt-2 gap-2">
              <Button onClick={() => void remove()} variant="danger" disabled={!!busy}>Confirm delete</Button>
              <Button onClick={() => setConfirmDelete(false)} variant="secondary" disabled={!!busy}>Keep style</Button>
            </div>
          </div>}
        </section>
        <aside className="space-y-2" aria-label="Saved style library">
          {payload && !loading && !payload.templates.length && <p className="muted small">No saved styles yet. Choose New style or start from the current clip.</p>}
          {payload?.templates.map((template) => (
            <button key={template.id} type="button" onClick={() => choose(template)} disabled={!!busy}
              aria-pressed={selectedId === template.id}
              className={"w-full rounded border px-3 py-2 text-left text-sm transition-colors disabled:opacity-50 " + (selectedId === template.id ? "border-primary-500 bg-surface-2" : "border-line bg-surface-3")}>
              <span className="block font-semibold">{template.name}</span>
              {payload.default === template.id && <span className="text-xs text-fg-muted">Default</span>}
            </button>
          ))}
        </aside>
      </div>
    </div>
  );
}
