import React, { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Video } from "lucide-react";
import { apiFetch } from "../lib/api";
import {
  type ClipItem,
  clipKey,
  formatDuration,
  clipDownloadUrl,
} from "../lib/clips";
import { EmptyState, PageHeader } from "../components/ui";

type StatusFilter = "all" | "draft" | "ready" | "scheduled" | "published";
type SourceFilter = "all" | "youtube" | "twitch" | "kick";
type RatioFilter = "all" | "9:16" | "1:1";

interface FilterState {
  status: StatusFilter;
  source: SourceFilter;
  ratio: RatioFilter;
  tag: string;
}

const STATUS_FILTERS = new Set<StatusFilter>([
  "all",
  "draft",
  "ready",
  "scheduled",
  "published",
]);
const SOURCE_FILTERS = new Set<SourceFilter>([
  "all",
  "youtube",
  "twitch",
  "kick",
]);
const RATIO_FILTERS = new Set<RatioFilter>(["all", "9:16", "1:1"]);
const TAG_FILTERS = new Set([
  "all",
  "viral",
  "energy",
  "funny",
  "tutorial",
  "highlight",
]);

function parseFilter<T extends string>(
  value: string | null,
  allowed: Set<T>,
  fallback: T,
): T {
  return value && allowed.has(value as T) ? (value as T) : fallback;
}

