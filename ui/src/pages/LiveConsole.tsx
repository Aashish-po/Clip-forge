import React, { useState, useEffect, useCallback } from "react";
import { apiFetch } from "../lib/api";

interface VerdictEntry {
  t: number;
  result: string;
}

interface LiveStatus {
  elapsed: number;
  buffer_sec: number;
  level: number[];
  chat: number[];
  checks: number;
  skipped: number;
  tokens: number;
  words: number;
  verdicts: VerdictEntry[];
  every_min: number;
  pending_clips: number;
}

interface FallbackJob {
  id: string;
  status?: string;
  duration?: number;
  level?: number[];
  chat?: number[];
  checks?: number;
  skipped?: number;
  tokens?: number;
  words?: number;
  verdicts?: VerdictEntry[];
  every_min?: number;
  pending_clips?: number;
}

interface LiveCardProps {
  jid: string;
}

const INITIAL_STATUS: LiveStatus = {
  elapsed: 0,
  buffer_sec: 0,
  level: [],
  chat: [],
  checks: 0,
  skipped: 0,
  tokens: 0,
  words: 0,
  verdicts: [],
  every_min: 3,
  pending_clips: 0,
};

function useLiveStatus(jid: string): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>(INITIAL_STATUS);

  useEffect(() => {
    let mounted = true;
    let inFlight = false;

    async function fetchStatus() {
      if (inFlight || !jid) return;
      inFlight = true;
      try {
        try {
          const data = await apiFetch<LiveStatus>(
            `/api/live/${encodeURIComponent(jid)}/status`,
          );
          if (mounted) {
            setStatus({
              ...INITIAL_STATUS,
              ...data,
              level: Array.isArray(data.level) ? data.level : [],
              chat: Array.isArray(data.chat) ? data.chat : [],
              verdicts: Array.isArray(data.verdicts) ? data.verdicts : [],
            });
          }
          return;
        } catch {
          const jobs = await apiFetch<FallbackJob[]>("/api/jobs");
          const job = Array.isArray(jobs)
            ? jobs.find((j) => j.id === jid)
            : undefined;
          if (job && job.status === "live" && mounted) {
            setStatus({
              elapsed: job.duration ?? 0,
              buffer_sec: 0,
              level: Array.isArray(job.level) ? job.level : [],
              chat: Array.isArray(job.chat) ? job.chat : [],
              checks: job.checks ?? 0,
              skipped: job.skipped ?? 0,
              tokens: job.tokens ?? 0,
              words: job.words ?? 0,
              verdicts: Array.isArray(job.verdicts) ? job.verdicts : [],
              every_min: job.every_min ?? 3,
              pending_clips: job.pending_clips ?? 0,
            });
          }
        }
      } catch {
        // Ignore transient polling errors.
      } finally {
        inFlight = false;
      }
    }

    void fetchStatus();
    const interval = window.setInterval(() => {
      void fetchStatus();
    }, 3000);

    return () => {
      mounted = false;
      window.clearInterval(interval);
    };
  }, [jid]);

  return status;
}

