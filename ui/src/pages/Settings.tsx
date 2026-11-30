import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { apiFetch } from "../lib/api";
import { PageHeader } from "../components/ui";
import "../styles/settings.css";

/*------------------------------------------------------------------ types
   Shapes mirror app/server.py: GET/PUT /api/ai, POST /api/ai/models,
   POST /api/ai/test, GET/PUT /api/apps.*/

interface AiProviderOption {
  id: string;
  label: string;
  /** Example/default model for the provider (a string, despite the name). */
  models: string;
}

interface AiState {
  ready: boolean;
  has_key: boolean;
  provider: string;
  model: string;
  models: string[];
  base_url: string;
  key_hint: string;
  providers: AiProviderOption[];
}

interface AppInfo {
  ready: boolean;
  id_label: string;
  secret_label: string;
  id_hint: string;
  redirect: string;
  https: boolean;
  from_dashboard: boolean;
}

type AppsState = Record<string, AppInfo>;

interface TestResult {
  ok: boolean;
  model: string;
  ok_result: boolean;
  error?: string;
}

type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

type Message = { tone: "ok" | "error"; text: string } | null;

// Mirrors app/ai.py NO_KEY and app/accounts.py PLATFORM_NAMES.
const NO_KEY = new Set(["ollama", "custom"]);
const PLATFORM_LABEL: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const WEBHOOK_EVENTS = [
  "clip.created",
  "clip.updated",
  "clip.published",
  "job.completed",
] as const;

const errText = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

const parseModels = (value: string) =>
  value
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function Notice({ message }: { message: Message }) {
  if (!message) return null;
  return (
    <div
      className={`notice ${message.tone}`}
      role={message.tone === "error" ? "alert" : "status"}
      style={{ maxWidth: "none" }}
    >
      {message.text}
    </div>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="notice error" role="alert" style={{ maxWidth: "none" }}>
      <span>{message}</span>
      <button
        type="button"
        className="btn-secondary btn-sm"
        style={{ marginLeft: "auto" }}
        onClick={onRetry}
      >
        Retry
      </button>
    </div>
  );
}

/*------------------------------------------------------------ AI provider*/