interface RawClip {
  id: string;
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
  const [loadError, setLoadError] = useState("");
  const [unaddressableCount, setUnaddressableCount] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters: FilterState = {
    status: parseFilter(searchParams.get("status"), STATUS_FILTERS, "all"),
    source: parseFilter(searchParams.get("source"), SOURCE_FILTERS, "all"),
    ratio: parseFilter(searchParams.get("ratio"), RATIO_FILTERS, "all"),
    tag: parseFilter(searchParams.get("tag"), TAG_FILTERS, "all"),
  };
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    try {
      const jobs = await apiFetch<RawJob[]>("/api/jobs");
      const allClips: LibraryClip[] = [];
      let missingIdentity = 0;
      for (const job of Array.isArray(jobs) ? jobs : []) {
        for (const clip of job.clips ?? []) {
          if (!clip.id) {
            missingIdentity += 1;
            continue;
          }
          allClips.push({
            jobId: job.id,
            clipId: clip.id,
            clip: {
              id: clip.id,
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
      setUnaddressableCount(missingIdentity);
      setLoadError("");
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : "Could not load library clips.",
      );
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

  const updateFilter = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const resetFilters = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const key of ["status", "source", "ratio", "tag"])
          next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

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
    clipId: string,
    action: "reject" | "post",
  ) => {
    const key = clipKey(jobId, clipId);
    setActionLoading(`${key}-${action}`);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await apiFetch(
        `/api/jobs/${encodeURIComponent(jobId)}/clips/${encodeURIComponent(clipId)}/${action}`,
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
        selectedIds.includes(clipKey(c.jobId, c.clipId)),
      );
      for (const item of targets) {
        await apiFetch(
          `/api/jobs/${encodeURIComponent(item.jobId)}/clips/${encodeURIComponent(item.clipId)}/${action}`,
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
    const shareUrl = `${window.location.origin}/app/studio?job=${encodeURIComponent(item.jobId)}&clip=${encodeURIComponent(item.clipId)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: item.title || "Clip",
          text: "Check out this clip from ClipGrid",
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

  if (loading) {
    return (
      <div className="page muted small" role="status">
        Loading library…
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="Library"
        subtitle="Browse, filter, and publish generated clips."
        actions={
          <button
            type="button"
            onClick={resetFilters}
            className="btn-secondary"
          >
            Reset Filters
          </button>
        }
      />

      <section className="card">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label
              htmlFor="library-filter-status"
              className="small muted mb-1 block"
            >
              Status
            </label>
            <select
              id="library-filter-status"
              value={filters.status}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                updateFilter("status", e.target.value as StatusFilter)
              }
              className="input"
            >
              <option value="all">All</option>
              <option value="draft">Draft</option>
              <option value="ready">Ready</option>
              <option value="scheduled">Scheduled</option>
              <option value="published">Published</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="library-filter-source"
              className="small muted mb-1 block"
            >
              Source
            </label>
            <select
              id="library-filter-source"
              value={filters.source}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                updateFilter("source", e.target.value as SourceFilter)
              }
              className="input"
            >
              <option value="all">All</option>
              <option value="youtube">YouTube</option>
              <option value="twitch">Twitch</option>
              <option value="kick">Kick</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="library-filter-ratio"
              className="small muted mb-1 block"
            >
              Ratio
            </label>
            <select
              id="library-filter-ratio"
              value={filters.ratio}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                updateFilter("ratio", e.target.value as RatioFilter)
              }
              className="input"
            >
              <option value="all">All</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="library-filter-tag"
              className="small muted mb-1 block"
            >
              Tags
            </label>
            <select
              id="library-filter-tag"
              value={filters.tag}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                updateFilter("tag", e.target.value)
              }
              className="input"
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
      </section>

      {unaddressableCount > 0 && (
        <div className="notice error" role="status">
          {unaddressableCount} clip
          {unaddressableCount === 1 ? " was" : "s were"} omitted because a
          stable clip ID is missing.
        </div>
      )}
      {loadError && (
        <div className="notice error" role="alert" style={{ maxWidth: "none" }}>
          <p>
            {clips.length
              ? `Could not refresh the library: ${loadError}`
              : `Could not load library: ${loadError}`}
          </p>
          <button
            type="button"
            className="btn-secondary mt-2"
            onClick={() => {
              setLoading(true);
              void loadData();
            }}
          >
            Retry library
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="notice error" role="alert" style={{ maxWidth: "none" }}>
          {errorMsg}
        </div>
      )}

      {statusMsg && !errorMsg && (
        <div className="notice ok" role="status" style={{ maxWidth: "none" }}>
          {statusMsg}
        </div>
      )}

      <section className="card" style={{ padding: 0, overflow: "hidden" }}>
        {visibleClips.length === 0 && loadError ? null : visibleClips.length ===
          0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Video size={20} />}
              title={
                clips.length === 0
                  ? "No clips yet"
                  : "No clips match these filters"
              }
              action={
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn-secondary"
                >
                  Reset Filters
                </button>
              }
            >
              {clips.length === 0
                ? "Generated clips will appear here."
                : "Try changing or resetting the filters above."}
            </EmptyState>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 p-5 pb-24">
            {visibleClips.map((item) => {
              const key = clipKey(item.jobId, item.clipId);
              const isSelected = selectedIds.includes(key);
              const durationSec = Math.round(
                item.duration || item.end - item.start,
              );
              const thumbUrl =
                item.clip.thumb ||
                `/media/${encodeURIComponent(item.jobId)}/thumb.jpg`;
              const downloadUrl = clipDownloadUrl(item);

              return (
                <article
                  key={key}
                  aria-label={item.title || "Clip"}
                  className={`bg-bg border-2 rounded-xl overflow-hidden flex flex-col transition-colors ${
                    isSelected ? "border-primary-500" : "border-line"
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
                            `/app/studio?job=${encodeURIComponent(item.jobId)}&clip=${encodeURIComponent(item.clipId)}`,
                          );
                        }}
                        className="px-2.5 py-1 bg-surface-1/90 border border-line rounded-md text-primary-400 text-xs font-medium hover:bg-primary-500 hover:text-ink transition-colors"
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
                          className="px-2.5 py-1 bg-surface-1/90 border border-line rounded-md text-fg text-xs font-medium hover:border-line-input transition-colors"
                        >
                          ↓
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleShare(e, item)}
                        title="Share"
                        aria-label={`Share ${item.title || "clip"}`}
                        className="px-2.5 py-1 bg-surface-1/90 border border-line rounded-md text-fg text-xs font-medium hover:border-line-input transition-colors"
                      >
                        →
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex flex-col flex-1 justify-between">
                    <div>
                      <label className="mb-2 inline-flex items-center gap-2 text-xs text-fg-secondary">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.title || "clip"}`}
                          checked={isSelected}
                          onChange={() => toggleSelect(key)}
                        />
                        Select clip
                      </label>
                      <div className="flex items-center justify-between text-xs text-fg-muted mb-1">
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
                      <h3 className="text-base font-semibold text-fg leading-snug">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex gap-2 mt-4">
                      <button
                        type="button"
                        disabled={actionLoading === `${key}-reject`}
                        onClick={() =>
                          void handleAction(item.jobId, item.clipId, "reject")
                        }
                        className="btn-secondary flex-1"
                        style={{
                          padding: "var(--s2) var(--s3)",
                          fontSize: "var(--text-xs)",
                        }}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading === `${key}-post`}
                        onClick={() =>
                          void handleAction(item.jobId, item.clipId, "post")
                        }
                        className="btn-primary flex-1"
                        style={{
                          padding: "var(--s2) var(--s3)",
                          fontSize: "var(--text-xs)",
                        }}
                      >
                        Post / Schedule
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {selectedIds.length > 0 && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 bg-surface-1 border border-line text-fg px-6 py-3 rounded-full flex items-center gap-6 z-50">
            <span className="text-sm font-medium">
              {selectedIds.length} clip{selectedIds.length > 1 ? "s" : ""}{" "}
              selected
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={actionLoading === "bulk-reject"}
                onClick={() => void handleBulkAction("reject")}
                className="btn-danger"
                style={{
                  padding: "var(--s1) var(--s3)",
                  fontSize: "var(--text-xs)",
                  borderRadius: "var(--r-pill)",
                }}
              >
                Reject Selected
              </button>
              <button
                type="button"
                disabled={actionLoading === "bulk-post"}
                onClick={() => void handleBulkAction("post")}
                className="btn-primary"
                style={{
                  padding: "var(--s1) var(--s3)",
                  fontSize: "var(--text-xs)",
                  borderRadius: "var(--r-pill)",
                }}
              >
                Post / Schedule Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs text-fg-muted hover:text-fg"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
