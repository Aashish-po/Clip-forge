import React, { useState, useRef } from "react";
import { apiFetch } from "../lib/api";

interface ClipItem {
  id: string;
  title?: string;
  hook?: string;
  start?: number;
  end?: number;
  status?: string;
}

interface TranscriptLine {
  start: number;
  text: string;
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

export default function App() {
  const [jobInput, setJobInput] = useState<string>("");
  const [jobId, setJobId] = useState<string>("");
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "1:1">("9:16");
  const [autoReframe, setAutoReframe] = useState<boolean>(true);
  const [captions, setCaptions] = useState<string>("Auto-generated");
  const [brandName, setBrandName] = useState<string>("");
  const [statusNote, setStatusNote] = useState<string>("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadJob = async (id: string) => {
    setLoading(true);
    setError("");
    setStatusNote("");
    try {
      const data = await apiFetch<JobDetail>(
        `/api/jobs/${encodeURIComponent(id)}`,
      );
      setJob(data);
      setJobId(data.id || id);
      return data;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to load job";
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = jobInput.trim();
    if (!value) return;
    await loadJob(value);
    setJobInput("");
    inputRef.current?.focus();
  };

  const handleAddClip = () => {
    setStatusNote(
      jobId
        ? `Added new clip segment draft for job ${jobId} (${aspectRatio}).`
        : `Drafted new clip segment (${aspectRatio}). Load a job to save against it.`,
    );
  };

  const handleApplyBranding = () => {
    const trimmed = brandName.trim();
    setStatusNote(
      trimmed
        ? `Applied branding "${trimmed}" (${aspectRatio}, ${captions}).`
        : "Enter a brand name before applying branding.",
    );
  };

  const handleExportClip = () => {
    setStatusNote(
      jobId
        ? `Queued clip export for ${jobId} in ${aspectRatio} with ${captions.toLowerCase()} captions.`
        : `Select or load a job first to export a clip in ${aspectRatio}.`,
    );
  };

  const durationLabel = job?.duration ? `${Math.round(job.duration)}s` : "120s";
  const clips = job?.clips ?? [];
  const transcriptLines: TranscriptLine[] =
    job?.transcript && job.transcript.length > 0
      ? job.transcript
      : [
          { start: 0, text: "Hello and welcome..." },
          { start: 15, text: "This is a transcript line..." },
          { start: 30, text: "More transcript content..." },
        ];

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
          App &amp; Editor
        </h2>
        <p className="text-sm text-[#8A9A94] mt-1">
          Edit clips, adjust timing, and add branding to your vertical videos.
        </p>
      </div>

      {/* Job Selector */}
      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6">
        <form onSubmit={handleSubmit}>
          <div className="flex gap-3">
            <input
              ref={inputRef}
              type="text"
              value={jobInput}
              onChange={(e) => setJobInput(e.target.value)}
              placeholder="Enter job ID or paste URL..."
              className="flex-1 bg-[#0B100E] border border-[#657770] rounded-md px-4 py-2 text-sm text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:border-[#17C37B]"
            />
            <button
              type="submit"
              disabled={loading || !jobInput.trim()}
              className="bg-[#17C37B] hover:bg-[#2FD38C] text-[#07110C] font-semibold px-5 py-2 rounded-md text-sm transition-colors disabled:opacity-50"
            >
              {loading ? "Loading..." : "Load"}
            </button>
          </div>
          {error && <p className="text-xs text-[#F2555A] mt-2">{error}</p>}
          {statusNote && !error && (
            <p className="text-xs text-[#17C37B] mt-2">{statusNote}</p>
          )}
        </form>
      </div>

      {/* Timeline, Transcript & Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Timeline */}
        <div className="lg:col-span-1 bg-[#121916] border border-[#26312D] rounded-lg h-[500px] flex flex-col justify-between overflow-hidden">
          <div className="flex flex-col min-h-0 flex-1">
            <div className="p-4 border-b border-[#26312D] flex items-center justify-between">
              <span className="text-sm font-medium text-[#EAF0ED]">
                Timeline
              </span>
              <span className="text-xs text-[#8A9A94]">{durationLabel}</span>
            </div>
            <div className="h-44 bg-[#1A2320] relative shrink-0">
              <div className="h-full w-full bg-gradient-to-b from-[#17C37B]/30 to-transparent" />
            </div>
            <div className="p-3 overflow-y-auto space-y-2 flex-1">
              {clips.length === 0 ? (
                <p className="text-xs text-[#8A9A94]">No clips loaded yet.</p>
              ) : (
                clips.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-md bg-[#0B100E] border border-[#26312D] text-xs"
                  >
                    <p className="font-medium text-[#EAF0ED] truncate">
                      {c.title || c.hook || c.id}
                    </p>
                    <p className="text-[#8A9A94] mt-0.5">
                      {formatTimestamp(c.start)} – {formatTimestamp(c.end)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="p-4 border-t border-[#26312D]">
            <button
              type="button"
              onClick={handleAddClip}
              className="w-full bg-[#17C37B] text-[#07110C] font-semibold py-2 rounded-md hover:bg-[#2FD38C] text-sm transition-colors"
            >
              Add Clip
            </button>
          </div>
        </div>

        {/* Middle: Transcript */}
        <div className="lg:col-span-1 bg-[#121916] border border-[#26312D] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[#26312D] flex items-center justify-between">
            <span className="text-sm font-medium text-[#EAF0ED]">
              Transcript
            </span>
            {job?.title && (
              <span className="text-xs text-[#8A9A94] truncate max-w-[160px]">
                {job.title}
              </span>
            )}
          </div>
          <div className="h-[300px] overflow-y-auto p-4 bg-[#1A2320] text-sm text-[#C5D5C8] space-y-2">
            {transcriptLines.map((line, idx) => (
              <div
                key={`${line.start}-${idx}`}
                className="p-3 bg-[#0B100E] rounded-md cursor-pointer hover:bg-[#17C37B]/20 transition-colors"
              >
                <span className="font-medium text-[#EAF0ED] mr-2">
                  {formatTimestamp(line.start)}
                </span>
                {line.text}
              </div>
            ))}
          </div>
        </div>

        {/* Right: Preview / Actions */}
        <div className="lg:col-span-1 bg-[#121916] border border-[#26312D] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[#26312D] flex items-center justify-between">
            <span className="text-sm font-medium text-[#EAF0ED]">Preview</span>
            <span className="text-xs text-[#8A9A94]">{aspectRatio}</span>
          </div>
          <div className="h-[200px] bg-[#1A2320] flex items-center justify-center text-xs text-[#8A9A94]">
            {jobId ? `Job: ${jobId}` : "No video loaded"}
          </div>
          <div className="p-4 space-y-4">
            <h3 className="text-lg font-bold text-[#EAF0ED]">Clip Settings</h3>

            {/* Aspect Ratio Toggle */}
            <div>
              <p className="text-sm text-[#8A9A94] mb-2">Aspect Ratio</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAspectRatio("9:16")}
                  className={`flex-1 flex items-center justify-center py-2 rounded-md border text-sm font-medium transition-colors ${
                    aspectRatio === "9:16"
                      ? "border-[#17C37B] bg-[#17C37B] text-[#07110C]"
                      : "border-[#657770] bg-transparent text-[#EAF0ED]"
                  }`}
                >
                  9:16
                </button>
                <button
                  type="button"
                  onClick={() => setAspectRatio("1:1")}
                  className={`flex-1 flex items-center justify-center py-2 rounded-md border text-sm font-medium transition-colors ${
                    aspectRatio === "1:1"
                      ? "border-[#17C37B] bg-[#17C37B] text-[#07110C]"
                      : "border-[#657770] bg-transparent text-[#EAF0ED]"
                  }`}
                >
                  1:1
                </button>
              </div>
            </div>

            {/* Auto-Reframe Toggle */}
            <div>
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  id="autoreframe"
                  checked={autoReframe}
                  onChange={(e) => setAutoReframe(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded bg-[#0B100E] border border-[#657770] cursor-pointer accent-[#17C37B]"
                />
                <label
                  htmlFor="autoreframe"
                  className="text-sm text-[#EAF0ED] cursor-pointer"
                >
                  Auto-reframe
                </label>
              </div>
              <p className="text-xs text-[#8A9A94] mt-1">
                Automatically adjust crop to keep subject in frame
              </p>
            </div>

            {/* Dynamic Captions */}
            <div>
              <label
                htmlFor="captions-select"
                className="block text-sm text-[#8A9A94] mb-2"
              >
                Captions
              </label>
              <select
                id="captions-select"
                value={captions}
                onChange={(e) => setCaptions(e.target.value)}
                className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#17C37B]"
              >
                <option value="Auto-generated">Auto-generated</option>
                <option value="Custom">Custom</option>
                <option value="Burned-in">Burned-in</option>
              </select>
            </div>

            {/* Branding */}
            <div>
              <label
                htmlFor="brand-input"
                className="block text-sm text-[#8A9A94] mb-2"
              >
                Branding
              </label>
              <div className="flex items-center gap-3">
                <input
                  id="brand-input"
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Brand name"
                  className="flex-1 bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] placeholder-[#8A9A94] focus:outline-none focus:border-[#17C37B]"
                />
                <button
                  type="button"
                  onClick={handleApplyBranding}
                  className="bg-[#17C37B] text-[#07110C] py-2 px-4 rounded-md text-sm font-medium hover:bg-[#2FD38C] transition-colors"
                >
                  Apply
                </button>
              </div>
              <p className="text-xs text-[#8A9A94] mt-1">
                Add logo/watermark to clips
              </p>
            </div>

            {/* Export */}
            <button
              type="button"
              onClick={handleExportClip}
              className="w-full bg-[#F0A93B] text-[#07110C] font-semibold py-3 rounded-md hover:bg-[#E6B251] text-sm transition-colors"
            >
              Export Clip
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