function AiProviderCard({
  state,
  onChange,
}: {
  state: AiState;
  onChange: (next: AiState) => void;
}) {
  const [provider, setProvider] = useState(
    state.provider || state.providers[0]?.id || "",
  );
  const [providerName, setProviderName] = useState(
    (state.providers.find((p) => p.id === state.provider)?.label) ?? (state.provider ?? ""),
  );
  const [key, setKey] = useState("");
  const [models, setModels] = useState(
    state.provider
      ? state.models.join(", ")
      : (state.providers[0]?.models ?? ""),
  );
  const [baseUrl, setBaseUrl] = useState(state.base_url || "");
  const [fetched, setFetched] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<"save" | "fetch" | "test" | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const savedForThis = provider === state.provider;
  const keyOnFile = savedForThis && state.has_key;
  const needsKey = !NO_KEY.has(provider);
  const modelList = parseModels(models);

  const keyMissing = needsKey && !key.trim() && !keyOnFile;
  const modelsMissing = provider !== "ollama" && modelList.length === 0;
  const baseMissing = (provider === "custom" || provider === "azure-openai") ? !baseUrl.trim() : false;
  const canSubmit = !!provider && !keyMissing && !modelsMissing && !baseMissing && busy === null;
  const canFetch =
    !!provider &&
    !keyMissing &&
    !baseMissing &&
    busy === null;

  const changeProvider = (id: string) => {
    setProvider(id);
    setKey("");
    setBaseUrl(id === state.provider ? state.base_url || "" : "");
    setFetched([]);
    setFilter("");
    setMessage(null);
    const option = state.providers.find((p) => p.id === id);
    setProviderName(option?.label ?? id);
    setModels(id === state.provider ? state.models.join(", ") : (option?.models ?? ""));
  };

  const toggleModel = (m: string) => {
    setModels(
      (modelList.includes(m)
        ? modelList.filter((x) => x !== m)
        : [...modelList, m]
      ).join(", "),
    );
  };

  const save = async (): Promise<boolean> => {
    try {
      const next = await apiFetch<AiState>("/api/ai", {
        method: "PUT",
        body: JSON.stringify({
          provider,
          key: key.trim(),
          models: modelList.join(", "),
          base_url: baseUrl.trim(),
        }),
      });
      onChange(next);
      setKey("");
      return true;
    } catch (err: unknown) {
      setMessage({ tone: "error", text: errText(err, "Failed to save provider") });
      return false;
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy("save");
    setMessage(null);
    if (await save()) setMessage({ tone: "ok", text: "Provider saved." });
    setBusy(null);
  };

  // Save first, then test the saved config. POST /api/ai/test with an empty
  // body tests what is actually stored.
  const handleTest = async () => {
    if (!canSubmit) return;
    setBusy("test");
    setMessage(null);
    if (await save()) {
      try {
        const result = await apiFetch<TestResult>("/api/ai/test", {
          method: "POST",
          body: JSON.stringify({}),
        });
        setMessage(
          result.ok && result.ok_result
            ? { tone: "ok", text: `Connection works. Model: ${result.model || "default"}.` }
            : {
                tone: "error",
                text: result.error || "Saved, but the provider didn’t confirm the connection.",
              },
        );
      } catch (err: unknown) {
        setMessage({ tone: "error", text: `Saved, but the test failed: ${errText(err, "unknown error")}` });
      }
    }
    setBusy(null);
  };

  const handleFetchModels = async () => {
    if (!canFetch) return;
    setBusy("fetch");
    setMessage(null);
    try {
      const res = await apiFetch<{ models: string[] }>("/api/ai/models", {
        method: "POST",
        body: JSON.stringify({
          provider,
          key: key.trim(),
          base_url: baseUrl.trim(),
        }),
      });
      const list = Array.isArray(res.models) ? res.models : [];
      setFetched(list);
      setMessage(
        list.length
          ? { tone: "ok", text: `Found ${list.length} models.` }
          : { tone: "error", text: "The provider returned no models." },
      );
    } catch (err: unknown) {
      setMessage({ tone: "error", text: errText(err, "Couldn’t fetch models") });
    } finally {
      setBusy(null);
    }
  };

  const needle = filter.trim().toLowerCase();
  const matches = fetched.filter((m) => m.toLowerCase().includes(needle));
  const visible = matches.slice(0, 40);

  return (
    <section className="card stack" aria-labelledby="ai-title">
      <div className="row between wrap">
        <div>
          <h2 id="ai-title" className="card-title">
            AI provider
          </h2>
          <p className="muted small">Used for clip scoring and captions.</p>
        </div>
        <div className="status-line">
          <span className={`chip${state.ready ? " ok" : ""}`}>
            {state.ready ? "Ready" : "Not configured"}
          </span>
          {state.ready && state.model && (
            <span className="muted small mono">{state.model}</span>
          )}
        </div>
      </div>

      <form className="stack" onSubmit={(e) => void handleSave(e)} noValidate>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ai-provider">Provider</label>
            <select
              id="ai-provider"
              className="input"
              value={provider}
              onChange={(e) => changeProvider(e.target.value)}
            >
              {state.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Pick a common provider; ID and name fill in below.
            </span>
          </div>

          <div className="field">
            <label htmlFor="ai-provider-id">Provider ID</label>
            <input
              id="ai-provider-id"
              className="input"
              type="text"
              spellCheck={false}
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="openai"
            />
            <span className="field-hint">
              The service key sent to the backend (e.g. openai, anthropic).
            </span>
          </div>

          <div className="field">
            <label htmlFor="ai-provider-name">Provider Name</label>
            <input
              id="ai-provider-name"
              className="input"
              type="text"
              spellCheck={false}
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              placeholder="OpenAI"
            />
            <span className="field-hint">
              Your preferred name for this provider.
            </span>
          </div>

          {needsKey && (
            <div className="field">
              <label htmlFor="ai-key">API key</label>
              <input
                id="ai-key"
                className="input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={keyOnFile ? `Saved (ends in ${state.key_hint})` : "Paste your API key"}
                aria-invalid={keyMissing && key !== ""}
              />
              <span className="field-hint">
                {keyOnFile
                  ? "Leave blank to keep the saved key."
                  : "Stored locally in data/ai.json."}
              </span>
            </div>
          )}

          {(provider === "custom" || provider === "azure-openai") && (
            <div className="field">
              <label htmlFor="ai-base-url">Base URL</label>
              <input
                id="ai-base-url"
                className="input"
                type="url"
                inputMode="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://your-host/openai/deployments/your-model"
              />
              <span className="field-hint">
                OpenAI-compatible endpoint.
              </span>
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="ai-models">
            Models{provider === "ollama" ? " (optional)" : ""}
          </label>
          <div className="row">
            <input
              id="ai-models"
              className="input"
              type="text"
              spellCheck={false}
              value={models}
              onChange={(e) => setModels(e.target.value)}
              placeholder="model-a, model-b"
            />
            <button
              type="button"
              className="btn-secondary nowrap"
              disabled={!canFetch}
              onClick={() => void handleFetchModels()}
            >
              {busy === "fetch" ? "Fetching…" : "Fetch models"}
            </button>
          </div>
          <span className="field-hint">
            Comma-separated; the first model is used by default.
          </span>
        </div>

        {fetched.length > 0 && (
          <div className="subcard">
            <div className="row between wrap">
              <span className="field-label">Available models</span>
              <input
                className="input"
                style={{ maxWidth: 220 }}
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter…"
                aria-label="Filter models"
              />
            </div>
            <div className="chip-list">
              {visible.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip${modelList.includes(m) ? " selected" : ""}`}
                  aria-pressed={modelList.includes(m)}
                  onClick={() => toggleModel(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            {matches.length > visible.length && (
              <span className="field-hint">
                Showing {visible.length} of {matches.length}. Type to narrow the list.
              </span>
            )}
          </div>
        )}

        <Notice message={message} />

        <div className="row end wrap">
          <button
            type="button"
            className="btn-secondary"
            disabled={!canSubmit}
            onClick={() => void handleTest()}
          >
            {busy === "test" ? "Testing…" : "Save & test"}
          </button>
          <button type="submit" className="btn-primary" disabled={!canSubmit}>
            {busy === "save" ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}

/*----------------------------------------------------- connected platforms*/

function PlatformCard({
  platform,
  info,
  onSaved,
}: {
  platform: string;
  info: AppInfo;
  onSaved: (platform: string, patch: Partial<AppInfo>) => void;
}) {
  const label = PLATFORM_LABEL[platform] ?? platform;
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [copied, setCopied] = useState(false);

  const canSave = clientId.trim() !== "" && secret.trim() !== "" && !busy;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch<Record<string, Partial<AppInfo>>>("/api/apps", {
        method: "PUT",
        body: JSON.stringify({
          platform,
          client_id: clientId.trim(),
          client_secret: secret.trim(),
        }),
      });
      onSaved(platform, res[platform] ?? { ready: true });
      setClientId("");
      setSecret("");
      setMessage({ tone: "ok", text: "Credentials saved." });
    } catch (err: unknown) {
      setMessage({ tone: "error", text: errText(err, "Failed to save credentials") });
    } finally {
      setBusy(false);
    }
  };

  const copyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(info.redirect);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setMessage({ tone: "error", text: "Couldn’t copy. Select the address and copy it manually." });
    }
  };

  return (
    <div className="subcard">
      <div className="row between">
        <h3 className="card-title">{label}</h3>
        <span className={`chip${info.ready ? " ok" : ""}`}>
          {info.ready ? "Credentials saved" : "Not set up"}
        </span>
      </div>

      <div className="field">
        <span className="field-label">Redirect URI</span>
        <div className="code-line">
          <code title={info.redirect}>{info.redirect}</code>
          <button type="button" className="btn-secondary btn-sm" onClick={() => void copyRedirect()}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <span className="field-hint">
          Register this exact address in the {label} developer console. 127.0.0.1 and localhost
          are different.
        </span>
      </div>

      <form className="stack" onSubmit={(e) => void handleSave(e)} noValidate>
        <div className="field">
          <label htmlFor={`${platform}-id`}>{info.id_label}</label>
          <input
            id={`${platform}-id`}
            className="input"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder={info.ready ? "Saved. Enter a new value to replace." : ""}
          />
          {info.id_hint && <span className="field-hint">{info.id_hint}</span>}
        </div>
        <div className="field">
          <label htmlFor={`${platform}-secret`}>{info.secret_label}</label>
          <input
            id={`${platform}-secret`}
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={info.ready ? "Saved. Enter a new value to replace." : ""}
          />
        </div>

        <Notice message={message} />

        <div className="row end wrap">
          {info.ready ? (
            <a className="btn-secondary" href={`/oauth/${platform}/start`}>
              Connect {label}
            </a>
          ) : (
            <button type="button" className="btn-secondary" disabled>
              Save credentials to connect
            </button>
          )}
          <button type="submit" className="btn-primary" disabled={!canSave}>
            {busy ? "Saving…" : "Save credentials"}
          </button>
        </div>
      </form>
    </div>
  );
}

/*---------------------------------------------------------------- webhook*/

function WebhookCard() {
  // NOTE: no backend route saves webhook config yet (only /api/webhooks/test),
  // so this is local state until a save endpoint exists.
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["clip.created"]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  const valid = isHttpUrl(url);
  const showInvalid = url.trim() !== "" && !valid;
  const canTest = valid && events.length > 0 && !busy;

  const toggle = (ev: string) =>
    setEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));

  const handleTest = async () => {
    if (!canTest) return;
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch("/api/webhooks/test", {
        method: "POST",
        body: JSON.stringify({ url: url.trim(), events }),
      });
      setMessage({ tone: "ok", text: `Test payload sent to ${url.trim()}.` });
    } catch (err: unknown) {
      setMessage({ tone: "error", text: errText(err, "Webhook test failed") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack" aria-labelledby="webhook-title">
      <div>
        <h2 id="webhook-title" className="card-title">
          Webhook triggers
        </h2>
        <p className="muted small">
          Get notified at your own endpoint when clips are created or jobs finish.
        </p>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="webhook-url">Webhook URL</label>
          <input
            id="webhook-url"
            className="input"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/webhook"
            aria-invalid={showInvalid}
          />
          {showInvalid && <span className="field-error">Enter a full http(s) address.</span>}
        </div>

        <div className="field">
          <span className="field-label">Events</span>
          <div className="chip-list">
            {WEBHOOK_EVENTS.map((ev) => {
              const selected = events.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  className={`chip${selected ? " selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => toggle(ev)}
                >
                  {ev}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <Notice message={message} />

      <div className="row end wrap">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setUrl("");
            setEvents(["clip.created"]);
            setMessage(null);
          }}
        >
          Reset
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={!canTest}
          onClick={() => void handleTest()}
        >
          {busy ? "Testing…" : "Test webhook"}
        </button>
      </div>
    </section>
  );
}

/*------------------------------------------------------------------- page*/

export default function SettingsPage() {
  const [ai, setAi] = useState<Load<AiState>>({ status: "loading" });
  const [apps, setApps] = useState<Load<AppsState>>({ status: "loading" });

  // One load per mount, one per Retry. No polling: the old 30s interval kept
  // hammering missing endpoints and flickering the page.
  const load = useCallback(async () => {
    setAi({ status: "loading" });
    setApps({ status: "loading" });
    const [aiRes, appsRes] = await Promise.allSettled([
      apiFetch<AiState>("/api/ai"),
      apiFetch<AppsState>("/api/apps"),
    ]);
    setAi(
      aiRes.status === "fulfilled"
        ? { status: "ready", data: aiRes.value }
        : { status: "error", message: errText(aiRes.reason, "Couldn’t load AI settings") },
    );
    setApps(
      appsRes.status === "fulfilled"
        ? { status: "ready", data: appsRes.value }
        : { status: "error", message: errText(appsRes.reason, "Couldn’t load connected apps") },
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const connectError = new URLSearchParams(window.location.search).get("connect_error");

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        subtitle="Manage your AI provider, connected accounts, and webhooks."
      />

      {connectError && (
        <Notice message={{ tone: "error", text: `Couldn’t connect: ${connectError}` }} />
      )}

      {ai.status === "loading" && <div className="card muted small">Loading AI settings…</div>}
      {ai.status === "error" && <LoadError message={ai.message} onRetry={() => void load()} />}
      {ai.status === "ready" && (
        <AiProviderCard
          state={ai.data}
          onChange={(next) => setAi({ status: "ready", data: next })}
        />
      )}

      <section className="card stack" aria-labelledby="apps-title">
        <div>
          <h2 id="apps-title" className="card-title">
            Connected accounts
          </h2>
          <p className="muted small">
            Add each platform’s developer credentials once, then connect your account to post clips.
          </p>
        </div>

        {apps.status === "loading" && <p className="muted small">Loading…</p>}
        {apps.status === "error" && <LoadError message={apps.message} onRetry={() => void load()} />}
        {apps.status === "ready" && (
          <div className="platform-grid">
            {Object.entries(apps.data).map(([platform, info]) => (
              <PlatformCard
                key={platform}
                platform={platform}
                info={info}
                onSaved={(p, patch) =>
                  setApps((prev) =>
                    prev.status === "ready"
                      ? { status: "ready", data: { ...prev.data, [p]: { ...prev.data[p], ...patch } } }
                      : prev,
                  )
                }
              />
            ))}
          </div>
        )}
      </section>

      <WebhookCard />
    </div>
  );
}
