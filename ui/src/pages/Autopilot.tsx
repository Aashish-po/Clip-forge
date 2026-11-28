import React, { useState, useEffect, useCallback } from "react";
import { apiFetch } from "../lib/api";

type Platform = "youtube" | "twitch" | "tiktok";

interface ScheduledItem {
  id: string;
  title: string;
  platform: Platform;
  scheduledTime: string;
  status: "scheduled" | "posted" | "failed";
}

interface ScheduleMutationResponse {
  ok?: boolean;
  id?: string;
}

function toLocalDateKey(isoOrLocal: string): string {
  const dt = new Date(isoOrLocal);
  if (Number.isNaN(dt.getTime())) {
    return isoOrLocal.split("T")[0] || "unscheduled";
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function defaultDatetimeLocal(): string {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export default function AutopilotPage() {
  const [scheduledItems, setScheduledItems] = useState<ScheduledItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [newItem, setNewItem] = useState<Omit<ScheduledItem, "id" | "status">>({
    title: "",
    platform: "youtube",
    scheduledTime: defaultDatetimeLocal(),
  });
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await apiFetch<ScheduledItem[]>("/api/schedule");
      setScheduledItems(Array.isArray(res) ? res : []);
      setErrorMessage("");
    } catch (err: unknown) {
      console.error("Failed to load scheduled items", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const interval = setInterval(() => {
      void loadData();
    }, 10000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleScheduleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setActionLoading("schedule");
    setErrorMessage("");
    try {
      await apiFetch<ScheduleMutationResponse>("/api/schedule", {
        method: "POST",
        body: JSON.stringify({
          ...newItem,
          title: newItem.title.trim(),
        }),
      });
      setNewItem({
        title: "",
        platform: "youtube",
        scheduledTime: defaultDatetimeLocal(),
      });
      setShowScheduleModal(false);
      await loadData();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to schedule item",
      );
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancelSchedule = async (id: string) => {
    setActionLoading(`cancel-${id}`);
    setErrorMessage("");
    try {
      await apiFetch<ScheduleMutationResponse>(
        `/api/schedule/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );
      await loadData();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to cancel schedule",
      );
    } finally {
      setActionLoading(null);
    }
  };

  const groupedByDate = scheduledItems.reduce<Record<string, ScheduledItem[]>>(
    (acc, item) => {
      const dateKey = toLocalDateKey(item.scheduledTime);
      if (!acc[dateKey]) {
        acc[dateKey] = [];
      }
      acc[dateKey].push(item);
      return acc;
    },
    {},
  );

  const sortedDates = Object.keys(groupedByDate).sort();

  if (loading) {
    return (
      <div className="p-10 text-sm text-[#8A9A94]">Loading autopilot...</div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
            Autopilot &amp; Calendar
          </h2>
          <p className="text-sm text-[#8A9A94] mt-1">
            Automate posting across your platforms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrorMessage("");
            setShowScheduleModal(true);
          }}
          className="bg-[#17C37B] hover:bg-[#2FD38C] text-[#07110C] font-semibold px-5 py-2 rounded-md text-sm transition-colors"
        >
          + Schedule New Post
        </button>
      </div>

      {errorMessage && !showScheduleModal && (
        <div className="bg-[#2A1315] border border-[#4A2024] text-[#F2555A] rounded-lg px-4 py-3 text-sm">
          {errorMessage}
        </div>
      )}

      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6">
        <h3 className="text-xl font-bold tracking-tight text-[#EAF0ED] mb-4">
          Content Calendar
        </h3>
        {sortedDates.length === 0 ? (
          <div className="p-10 text-center bg-[#0B100E] rounded-xl border border-dashed border-[#26312D] mt-4">
            <h4 className="text-lg font-semibold text-[#EAF0ED] mb-2">
              No scheduled posts
            </h4>
            <p className="text-[#8A9A94] text-sm">
              Click &ldquo;+ Schedule New Post&rdquo; to add items to your
              calendar.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {sortedDates.map((date) => {
              const displayDate = new Date(`${date}T00:00:00`);
              return (
                <div key={date}>
                  <h4 className="text-base font-semibold text-[#B9E15B] mb-3">
                    {Number.isNaN(displayDate.getTime())
                      ? date
                      : displayDate.toLocaleDateString("en-US", {
                          weekday: "long",
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                        })}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {groupedByDate[date].map((item) => {
                      const timeObj = new Date(item.scheduledTime);
                      return (
                        <div
                          key={item.id}
                          className="bg-[#0B100E] border border-[#26312D] rounded-lg p-4 flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-center justify-between text-xs text-[#8A9A94] mb-1">
                              <span>{item.platform.toUpperCase()}</span>
                              <span className="capitalize">{item.status}</span>
                            </div>
                            <p className="text-base font-medium text-[#EAF0ED] mb-2">
                              {item.title}
                            </p>
                            <p className="text-sm text-[#657770]">
                              {Number.isNaN(timeObj.getTime())
                                ? item.scheduledTime
                                : timeObj.toLocaleTimeString("en-US", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                            </p>
                          </div>
                          <div className="mt-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleCancelSchedule(item.id)}
                              disabled={actionLoading === `cancel-${item.id}`}
                              className="text-[#F2555A] text-sm hover:text-[#FF7B7F] disabled:opacity-50"
                            >
                              {actionLoading === `cancel-${item.id}`
                                ? "Cancelling..."
                                : "Cancel"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showScheduleModal && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50">
          <div className="bg-[#121916] border border-[#26312D] rounded-lg p-8 w-full max-w-md">
            <h3 className="text-xl font-bold tracking-tight text-[#EAF0ED] mb-6">
              Schedule New Post
            </h3>
            <form onSubmit={handleScheduleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="title"
                  className="block text-sm font-medium text-[#EAF0ED] mb-1"
                >
                  Title
                </label>
                <input
                  type="text"
                  id="title"
                  value={newItem.title}
                  onChange={(e) =>
                    setNewItem({ ...newItem, title: e.target.value })
                  }
                  className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#17C37B]"
                  required
                />
              </div>
              <div>
                <label
                  htmlFor="platform"
                  className="block text-sm font-medium text-[#EAF0ED] mb-1"
                >
                  Platform
                </label>
                <select
                  id="platform"
                  value={newItem.platform}
                  onChange={(e) =>
                    setNewItem({
                      ...newItem,
                      platform: e.target.value as Platform,
                    })
                  }
                  className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#17C37B]"
                  required
                >
                  <option value="youtube">YouTube</option>
                  <option value="twitch">Twitch</option>
                  <option value="tiktok">TikTok</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="scheduledTime"
                  className="block text-sm font-medium text-[#EAF0ED] mb-1"
                >
                  Scheduled Time
                </label>
                <input
                  type="datetime-local"
                  id="scheduledTime"
                  value={newItem.scheduledTime}
                  onChange={(e) =>
                    setNewItem({ ...newItem, scheduledTime: e.target.value })
                  }
                  className="w-full bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#17C37B]"
                  required
                />
              </div>
              {errorMessage && (
                <p className="text-xs text-[#F2555A]">{errorMessage}</p>
              )}
              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="px-4 py-2 text-sm font-medium rounded-md text-[#EAF0ED] border border-[#657770] hover:bg-[#26312D]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading === "schedule"}
                  className="bg-[#17C37B] hover:bg-[#2FD38C] text-[#07110C] font-semibold px-5 py-2 rounded-md text-sm transition-colors disabled:opacity-50"
                >
                  {actionLoading === "schedule" ? "Scheduling..." : "Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
