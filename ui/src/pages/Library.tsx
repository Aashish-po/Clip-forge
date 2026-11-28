import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch } from "../lib/api";
import {
  type ClipItem,
  clipKey,
  formatDuration,
  clipDownloadUrl,
} from "../lib/clips";

type StatusFilter = "all" | "draft" | "ready" | "scheduled" | "published";
type SourceFilter = "all" | "youtube" | "twitch" | "kick";
type RatioFilter = "all" | "9:16" | "1:1";

interface FilterState {
  status: StatusFilter;
  source: SourceFilter;
  ratio: RatioFilter;
  tag: string;
}

interface RawClip {
  start: number;
  end: number;
  file?: string;
  thumb?: string;
  hook?: string;
  title?: string;
  score?: number;
  status?: string;
  ratio?: string;
  tags?: string[];
}

interface RawJob {
  id: string;
  creator?: string | null;
  title?: string;
  url?: string;
  duration?: number;
  clips?: RawClip[];
}

interface LibraryClip extends ClipItem {
  status?: string;
  ratio?: string;
  tags?: string[];
  sourceUrl?: string;
}

export default function LibraryPage() {
  const [clips, setClips] = useState<LibraryClip[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>({
    status: "all",
    source: "all",
    ratio: "all",
    tag: "all",
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    try {
      const jobs = await apiFetch<RawJob[]>("/api/jobs");
      const allClips: LibraryClip[] = [];
      for (const job of Array.isArray(jobs) ? jobs : []) {
        for (const clip of job.clips ?? []) {
          allClips.push({
            jobId: job.id,
            clip: {
              start: clip.start,
              end: clip.end,
              file: clip.file,
              thumb: clip.thumb,
              hook: clip.hook,
              title: clip.title,
              score: clip.score,
            },
            creator: job.creator ?? null,
            title: clip.title || clip.hook || job.title || "Untitled",
            score: clip.score ?? 0,
            duration: job.duration ?? Math.max(0, clip.end - clip.start),
            start: clip.start,
            end: clip.end,
            status: clip.status,
            ratio: clip.ratio,
            tags: clip.tags,
            sourceUrl: job.url,
          });
        }
      }
      setClips(allClips);
    } catch (err: unknown) {
      console.error("Failed to load library clips", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const interval = setInterval(() => {
      void loadData();
    }, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  const applyFilter = (item: LibraryClip): boolean => {
    if (filters.status !== "all") {
      const normalized = (item.status || "").toLowerCase();
      if (normalized && normalized !== filters.status) return false;
    }
    if (filters.source !== "all") {
      const combined =
        `${item.sourceUrl ?? ""} ${item.clip.file ?? ""}`.toLowerCase();
      if (!combined.includes(filters.source)) return false;
    }
    if (filters.ratio !== "all") {
      if (item.ratio && item.ratio !== filters.ratio) return false;
    }
    if (filters.tag !== "all") {
      const tags = (item.tags ?? []).map((t) => t.toLowerCase());
      const haystack =
        `${item.title} ${item.clip.hook ?? ""} ${tags.join(" ")}`.toLowerCase();
      if (!haystack.includes(filters.tag.toLowerCase())) return false;
    }
    return true;
  };

  const visibleClips = clips.filter(applyFilter);

  const toggleSelect = (key: string) => {
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key],
    );
  };

  const handleAction = async (
    jobId: string,
    start: number,
    action: "reject" | "post",
  ) => {
    const key = clipKey(jobId, start);
    setActionLoading(`${key}-${action}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch(
        `/api/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(String(start))}/${action}`,
        { method: "POST" },
      );
      setSelectedIds((prev) => prev.filter((id) => id !== key));
      setStatusMsg(
        action === "post" ? "Clip queued for posting." : "Clip rejected.",
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setActionLoading(null);
    }
  };

  const handleBulkAction = async (action: "reject" | "post") => {
    if (selectedIds.length === 0) return;
    setActionLoading(`bulk-${action}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const targets = clips.filter((c) =>
        selectedIds.includes(clipKey(c.jobId, c.start)),
      );
      for (const item of targets) {
        await apiFetch(
          `/api/jobs/${encodeURIComponent(item.jobId)}/clips/${encodeURIComponent(String(item.start))}/${action}`,
          { method: "POST" },
        );
      }
      setSelectedIds([]);
      setStatusMsg(
        action === "post"
          ? `Queued ${targets.length} clip(s) for posting.`
          : `Rejected ${targets.length} clip(s).`,
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Bulk action failed");
    } finally {
      setActionLoading(null);
    }
  };

  const handleShare = async (e: React.MouseEvent, item: LibraryClip) => {
    e.stopPropagation();
    const shareUrl = `${window.location.origin}/app/studio?job=${encodeURIComponent(item.jobId)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: item.title || "Clip",
          text: "Check out this clip from ClipForge",
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy.
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatusMsg("Link copied to clipboard.");
    } catch {
      setErrorMsg("Could not copy link to clipboard.");
    }
  };

  const resetFilters = () => {
    setFilters({ status: "all", source: "all", ratio: "all", tag: "all" });
  };

  if (loading) {
    return (
      <div className="p-10 text-sm text-[#8A9A94]">Loading library...</div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6 md:p-8">
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="text-xl font-bold tracking-tight text-[#EAF0ED]">
            Clips Library
          </h2>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs text-[#8A9A94] hover:text-[#EAF0ED] transition-colors"
          >
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4 md:grid-cols-4">
          <div>
            <p className="text-sm text-[#8A9A94] mb-1">Status</p>
            <select
              value={filters.status}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFilters((f) => ({
                  ...f,
                  status: e.target.value as StatusFilter,
                }))
              }
              className="bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors w-full"
            >
              <option value="all">All</option>
              <option value="draft">Draft</option>
              <option value="ready">Ready</option>
              <option value="scheduled">Scheduled</option>
              <option value="published">Published</option>
            </select>
          </div>
          <div>
            <p className="text-sm text-[#8A9A94] mb-1">Source</p>
            <select
              value={filters.source}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFilters((f) => ({
                  ...f,
                  source: e.target.value as SourceFilter,
                }))
              }
              className="bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors w-full"
            >
              <option value="all">All</option>
              <option value="youtube">YouTube</option>
              <option value="twitch">Twitch</option>
              <option value="kick">Kick</option>
            </select>
          </div>
          <div>
            <p className="text-sm text-[#8A9A94] mb-1">Ratio</p>
            <select
              value={filters.ratio}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFilters((f) => ({
                  ...f,
                  ratio: e.target.value as RatioFilter,
                }))
              }
              className="bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors w-full"
            >
              <option value="all">All</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
            </select>
          </div>
          <div>
            <p className="text-sm text-[#8A9A94] mb-1">Tags</p>
            <select
              value={filters.tag}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                setFilters((f) => ({ ...f, tag: e.target.value }))
              }
              className="bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#00c0ff] transition-colors w-full"
            >
              <option value="all">All</option>
              <option value="viral">Viral</option>
              <option value="energy">Energy</option>
              <option value="funny">Funny</option>
              <option value="tutorial">Tutorial</option>
              <option value="highlight">Highlight</option>
            </select>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#2A1315] border border-[#4A2024] text-[#F2555A] rounded-lg px-4 py-3 text-sm">
          {errorMsg}
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="bg-[#10241B] border border-[#1E4634] text-[#17C37B] rounded-lg px-4 py-3 text-sm">
          {statusMsg}
        </div>
      )}

      <div className="bg-[#121916] border border-[#26312D] rounded-lg overflow-hidden">
        {visibleClips.length === 0 ? (
          <div className="p-16 text-center bg-[#0B100E] rounded-xl border border-dashed border-[#26312D] m-6">
            <h3 className="text-lg font-semibold text-[#EAF0ED] mb-2">
              No clips found
            </h3>
            <p className="text-[#8A9A94] text-sm max-w-md mx-auto">
              No clips match your filter criteria. Try adjusting the filters
              above or check back later for new clips from your streams.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 p-5 pb-24">
            {visibleClips.map((item) => {
              const key = clipKey(item.jobId, item.start);
              const isSelected = selectedIds.includes(key);
              const durationSec = Math.round(
                item.duration || item.end - item.start,
              );
              const thumbUrl =
                item.clip.thumb ||
                `/media/${encodeURIComponent(item.jobId)}/thumb.jpg`;
              const downloadUrl = clipDownloadUrl(item);

              return (
                <div
                  key={key}
                  onClick={() => toggleSelect(key)}
                  className={`bg-[#0B100E] border-2 rounded-xl overflow-hidden flex flex-col cursor-pointer transition-colors ${
                    isSelected ? "border-[#17C37B]" : "border-[#26312D]"
                  }`}
                >
                  <div className="relative h-44 bg-black">
                    <img
                      src={thumbUrl}
                      alt={item.title}
                      className="w-full h-full object-cover opacity-85"
                      onError={(e: React.SyntheticEvent<HTMLImageElement>) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e: React.MouseEvent) => {
                          e.stopPropagation();
                          navigate(
                            `/app/studio?job=${encodeURIComponent(item.jobId)}`,
                          );
                        }}
                        className="px-2.5 py-1 bg-[#121916]/90 border border-[#17C37B] rounded-md text-[#17C37B] text-xs font-medium hover:bg-[#17C37B] hover:text-[#07110C] transition-colors"
                      >
                        Edit
                      </button>
                      {downloadUrl && (
                        <a
                          href={downloadUrl}
                          download
                          onClick={(e) => e.stopPropagation()}
                          title="Download"
                          aria-label={`Download ${item.title || "clip"}`}
                          className="px-2.5 py-1 bg-[#121916]/90 border border-[#657770] rounded-md text-[#EAF0ED] text-xs font-medium hover:border-[#17C37B] transition-colors"
                        >
                          ↓
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleShare(e, item)}
                        title="Share"
                        aria-label={`Share ${item.title || "clip"}`}
                        className="px-2.5 py-1 bg-[#121916]/90 border border-[#657770] rounded-md text-[#EAF0ED] text-xs font-medium hover:border-[#17C37B] transition-colors"
                      >
                        →
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex flex-col flex-1 justify-between">
                    <div>
                      <div className="flex items-center justify-between text-xs text-[#8A9A94] mb-1">
                        <span className="uppercase tracking-wider">
                          {item.creator
                            ? `Creator: ${item.creator}`
                            : "General"}
                        </span>
                        <span>
                          {formatDuration(Math.max(0, durationSec))} • Score{" "}
                          {Math.round(item.clip.score ?? item.score ?? 0)}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-[#EAF0ED] leading-snug">
                        {item.title}
                      </h3>
                    </div>

                    <div
                      className="flex gap-2 mt-4"
                      onClick={(e: React.MouseEvent) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={actionLoading === `${key}-reject`}
                        onClick={() =>
                          void handleAction(item.jobId, item.start, "reject")
                        }
                        className="flex-1 py-2 px-3 bg-transparent border border-[#26312D] rounded-md text-[#B7C4BE] hover:border-[#F2555A] hover:text-[#F2555A] text-xs font-medium disabled:opacity-50 transition-colors"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading === `${key}-post`}
                        onClick={() =>
                          void handleAction(item.jobId, item.start, "post")
                        }
                        className="flex-1 py-2 px-3 bg-[#17C37B] border-none rounded-md text-[#07110C] hover:bg-[#2FD38C] text-xs font-semibold disabled:opacity-50 transition-colors"
                      >
                        Post / Schedule
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {selectedIds.length > 0 && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-[#121916] border border-[#26312D] text-[#EAF0ED] px-6 py-3 rounded-full flex items-center gap-6 shadow-xl z-50">
            <span className="text-sm font-medium">
              {selectedIds.length} clip{selectedIds.length > 1 ? "s" : ""}{" "}
              selected
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={actionLoading === "bulk-reject"}
                onClick={() => void handleBulkAction("reject")}
                className="bg-[#2A1315] border border-[#4A2024] text-[#F2555A] px-3.5 py-1.5 rounded-full text-xs font-medium hover:bg-[#3A181B] disabled:opacity-50"
              >
                Reject Selected
              </button>
              <button
                type="button"
                disabled={actionLoading === "bulk-post"}
                onClick={() => void handleBulkAction("post")}
                className="bg-[#17C37B] text-[#07110C] px-3.5 py-1.5 rounded-full text-xs font-semibold hover:bg-[#2FD38C] disabled:opacity-50"
              >
                Post / Schedule Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs text-[#8A9A94] hover:text-[#EAF0ED]"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
