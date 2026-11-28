import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch } from "../lib/api";
import {
  type ClipItem,
  clipKey,
  formatDuration,
  clipThumbUrl,
  clipDownloadUrl,
} from "../lib/clips";

interface InboxResponse {
  clips?: ClipItem[];
}

export function InboxPage() {
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    try {
      const inboxData = await apiFetch<InboxResponse>("/api/inbox");
      setClips(Array.isArray(inboxData.clips) ? inboxData.clips : []);
    } catch (err: unknown) {
      console.error("Failed to load inbox/jobs", err);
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

  const toggleSelect = (key: string) => {
    setSelectedIds((prev) =>
      prev.includes(key)
        ? prev.filter((itemKey) => itemKey !== key)
        : [...prev, key],
    );
  };

  const selectAll = () => {
    if (selectedIds.length === clips.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(clips.map((c) => clipKey(c.jobId, c.start)));
    }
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

  const handleShare = async (e: React.MouseEvent, item: ClipItem) => {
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
        // User cancelled or share unavailable; fall back to clipboard.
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
    return <div className="p-10 text-sm text-[#8A9A94]">Loading inbox...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-6 text-left w-full box-border space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
            Inbox
          </h1>
          <p className="text-sm text-[#8A9A94] mt-1">
            Review ready clips generated from your source videos.
          </p>
        </div>
        {clips.length > 0 && (
          <button
            type="button"
            onClick={selectAll}
            className="px-3 py-1.5 bg-transparent border border-[#26312D] rounded-md text-[#B7C4BE] hover:border-[#17C37B] text-sm transition-colors"
          >
            {selectedIds.length === clips.length
              ? "Deselect All"
              : "Select All"}
          </button>
        )}
      </header>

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

      {clips.length === 0 ? (
        <div className="p-16 text-center bg-[#121916] rounded-xl border border-dashed border-[#26312D] mt-6">
          <h2 className="text-lg font-semibold text-[#EAF0ED] mb-2">
            Inbox is empty
          </h2>
          <p className="text-[#8A9A94] text-sm max-w-md mx-auto">
            No clips waiting for review. Add a video link or process jobs to
            generate clips.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pb-24">
          {clips.map((item) => {
            const key = clipKey(item.jobId, item.start);
            const isSelected = selectedIds.includes(key);
            const durationSec = Math.round(
              item.duration || (item.end ?? item.start) - item.start,
            );
            const thumbUrl = clipThumbUrl(item);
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
                  {thumbUrl && (
                    <img
                      src={thumbUrl}
                      alt={item.title || "Clip thumbnail"}
                      className="w-full h-full object-cover opacity-85"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  )}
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
                        {item.creator ? `Creator: ${item.creator}` : "General"}
                      </span>
                      <span>
                        {formatDuration(Math.max(0, durationSec))} • Score{" "}
                        {Math.round(item.clip?.score || 0)}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#EAF0ED] leading-snug">
                      {item.title || "Untitled Clip"}
                    </h3>
                  </div>

                  <div
                    className="flex gap-2 mt-4"
                    onClick={(e) => e.stopPropagation()}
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
  );
}

export default InboxPage;
