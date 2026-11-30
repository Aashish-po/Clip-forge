import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import { Link } from "react-router-dom";
import { Check, Film, Link2, Upload } from "lucide-react";
import { apiFetch, useSync } from "../lib/api";
import { EmptyState, PageHeader } from "../components/ui";

interface ClipSummary {
  thumb?: string;
  title?: string;
  status?: string;
  score?: number;
}

interface InboxEntry {
  jobId: string;
  clip: ClipSummary;
  title?: string;
  start?: number;
}

interface InboxResponse {
  clips?: InboxEntry[];
}

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".ts", ".flv"];
const ACCEPT = `video/*,${VIDEO_EXTENSIONS.join(",")}`;

function isVideoFile(file: File): boolean {
  return (
    file.type.startsWith("video/") ||
    VIDEO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext))
  );
}

type SourceKind = "youtube" | "twitch" | "kick" | "direct" | "other";

const SOURCE_LABEL: Record<SourceKind, string> = {
  youtube: "YouTube",
  twitch: "Twitch",
  kick: "Kick",
  direct: "Video file link",
  other: "Link",
};

const hostIs = (host: string, domain: string) =>
  host === domain || host.endsWith(`.${domain}`);

/**
 * Validates and classifies what the user pasted. Unknown hosts are still
 * accepted ("other"), because the backend may support more sites than we list.
 */
export function parseSource(raw: string): { kind: SourceKind; url: string } | null {
  const text = raw.trim();
  if (!text) return null;
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".")) return null;

  let kind: SourceKind = "other";
  if (hostIs(host, "youtube.com") || host === "youtu.be") kind = "youtube";
  else if (hostIs(host, "twitch.tv")) kind = "twitch";
  else if (hostIs(host, "kick.com")) kind = "kick";
  else if (VIDEO_EXTENSIONS.some((ext) => parsed.pathname.toLowerCase().endsWith(ext)))
    kind = "direct";

  return { kind, url: parsed.toString() };
}

type Notice = { tone: "ok" | "error"; text: string } | null;
type Busy = "url" | "upload" | null;

const SETUP_STEPS = [
  {
    label: "Add an AI provider",
    hint: "Used for clip scoring and captions.",
    to: "/app/settings",
    external: false,
  },
  {
    label: "Check your speech models",
    hint: "Transcription languages are managed in Admin → Speech Models.",
    to: "/admin",
    external: true,
  },
];