export default function LiveConsole({ jid }: LiveCardProps) {
  const liveStatus = useLiveStatus(jid);
  const [aiEvery, setAiEvery] = useState<number>(liveStatus.every_min);
  const [clippingSec, setClippingSec] = useState<number | null>(null);
  const [actionMsg, setActionMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    setAiEvery(liveStatus.every_min);
  }, [liveStatus.every_min]);

  const handleClipLast = useCallback(
    async (seconds: number) => {
      if (!jid || liveStatus.elapsed < seconds) return;
      setClippingSec(seconds);
      setActionMsg("");
      setErrorMsg("");
      try {
        await apiFetch(`/api/live/${encodeURIComponent(jid)}/clip`, {
          method: "POST",
          body: JSON.stringify({ seconds }),
        });
        setActionMsg(`Triggered clip for last ${seconds}s.`);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : `Failed to clip last ${seconds}s`,
        );
      } finally {
        setClippingSec(null);
      }
    },
    [jid, liveStatus.elapsed],
  );

  const canClip30 = liveStatus.elapsed >= 30 && clippingSec === null;
  const canClip60 = liveStatus.elapsed >= 60 && clippingSec === null;

  const clip30Class = !canClip30
    ? "bg-[#1A2320] text-[#657770] cursor-not-allowed"
    : "bg-[#17C37B] text-[#07110C] hover:bg-[#2FD38C] cursor-pointer";
  const clip60Class = !canClip60
    ? "bg-[#1A2320] text-[#657770] cursor-not-allowed"
    : "bg-[#17C37B] text-[#07110C] hover:bg-[#2FD38C] cursor-pointer";

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-[#EAF0ED]">
          Live Console
        </h2>
        <p className="text-sm text-[#8A9A94]">
          {liveStatus.elapsed > 0
            ? `Recording: ${Math.round(liveStatus.elapsed)}s elapsed`
            : "No active recording"}
        </p>
      </div>

      {errorMsg && (
        <div className="max-w-2xl mx-auto bg-[#2A1315] border border-[#4A2024] text-[#F2555A] rounded-lg px-4 py-3 text-sm">
          {errorMsg}
        </div>
      )}

      {actionMsg && !errorMsg && (
        <div className="max-w-2xl mx-auto bg-[#10241B] border border-[#1E4634] text-[#17C37B] rounded-lg px-4 py-3 text-sm">
          {actionMsg}
        </div>
      )}

      <div className="bg-[#121916] border border-[#26312D] rounded-lg p-6 max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-[#8A9A94]">Elapsed</p>
            <p className="text-3xl font-bold text-[#17C37B]">
              {liveStatus.elapsed > 0 ? Math.round(liveStatus.elapsed) : "0"}s
            </p>
          </div>
          <div>
            <p className="text-sm text-[#8A9A94]">Buffer</p>
            <p className="text-3xl font-bold text-[#B9E15B]">
              {liveStatus.buffer_sec > 0 ? `${liveStatus.buffer_sec}s` : "0s"}
            </p>
          </div>
        </div>

        <div>
          <p className="text-xs text-[#8A9A94] mb-2">Loudness</p>
          <div className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-[#1A2320] p-1">
            {liveStatus.level.map((level: number, i: number) => {
              const pct = Math.max(8, Math.min(100, level + 50));
              return (
                <div
                  key={i}
                  className="flex-1 bg-[#17C37B] rounded-xs opacity-75"
                  style={{ height: `${pct}%` }}
                />
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-xs text-[#8A9A94] mb-2">Chat activity</p>
          <div className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-[#1A2320] p-1">
            {liveStatus.chat.map((count: number, i: number) => {
              const px = Math.max(2, Math.min(24, count));
              return (
                <div
                  key={i}
                  className="flex-1 bg-[#17C37B] rounded-xs opacity-75"
                  style={{ height: `${px}px` }}
                />
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="ai-frequency"
            className="block text-sm text-[#8A9A94] mb-2"
          >
            AI check frequency
          </label>
          <select
            id="ai-frequency"
            value={aiEvery}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
              setAiEvery(Number(e.target.value));
            }}
            className="bg-[#0B100E] border border-[#657770] rounded-md px-3 py-2 text-sm text-[#EAF0ED] focus:outline-none focus:border-[#17C37B]"
          >
            <option value={30}>Every 30s</option>
            <option value={60}>Every 60s</option>
            <option value={90}>Every 90s</option>
            <option value={120}>Every 2min</option>
            <option value={180}>Every 3min</option>
            <option value={300}>Every 5min</option>
          </select>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!canClip30}
            onClick={() => void handleClipLast(30)}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${clip30Class}`}
          >
            {clippingSec === 30 ? "Clipping 30s..." : "Clip last 30s"}
          </button>
          <button
            type="button"
            disabled={!canClip60}
            onClick={() => void handleClipLast(60)}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${clip60Class}`}
          >
            {clippingSec === 60 ? "Clipping 60s..." : "Clip last 60s"}
          </button>
        </div>

        <div>
          <p className="text-xs text-[#8A9A94] mb-2">AI checks</p>
          <div className="flex flex-wrap items-center gap-6">
            <span className="text-sm text-[#EAF0ED]">
              Checks: {liveStatus.checks}
            </span>
            <span className="text-sm text-[#8A9A94]">
              Skipped: {liveStatus.skipped}
            </span>
            <span className="text-sm text-[#8A9A94]">
              Tokens: {liveStatus.tokens}
            </span>
          </div>
          <p className="text-xs text-[#8A9A94] mt-2">
            Clips: {liveStatus.pending_clips} pending
          </p>
        </div>
      </div>

      <div className="max-w-2xl mx-auto">
        <p className="text-sm font-medium text-[#EAF0ED] mb-2">
          Recent verdicts
        </p>
        {liveStatus.verdicts.length === 0 ? (
          <p className="text-xs text-[#8A9A94]">No verdicts recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-40 overflow-y-auto">
            {liveStatus.verdicts.slice(0, 5).map((v: VerdictEntry) => {
              const clipped = v.result.toLowerCase().includes("clipped");
              return (
                <div
                  key={v.t}
                  className={`p-2 rounded-md text-xs ${
                    clipped
                      ? "bg-green-500/20 text-green-400"
                      : "bg-red-500/20 text-red-400"
                  }`}
                >
                  {v.result}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
