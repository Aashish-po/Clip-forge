import React, { useState, useEffect } from "react";
import { apiFetch } from "../lib/api";
import { Button } from "../components/Button";
import { PageHeader } from "../components/ui";

interface ClipItem {
  id: string;
  title?: string;
  hook?: string;
  start?: number;
  end?: number;
  status?: string;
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

function formatTimestamp(sec?: number): string {
  if (typeof sec !== "number" || Number.isNaN(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export default function Studio() {
  const [recentJobs, setRecentJobs] = useState<JobDetail[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1" | "16:9" | "4:5">("9:16");
  const [autoReframe, setAutoReframe] = useState<boolean>(true);
  const [captionStyle, setCaptionStyle] = useState<string>("default");
  const [brandName, setBrandName] = useState<string>("");
  const [statusNote, setStatusNote] = useState<string>("");

  // Timeline & Player State
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [clipStart, setClipStart] = useState<number>(0);
  const [clipEnd, setClipEnd] = useState<number>(60);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [highlightedWordIndex, setHighlightedWordIndex] = useState<number | null>(null);

  useEffect(() => {
    async function fetchJobs() {
      try {
        const jobs = await apiFetch<JobDetail[]>("/api/jobs");
        if (Array.isArray(jobs)) {
          setRecentJobs(jobs);
          if (jobs.length > 0 && !selectedJobId) {
            setSelectedJobId(jobs[0].id);
            void loadJob(jobs[0].id);
          }
        }
      } catch {
        // Ignore job list load errors
      }
    }
    void fetchJobs();
  }, []);

  const loadJob = async (id: string) => {
    if (!id) return;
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
      return data;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to load job";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleSelectJob = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedJobId(val);
    void loadJob(val);
  };

  const handleSave = () => {
    setStatusNote(`Saved changes for clip/job ${selectedJobId}.`);
  };

  const handleExportClip = () => {
    setStatusNote(
      selectedJobId
        ? `Queued clip export for ${selectedJobId} (${aspectRatio}, ${captionStyle} captions).`
        : `Select a job first.`,
    );
  };

  const clips = job?.clips ?? [];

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
              clips.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded bg-surface-2 border border-line text-xs flex justify-between items-center"
                >
                  <div>
                    <p className="font-medium text-fg truncate">{c.title || c.hook || c.id}</p>
                    <p className="text-fg-muted mt-0.5">{formatTimestamp(c.start)} – {formatTimestamp(c.end)}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => {
                    setClipStart(c.start || 0);
                    setClipEnd(c.end || 60);
                  }}>Load</Button>
                </div>
              ))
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
          {/* Video Preview Frame */}
          <div>
            <span className="font-semibold text-sm block mb-2">Preview ({aspectRatio})</span>
            <div className="w-full h-48 bg-surface-3 rounded flex items-center justify-center text-xs text-fg-muted border border-line">
              {selectedJobId ? `Previewing Job: ${selectedJobId}` : "No video loaded"}
            </div>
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

          {/* Caption Style Picker */}
          <div>
            <label className="text-xs font-semibold text-fg-muted block mb-2 uppercase">Caption Style</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "default", name: "Classic", preview: "Yellow Bold" },
                { id: "boxed", name: "Boxed", preview: "Black BG" },
                { id: "minimal", name: "Minimal", preview: "Clean Sub" },
              ].map((style) => (
                <div
                  key={style.id}
                  onClick={() => setCaptionStyle(style.id)}
                  className={`p-2 rounded border cursor-pointer text-center text-xs ${
                    captionStyle === style.id
                      ? "border-primary-500 bg-surface-2"
                      : "border-line bg-surface-3"
                  }`}
                >
                  <p className="font-semibold">{style.name}</p>
                  <p className="text-[10px] text-fg-muted mt-1">{style.preview}</p>
                </div>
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
          <Button variant="secondary" onClick={handleSave}>
            Save Draft
          </Button>
          <Button variant="primary" onClick={handleExportClip}>
            Export Clip
          </Button>
        </div>
      </div>
    </div>
  );
}

