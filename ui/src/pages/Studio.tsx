import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "../lib/api";
import { Button } from "../components/Button";
import { PageHeader } from "../components/ui";
import { ClipPreview, StylePanel } from "../components/StylePanel";
import { lookOf, type ClipLook } from "../lib/look";

interface ClipItem {
  id: string;
  title?: string;
  hook?: string;
  start?: number;
  end?: number;
  status?: string;
  style?: string;
  layout?: string;
  captions?: boolean;
  cover?: string;
  file?: string;
  version?: number;
}

interface TranscriptWord {
  word: string;
  start: number;
  end: number;
}

interface TranscriptLine {
  start: number;
  text: string;
  words?: TranscriptWord[];
}

interface JobDetail {
  id: string;
  title?: string;
  duration?: number;
  clips?: ClipItem[];
  transcript?: TranscriptLine[];
}

interface StatusLooks {
  styles?: Record<string, string>;
  layouts?: Record<string, string>;
}

const DEFAULT_LOOK: ClipLook = lookOf(null);

function formatTimestamp(sec?: number): string {
  if (typeof sec !== "number" || Number.isNaN(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export default function Studio() {
  const [searchParams] = useSearchParams();
  const [recentJobs, setRecentJobs] = useState<JobDetail[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1" | "16:9" | "4:5">("9:16");
  const [autoReframe, setAutoReframe] = useState<boolean>(true);
  const [brandName, setBrandName] = useState<string>("");
  const [statusNote, setStatusNote] = useState<string>("");

  // The look of the clip being edited, and the clip it belongs to
  const [looks, setLooks] = useState<StatusLooks>({});
  const [selectedClipId, setSelectedClipId] = useState<string>("");
  const [look, setLook] = useState<ClipLook>({ ...DEFAULT_LOOK });
  const [saved, setSaved] = useState<ClipLook>({ ...DEFAULT_LOOK });
  const [applying, setApplying] = useState(false);

  // Timeline & Player State
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [clipStart, setClipStart] = useState<number>(0);
  const [clipEnd, setClipEnd] = useState<number>(60);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [highlightedWordIndex, setHighlightedWordIndex] = useState<number | null>(null);

  // Which styles and layouts the server can render
  useEffect(() => {
    void (async () => {
      try {
        const status = await apiFetch<StatusLooks>("/api/status");
        setLooks({ styles: status.styles, layouts: status.layouts });
      } catch {
        // the panel falls back to the styles it knows
      }
    })();
  }, []);

  const loadJob = useCallback(async (id: string) => {
    if (!id) return null;
    setLoading(true);
    setError("");
    setStatusNote("");
    try {
      const data = await apiFetch<JobDetail>(
        `/api/jobs/${encodeURIComponent(id)}`,
      );
      setJob(data);
      setSelectedJobId(data.id || id);
      setClipStart(0);
      setClipEnd(data.duration || 60);
      // open on the first clip, so the Style panel has something to change
      const first = (data.clips || [])[0] || null;
      setSelectedClipId(first?.id || "");
      setLook(lookOf(first));
      setSaved(lookOf(first));
      return data;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to load job";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // The first job to open: the one the Library asked for, else the newest.
  const askedJob = searchParams.get("job");
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const jobs = await apiFetch<JobDetail[]>("/api/jobs");
        if (!active || !Array.isArray(jobs)) return;
        setRecentJobs(jobs);
        const wanted =
          askedJob && jobs.some((j) => j.id === askedJob) ? askedJob : jobs[0]?.id;
        if (wanted) void loadJob(wanted);
      } catch {
        // Ignore job list load errors
      }
    })();
    return () => {
      active = false;
    };
  }, [askedJob, loadJob]);

  const handleSelectJob = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedJobId(val);
    void loadJob(val);
  };

  const clips = job?.clips ?? [];
  const clip = clips.find((c) => c.id === selectedClipId) ?? null;

  /** Picking a clip loads its own look into the panel. */
  const selectClip = (picked: ClipItem) => {
    setSelectedClipId(picked.id);
    setLook(lookOf(picked));
    setSaved(lookOf(picked));
    setClipStart(picked.start || 0);
    setClipEnd(picked.end || 60);
    setStatusNote("");
  };

  /** Has anything about the look changed since the clip was last made? */
  const lookChanged =
    !!clip &&
    (look.style !== saved.style ||
      look.layout !== saved.layout ||
      look.hook !== saved.hook ||
      look.captions !== saved.captions);

  const trimChanged =
    !!clip &&
    (Math.abs(clipStart - (clip.start ?? 0)) > 0.05 ||
      Math.abs(clipEnd - (clip.end ?? 0)) > 0.05);

  /** Send the new look to the server, which makes the clip again. */
  const applyLook = async () => {
    if (!clip || !job) {
      setStatusNote("Pick a clip first.");
      return;
    }
    setApplying(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        style: look.style,
        layout: look.layout,
        captions: look.captions,
        hook: look.hook,
      };
      if (trimChanged) {
        body.start = Number(clipStart.toFixed(2));
        body.end = Number(clipEnd.toFixed(2));
      }
      const updated = await apiFetch<JobDetail>(
        `/api/jobs/${encodeURIComponent(job.id)}/clips/${encodeURIComponent(clip.id)}`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
      setJob(updated);
      const fresh =
        (updated.clips || []).find((c) => c.id === clip.id) ?? null;
      setSaved(lookOf(fresh));
      setStatusNote("Making this clip again with the new look.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not change the look.");
    } finally {
      setApplying(false);
    }
  };

  const handleSave = () => {
    if (lookChanged || trimChanged) {
      void applyLook();
      return;
    }
    setStatusNote(
      clip ? "Nothing to change: this clip already looks like this." : "Pick a clip first.",
    );
  };

  const handleExportClip = () => {
    if (!job || !clip) {
      setStatusNote("Select a job first.");
      return;
    }
    if (clip.status !== "done" || !clip.file) {
      setStatusNote("This clip is still being made.");
      return;
    }
    window.location.href = `/media/${encodeURIComponent(job.id)}/${encodeURIComponent(clip.file)}?download=1`;
  };

  const filteredJobs = recentJobs.filter(
    (j) =>
      j.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (j.title && j.title.toLowerCase().includes(searchTerm.toLowerCase())),
  );

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-bg text-fg">
      {/* Top Header & Job/Clip Selector */}
      <div className="p-4 border-b border-line flex items-center justify-between gap-4 bg-surface-1 shrink-0">
        <PageHeader title="Studio & Editor" />

        <div className="flex items-center gap-3 flex-1 max-w-xl">
          <input
            type="text"
            placeholder="Search jobs..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="input w-1/3"
          />
          <select
            value={selectedJobId}
            onChange={handleSelectJob}
            className="input flex-1"
          >
            <option value="" disabled>Select a recent job or clip...</option>
            {filteredJobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.title || `Job ${j.id}`} ({formatTimestamp(j.duration)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main 3-Pane Fixed Viewport Layout */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">

        {/* Left Pane: Timeline & Clips (4 cols) */}
        <div className="lg:col-span-4 border-r border-line flex flex-col h-full bg-surface-1 overflow-hidden">
          <div className="p-3 border-b border-line flex items-center justify-between">
            <span className="font-semibold text-sm">Timeline</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-fg-muted">Zoom</span>
              <input
                type="range"
                min="1"
                max="5"
                step="0.5"
                value={zoomLevel}
                onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
                className="w-20"
              />
            </div>
          </div>

          {/* Waveform & Draggable Handles */}
          <div className="p-4 border-b border-line bg-surface-2 flex flex-col gap-2 relative">
            <div className="text-xs flex justify-between text-fg-muted">
              <span>{formatTimestamp(clipStart)}</span>
              <span>Playhead: {formatTimestamp(currentTime)}</span>
              <span>{formatTimestamp(clipEnd)}</span>
            </div>

            {/* Interactive Visual Waveform Representation */}
            <div
              className="h-24 bg-surface-3 relative rounded overflow-hidden cursor-pointer flex items-end gap-px p-1"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const clickX = e.clientX - rect.left;
                const pct = clickX / rect.width;
                setCurrentTime((job?.duration || 120) * pct);
              }}
            >
              {Array.from({ length: Math.floor(40 * zoomLevel) }).map((_, i) => {
                const heightPct = Math.sin(i * 0.5) * 40 + 50;
                return (
                  <div
                    key={i}
                    className="flex-1 bg-primary-500 opacity-60 rounded-xs"
                    style={{ height: `${heightPct}%` }}
                  />
                );
              })}

              {/* In Handle */}
              <div
                className="absolute top-0 bottom-0 w-2 bg-lime cursor-ew-resize opacity-80"
                style={{ left: `${(clipStart / (job?.duration || 120)) * 100}%` }}
              />
              {/* Out Handle */}
              <div
                className="absolute top-0 bottom-0 w-2 bg-red-500 cursor-ew-resize opacity-80"
                style={{ left: `${(clipEnd / (job?.duration || 120)) * 100}%` }}
              />
              {/* Playhead */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white z-10"
                style={{ left: `${(currentTime / (job?.duration || 120)) * 100}%` }}
              />
            </div>
          </div>

          {/* Clip List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <p className="text-xs font-semibold text-fg-muted mb-2 uppercase">Detected Clips</p>
            {clips.length === 0 ? (
              <p className="text-xs text-fg-muted">No clips detected.</p>
            ) : (
              clips.map((c) => {
                const on = c.id === selectedClipId;
                return (
                  <div
                    key={c.id}
                    className={`p-3 rounded bg-surface-2 border text-xs flex justify-between items-center transition-colors ${
                      on ? "border-primary-500" : "border-line"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-fg truncate">{c.title || c.hook || c.id}</p>
                      <p className="text-fg-muted mt-0.5">
                        {formatTimestamp(c.start)} – {formatTimestamp(c.end)}
                        {c.status && c.status !== "done" ? ` · ${c.status}` : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={on ? "primary" : "secondary"}
                      onClick={() => selectClip(c)}
                    >
                      {on ? "Editing" : "Edit"}
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Middle Pane: Transcript (4 cols) */}
        <div className="lg:col-span-4 border-r border-line flex flex-col h-full bg-surface-1 overflow-hidden">
          <div className="p-3 border-b border-line">
            <span className="font-semibold text-sm">Transcript</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loading ? (
              // Skeleton Loaders
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="animate-pulse flex gap-2">
                    <div className="h-4 w-12 bg-surface-3 rounded" />
                    <div className="h-4 flex-1 bg-surface-3 rounded" />
                  </div>
                ))}
              </div>
            ) : job?.transcript && job.transcript.length > 0 ? (
              job.transcript.map((line, lineIdx) => (
                <div
                  key={lineIdx}
                  className="p-2 rounded hover:bg-surface-2 cursor-pointer transition-colors text-sm"
                  onClick={() => setCurrentTime(line.start)}
                >
                  <span className="text-xs font-mono text-primary-400 mr-2">
                    {formatTimestamp(line.start)}
                  </span>
                  <span>
                    {line.words ? (
                      line.words.map((w, wIdx) => (
                        <span
                          key={wIdx}
                          className={`mr-1 ${
                            highlightedWordIndex === wIdx ? "bg-amber text-ink px-0.5 rounded" : ""
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCurrentTime(w.start);
                            setHighlightedWordIndex(wIdx);
                          }}
                        >
                          {w.word}
                        </span>
                      ))
                    ) : (
                      line.text
                    )}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-fg-muted">No transcript available for this job.</p>
            )}
          </div>
        </div>

        {/* Right Pane: Preview & Settings (4 cols) */}
        <div className="lg:col-span-4 flex flex-col h-full bg-surface-1 overflow-y-auto p-4 space-y-6">
          {/* The clip as it will look, drawn with the same geometry the server renders with */}
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <span className="font-semibold text-sm">Preview (9:16)</span>
              {clip && (
                <span className="truncate text-xs text-fg-muted">
                  {clip.title || clip.hook || clip.id}
                </span>
              )}
            </div>
            <ClipPreview
              look={look}
              cover={
                job && clip?.cover
                  ? `/media/${encodeURIComponent(job.id)}/${encodeURIComponent(clip.cover)}?v=${clip.version ?? 0}`
                  : undefined
              }
              words={clip?.title || clip?.hook || ""}
            />
            {(lookChanged || trimChanged) && (
              <p className="mt-2 text-center text-xs text-fg-muted">
                Not made yet. Press Update video to make the clip again.
              </p>
            )}
          </div>

          {/* Style: captions, layout and the big text. The clip is made again when it changes. */}
          <StylePanel
            look={look}
            styles={looks.styles || {}}
            layouts={looks.layouts || {}}
            disabled={!clip || applying}
            onChange={(changes) => setLook((prev) => ({ ...prev, ...changes }))}
          />

          {!clip && (
            <p className="text-xs text-fg-muted">
              Pick a clip on the left to change how it looks.
            </p>
          )}

          <div>
            <Button
              variant="primary"
              className="w-full"
              disabled={!clip || applying || (!lookChanged && !trimChanged)}
              loading={applying}
              onClick={() => void applyLook()}
            >
              Update video
            </Button>
          </div>

          {/* Aspect Ratio Options */}
          <div>
            <label className="text-xs font-semibold text-fg-muted block mb-2 uppercase">Aspect Ratio</label>
            <div className="grid grid-cols-4 gap-2">
              {(["9:16", "1:1", "16:9", "4:5"] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`py-1.5 rounded text-xs font-medium border ${
                    aspectRatio === ratio
                      ? "border-primary-500 bg-primary-500 text-ink"
                      : "border-line bg-surface-2 text-fg"
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          {/* Auto Reframe & Branding */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="reframe"
                checked={autoReframe}
                onChange={(e) => setAutoReframe(e.target.checked)}
              />
              <label htmlFor="reframe" className="text-sm">Auto-reframe active speaker</label>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="brand-overlay" className="text-xs font-semibold text-fg-muted uppercase">
                Brand Overlay
              </label>
              <input
                id="brand-overlay"
                type="text"
                className="input"
                placeholder="Enter brand name/handle"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
              />
            </div>
          </div>
        </div>

      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="p-4 border-t border-line bg-surface-1 flex items-center justify-between shrink-0">
        <span className={`text-xs ${error ? "text-red" : "text-fg-muted"}`}>{error || statusNote}</span>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={handleSave}
            disabled={applying}
            loading={applying}
          >
            Save changes
          </Button>
          <Button
            variant="primary"
            onClick={handleExportClip}
            disabled={!clip || clip.status !== "done"}
          >
            Download clip
          </Button>
        </div>
      </div>
    </div>
  );
}

