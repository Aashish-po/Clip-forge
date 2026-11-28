import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { apiFetch, useSync } from "../lib/api";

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

const VIDEO_EXTENSIONS = [
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".m4v",
  ".ts",
  ".flv",
];

function isVideoFile(file: File): boolean {
  return (
    file.type.startsWith("video/") ||
    VIDEO_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext))
  );
}

export default function Dashboard() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [jobs, setJobs] = useState<unknown[]>([]);
  const [recentClips, setRecentClips] = useState<InboxEntry[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sync = useSync();
  const syncVersion = typeof sync?.v === "string" ? sync.v : "";

  const loadData = useCallback(async () => {
    try {
      const [jobList, inbox] = await Promise.all([
        apiFetch<unknown[]>("/api/jobs"),
        apiFetch<InboxResponse>("/api/inbox"),
      ]);
      setJobs(Array.isArray(jobList) ? jobList : []);
      setRecentClips((inbox?.clips ?? []).slice(0, 4));
    } catch {
      // Dashboard degrades gracefully when offline or unauthenticated.
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  const uploadVideoFile = useCallback(
    async (file: File) => {
      setLoading(true);
      setError("");
      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("options", "{}");
        formData.append("creator", "");
        await apiFetch("/api/upload", {
          method: "POST",
          body: formData,
        });
        await loadData();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setLoading(false);
      }
    },
    [loadData],
  );

  const handleIngest = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setError("");
    try {
      await apiFetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({ url: url.trim() }),
      });
      setUrl("");
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start job");
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragActive(false);
      const files = Array.from(e.dataTransfer.files).filter(isVideoFile);
      if (files.length === 0) return;
      await uploadVideoFile(files[0]);
    },
    [uploadVideoFile],
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (!nextTarget || !e.currentTarget.contains(nextTarget)) {
      setDragActive(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !isVideoFile(file)) return;
    await uploadVideoFile(file);
  };

  const recentEntries = recentClips.map((c, idx) => {
    const status = c.clip.status || "Processing";
    const isReady = status === "Ready" || status === "done";
    return {
      id: `${c.jobId}-${c.start ?? idx}`,
      thumb: c.clip.thumb || `/media/${c.jobId}/thumb.jpg`,
      title: c.clip.title || c.title || "Clip",
      status,
      isReady,
      score: Math.round(c.clip.score || 0),
    };
  });

  return (
    <div
      className="max-w-6xl mx-auto space-y-8 px-4 md:px-0"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mp4,.mov,.mkv,.webm,.m4v,.ts,.flv"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />

      {dragActive && (
        <div className="fixed inset-0 z-50 bg-[#00c0ff]/10 border border-[#00c0ff]/50 rounded-[14px] flex items-center justify-center pointer-events-none">
          <div className="bg-[#0B100E]/95 border border-[#00c0ff] rounded-[14px] p-8 text-center backdrop-blur-sm">
            <div className="text-[#00c0ff] font-medium text-lg mb-2">
              Drop video file here
            </div>
            <p className="text-[#B7C4BE] text-sm">mp4, mov, mkv, webm</p>
          </div>
        </div>
      )}

      <section className="bg-[#121916] border border-[#26312D] rounded-[18px] p-8 md:p-12 text-center space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold text-[#EAF0ED] tracking-tight">
            Create AI-Powered Clips in Minutes
          </h1>
          <p className="text-[#B7C4BE] text-sm max-w-lg mx-auto">
            Paste a YouTube, Twitch, or Kick link — or drag a video file — to
            extract vertical clips.
          </p>
        </div>

        <form
          onSubmit={handleIngest}
          className="flex flex-col md:flex-row items-center gap-4 max-w-3xl mx-auto"
        >
          <div className="flex-1 w-full">
            <input
              ref={urlInputRef}
              type="text"
              autoComplete="off"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste YouTube, Twitch, or Video Link"
              className="w-full px-5 py-4 rounded-[12px] bg-[#0B100E] border border-[#657770] text-[#EAF0ED] text-base placeholder-[#8A9A94] focus:outline-none focus:border-[#00c0ff] transition-colors"
            />
            {error && (
              <p className="text-left text-xs text-[#F2555A] mt-1">{error}</p>
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="bg-[#00c0ff] hover:bg-[#26cfff] text-[#07110C] font-semibold px-8 py-4 rounded-[12px] text-base transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {loading ? "Ingesting…" : "Ingest & Clip"}
          </button>
        </form>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="text-xs text-[#8A9A94] hover:text-[#B7C4BE] underline decoration-[#26312D] hover:decoration-[#00c0ff] transition-colors"
        >
          Or drag &amp; drop / choose a video file
        </button>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-[#EAF0ED]">
            Recent Activity
          </h2>
          {jobs.length > 0 && (
            <Link
              to="/app/library"
              className="text-sm text-[#00c0ff] hover:underline"
            >
              View Library →
            </Link>
          )}
        </div>

        {jobs.length === 0 ? (
          <div className="bg-[#121916] border border-[#26312D] rounded-[12px] p-10 text-center">
            <div className="w-10 h-10 rounded-[10px] bg-[#1A2320] flex items-center justify-center mx-auto mb-4">
              <span className="text-[#B7C4BE]">📥</span>
            </div>
            <h3 className="font-semibold text-[#EAF0ED] mb-2">
              Create your first clip
            </h3>
            <p className="text-[#8A9A94] text-sm max-w-xs mx-auto mb-6">
              Paste a link above to start generating AI-powered clips from your
              videos.
            </p>
            <button
              type="button"
              onClick={() => urlInputRef.current?.focus()}
              className="inline-flex items-center gap-2 bg-[#00c0ff] text-[#07110C] font-semibold px-5 py-2.5 rounded-[10px] text-sm transition-colors hover:bg-[#26cfff]"
            >
              Paste a link
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {recentEntries.map((item) => (
              <div
                key={item.id}
                className="relative group bg-[#121916] border border-[#26312D] rounded-[12px] overflow-hidden aspect-square"
              >
                <img
                  src={item.thumb}
                  alt={item.title}
                  className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity duration-300"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
                <div className="absolute inset-0 bg-black/40 group-hover:bg-black/0 transition-colors duration-300">
                  <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-1 rounded-md bg-black/60 backdrop-blur-sm">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        item.isReady ? "bg-[#00c0ff]" : "bg-[#f0a93b]"
                      }`}
                    />
                    <span className="text-[10px] font-medium text-[#EAF0ED]">
                      {item.status}
                    </span>
                  </div>
                  {item.score > 0 && (
                    <div className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/60 backdrop-blur-sm text-[10px] font-medium text-[#EAF0ED]">
                      {item.score}
                    </div>
                  )}
                </div>
                <div className="absolute bottom-2 left-2 px-2 py-1 rounded-md bg-black/70 backdrop-blur-sm text-[11px] text-[#EAF0ED] truncate max-w-[80%]">
                  {item.title}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