export default function Dashboard() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [touched, setTouched] = useState(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [aiSetup, setAiSetup] = useState({ has_key: false, provider: "" });
  const [speechSetup, setSpeechSetup] = useState({ defaultInstalled: false });
  const [recentClips, setRecentClips] = useState<InboxEntry[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sync = useSync();
  const syncVersion = typeof sync?.v === "string" ? sync.v : "";

  const source = parseSource(url);
  const showInvalid = touched && url.trim() !== "" && source === null;
  const canSubmit = source !== null && busy === null;

  const loadData = useCallback(async () => {
    try {
      const [jobList, inbox, status] = await Promise.all([
        apiFetch<any[]>("/api/jobs"),
        apiFetch<InboxResponse>("/api/inbox"),
        apiFetch<any>("/api/status"),
      ]);
      setJobs(Array.isArray(jobList) ? jobList : []);
      setRecentClips((inbox?.clips ?? []).slice(0, 4));

      setAiSetup({
        has_key: status?.ai?.has_key ?? false,
        provider: status?.ai?.provider ?? ""
      });
      setSpeechSetup({
        defaultInstalled: status?.speech?.en?.state === "ready"
      });
    } catch {
      // Dashboard degrades gracefully when offline or unauthenticated.
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  const uploadVideoFile = useCallback(
    async (file: File) => {
      setBusy("upload");
      setNotice(null);
      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("options", "{}");
        formData.append("creator", "");
        await apiFetch("/api/upload", { method: "POST", body: formData });
        setNotice({ tone: "ok", text: `Uploaded “${file.name}”. Clipping has started.` });
        await loadData();
      } catch (err: unknown) {
        setNotice({
          tone: "error",
          text: err instanceof Error ? err.message : "Upload failed",
        });
      } finally {
        setBusy(null);
      }
    },
    [loadData],
  );

  const handleIngest = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    if (!source || busy) return;
    setBusy("url");
    setNotice(null);
    try {
      await apiFetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({ url: source.url }),
      });
      setUrl("");
      setTouched(false);
      setNotice({ tone: "ok", text: "Job started. Clips will appear in your Inbox." });
      await loadData();
    } catch (err: unknown) {
      setNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to start job",
      });
    } finally {
      setBusy(null);
    }
  };

  const acceptFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const video = files.find(isVideoFile);
      if (!video) {
        setNotice({
          tone: "error",
          text: "That file type isn’t supported. Use mp4, mov, mkv, webm, m4v or flv.",
        });
        return;
      }
      await uploadVideoFile(video);
    },
    [uploadVideoFile],
  );

  const hasFiles = (e: DragEvent<HTMLElement>) =>
    Array.from(e.dataTransfer.types).includes("Files");

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragActive(false);
    await acceptFiles(Array.from(e.dataTransfer.files));
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) setDragActive(false);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    await acceptFiles(files);
  };

  const recentEntries = recentClips.map((c, idx) => {
    const status = c.clip.status || "Processing";
    return {
      id: `${c.jobId}-${c.start ?? idx}`,
      thumb: c.clip.thumb || `/media/${c.jobId}/thumb.jpg`,
      title: c.clip.title || c.title || "Clip",
      status,
      isReady: status === "Ready" || status === "done",
      score: Math.round(c.clip.score || 0),
    };
  });

      const steps = [
        !aiSetup.has_key,
        !speechSetup.defaultInstalled,
        jobs.length === 0
      ];
      const isFirstRun = steps.some(Boolean);


  return (
    <div
      className="page"
      onDrop={(e) => void handleDrop(e)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        onChange={(e) => void handleFileChange(e)}
        hidden
      />

      {dragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-box">
            <p className="strong">Drop your video to start clipping</p>
            <p className="muted small">mp4, mov, mkv, webm, m4v, flv</p>
          </div>
        </div>
      )}

      <PageHeader
        title="Dashboard"
        subtitle="Turn long videos and streams into vertical clips."
      />

      <section className="card hero" aria-labelledby="ingest-title">
        <div>
          <h1 id="ingest-title" className="page-title" style={{ fontSize: "var(--text-3xl)" }}>
            Create AI-powered clips in minutes
          </h1>
          <p className="hero-sub">
            Paste a YouTube, Twitch or Kick link, or drop a video file, to extract vertical clips.
          </p>
        </div>

        <form className="ingest" onSubmit={(e) => void handleIngest(e)} noValidate>
          <label htmlFor="source-url" className="sr-only">
            Video link
          </label>
          <input
            id="source-url"
            ref={urlInputRef}
            className="input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="https://www.youtube.com/watch?v=…"
            aria-invalid={showInvalid}
            aria-describedby="source-hint"
          />
          <button type="submit" className="btn-primary lg" disabled={!canSubmit}>
            <Link2 size={18} aria-hidden="true" />
            {busy === "url" ? "Starting…" : "Ingest & clip"}
          </button>
        </form>

        <div className="ingest-meta" id="source-hint">
          {showInvalid ? (
            <span className="field-error">Enter a valid link, for example https://youtu.be/…</span>
          ) : source ? (
            <span className="chip ok">
              <Check size={12} aria-hidden="true" />
              {SOURCE_LABEL[source.kind]} detected
            </span>
          ) : (
            <span className="muted small">YouTube, Twitch, Kick, or a direct video link</span>
          )}
        </div>

        <button
          type="button"
          className="dropzone"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy !== null}
        >
          <Upload size={20} aria-hidden="true" />
          <span className="strong">
            {busy === "upload" ? "Uploading…" : "Drop a video here or click to browse"}
          </span>
          <span className="muted small">mp4, mov, mkv, webm, m4v, flv</span>
        </button>

        {notice && (
          <div
            className={`notice ${notice.tone}`}
            role={notice.tone === "error" ? "alert" : "status"}
          >
            <span>{notice.text}</span>
            {notice.tone === "ok" && (
              <Link to="/app/inbox" className="nowrap" style={{ marginLeft: "auto" }}>
                Open Inbox →
              </Link>
            )}
          </div>
        )}
      </section>

      {isFirstRun && (
        <section className="card stack" aria-labelledby="setup-title">
          <h2 id="setup-title" className="card-title">
            Get set up
          </h2>
          <ol className="checklist">
            {SETUP_STEPS.map((step, i) => (
              <li key={step.label}>
                <span className="check-dot" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  {step.external ? (
                    <a href={step.to} className="strong">
                      {step.label}
                    </a>
                  ) : (
                    <Link to={step.to} className="strong">
                      {step.label}
                    </Link>
                  )}
                  <p className="muted small">{step.hint}</p>
                </div>
              </li>
            ))}
            <li>
              <span className="check-dot" aria-hidden="true">
                3
              </span>
              <div>
                <span className="strong">Create your first clip</span>
                <p className="muted small">Paste a link or drop a file above.</p>
              </div>
            </li>
          </ol>
        </section>
      )}

      <section className="stack" aria-labelledby="recent-title">
        <div className="row between">
          <h2 id="recent-title" className="card-title">
            Recent activity
          </h2>
          {!isFirstRun && <Link to="/app/library">View library →</Link>}
        </div>

        {recentEntries.length > 0 ? (
          <div className="clip-grid">
            {recentEntries.map((item) => (
              <Link key={item.id} to="/app/inbox" className="clip-card">
                <img
                  src={item.thumb}
                  alt=""
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.visibility = "hidden";
                  }}
                />
                <div className="clip-card-shade" />
                <div className="clip-card-top">
                  <span className="badge-solid">
                    <span className={`dot${item.isReady ? " ready" : ""}`} />
                    {item.status}
                  </span>
                  {item.score > 0 && <span className="badge-solid mono">{item.score}</span>}
                </div>
                <div className="clip-card-title truncate">{item.title}</div>
              </Link>
            ))}
          </div>
        ) : isFirstRun ? (
          <EmptyState
            icon={<Film size={20} />}
            title="No clips yet"
            action={
              <button
                type="button"
                className="btn-primary"
                onClick={() => urlInputRef.current?.focus()}
              >
                Paste a link
              </button>
            }
          >
            Clips from your videos and streams show up here once they’re generated.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<Film size={20} />}
            title="Your jobs are still processing"
            action={
              <Link to="/app/inbox" className="btn-secondary">
                Open Inbox
              </Link>
            }
          >
            New clips appear in the Inbox as soon as they’re ready for review.
          </EmptyState>
        )}
      </section>
    </div>
  );
}
