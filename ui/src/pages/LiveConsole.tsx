import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "../lib/api";
import { PageHeader } from "../components/ui";

interface VerdictEntry {
  t: number;
  result: string;
  score?: number;
  reason?: string;
  clip_id?: string;
}

interface LiveStatus {
  elapsed: number;
  buffer_sec: number;
  level: number[];
  chat: number[];
  spikes?: number[];
  checks: number;
  skipped: number;
  tokens: number;
  words: number;
  verdicts: VerdictEntry[];
  every_min: number;
  pending_clips: number;
  is_recording?: boolean;
}

interface FallbackJob {
  id: string;
  status?: string;
  duration?: number;
  level?: number[];
  chat?: number[];
  spikes?: number[];
  checks?: number;
  skipped?: number;
  tokens?: number;
  words?: number;
  verdicts?: VerdictEntry[];
  every_min?: number;
  pending_clips?: number;
  is_recording?: boolean;
}

const INITIAL_STATUS: LiveStatus = {
  elapsed: 0,
  buffer_sec: 0,
  level: [],
  chat: [],
  spikes: [],
  checks: 0,
  skipped: 0,
  tokens: 0,
  words: 0,
  verdicts: [],
  every_min: 3,
  pending_clips: 0,
  is_recording: false,
};

const StatTile = ({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) => (
  <div className="card p-4 flex-1">
    <p className="muted tiny uppercase mb-1">{label}</p>
    <p className="text-xl font-bold">{value}</p>
  </div>
);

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

interface LiveConsoleProps {
  jid?: string;
}

export default function LiveConsole({
  jid: initialJid,
}: LiveConsoleProps = {}) {
  const [searchParams] = useSearchParams();
  const activeJid = initialJid || searchParams.get("job") || "";

  const liveStatus = useLiveStatus(activeJid);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [aiEvery, setAiEvery] = useState<number>(liveStatus.every_min);
  const [customClipSec] = useState<number>(30);
  const [clippingSec, setClippingSec] = useState<number | null>(null);
  const [actionMsg, setActionMsg] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    setAiEvery(liveStatus.every_min);
    setIsRecording(liveStatus.is_recording ?? false);
  }, [liveStatus.every_min, liveStatus.is_recording]);

  const handleClipLast = useCallback(
    async (seconds: number) => {
      if (!activeJid || liveStatus.elapsed < seconds || !isRecording) return;
      setClippingSec(seconds);
      setActionMsg("");
      setErrorMsg("");
      try {
        await apiFetch(`/api/live/${encodeURIComponent(activeJid)}/clip`, {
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
    [activeJid, liveStatus.elapsed, isRecording],
  );

  useEffect(() => {
    const handleHotkey = (event: KeyboardEvent) => {
      if (
        (event.key === "c" || event.key === "C") &&
        event.target === document.body
      ) {
        const seconds = Number(customClipSec);
        if (!Number.isNaN(seconds) && seconds > 0) {
          void handleClipLast(seconds);
        }
      }
    };
    window.addEventListener("keydown", handleHotkey);
    return () => window.removeEventListener("keydown", handleHotkey);
  }, [customClipSec, handleClipLast]);

  const canClip = isRecording && !!activeJid && clippingSec === null;
  const canClip30 = canClip && liveStatus.elapsed >= 30;
  const canClip60 = canClip && liveStatus.elapsed >= 60;

  return (
    <div className="page">
      <PageHeader
        title="Live Console"
        subtitle={
          liveStatus.elapsed > 0
            ? `Recording: ${Math.round(liveStatus.elapsed)}s elapsed`
            : "No active recording"
        }
      />

      {errorMsg && (
        <div className="notice error max-w-2xl" role="alert">
          {errorMsg}
        </div>
      )}

      {actionMsg && !errorMsg && (
        <div className="notice ok max-w-2xl" role="status">
          {actionMsg}
        </div>
      )}

      <section className="card max-w-2xl stack">
        <div className="row between">
          <div>
            <p className="muted small">Elapsed</p>
            <p className="text-3xl font-bold text-primary-400">
              {liveStatus.elapsed > 0 ? Math.round(liveStatus.elapsed) : "0"}s
            </p>
          </div>
          <div>
            <p className="muted small">Buffer</p>
            <p className="text-3xl font-bold text-lime">
              {liveStatus.buffer_sec > 0 ? `${liveStatus.buffer_sec}s` : "0s"}
            </p>
          </div>
        </div>

        <div>
          <p className="muted tiny mb-2">Loudness</p>
          <div className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-surface-2 p-1">
            {liveStatus.level.map((level: number, i: number) => {
              const pct = Math.max(8, Math.min(100, level + 50));
              const isSpike = liveStatus.spikes?.includes(i);
              return (
                <div
                  key={i}
                  className={`flex-1 rounded-xs opacity-75 ${isSpike ? "bg-red-500" : "bg-primary-400"}`}
                  style={{ height: `${pct}%` }}
                />
              );
            })}
          </div>
        </div>

        <div>
          <p className="muted tiny mb-2">Chat activity</p>
          <div className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-surface-2 p-1">
            {liveStatus.chat.map((count: number, i: number) => {
              const px = Math.max(2, Math.min(24, count));
              const isSpike = liveStatus.spikes?.includes(i);
              return (
                <div
                  key={i}
                  className={`flex-1 rounded-xs opacity-75 ${isSpike ? "bg-red-500" : "bg-primary-400"}`}
                  style={{ height: `${px}px` }}
                />
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="ai-frequency"
            className="block text-sm text-fg-secondary mb-2"
          >
            AI check frequency
          </label>
          <select
            id="ai-frequency"
            value={aiEvery}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
              setAiEvery(Number(e.target.value));
            }}
            className="input"
            style={{ maxWidth: "220px" }}
          >
            <option value={30}>Every 30s</option>
            <option value={60}>Every 60s</option>
            <option value={90}>Every 90s</option>
            <option value={120}>Every 2min</option>
            <option value={180}>Every 3min</option>
            <option value={300}>Every 5min</option>
          </select>
        </div>

        <div className="row-between">
          <button
            type="button"
            disabled={!canClip30}
            onClick={() => void handleClipLast(30)}
            className="btn-primary flex-1"
          >
            {clippingSec === 30 ? "Clipping 30s…" : "Clip last 30s"}
          </button>
          <button
            type="button"
            disabled={!canClip60}
            onClick={() => void handleClipLast(60)}
            className="btn-primary flex-1"
          >
            {clippingSec === 60 ? "Clipping 60s…" : "Clip last 60s"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <StatTile label="Checks" value={liveStatus.checks} />
          <StatTile label="Skipped" value={liveStatus.skipped} />
          <StatTile label="Tokens" value={liveStatus.tokens} />
          <StatTile label="Pending Clips" value={liveStatus.pending_clips} />
        </div>
      </section>

      <section className="max-w-2xl stack tight">
        <h2 className="card-title" style={{ fontSize: "var(--text-md)" }}>
          Recent verdicts
        </h2>
        {liveStatus.verdicts.length === 0 ? (
          <p className="muted tiny">No verdicts recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-auto w-full text-left text-sm">
              <thead>
                <tr className="text-fg-muted border-b border-line">
                  <th className="py-2 pr-2 font-medium">Time</th>
                  <th className="py-2 px-2 font-medium">Score</th>
                  <th className="py-2 px-2 font-medium">Reason</th>
                  <th className="py-2 pl-2 font-medium">Clip</th>
                </tr>
              </thead>
              <tbody>
                {liveStatus.verdicts.slice(0, 5).map((v: VerdictEntry) => {
                  const clipped = v.result.toLowerCase().includes("clipped");
                  const scoreMatch = v.result.match(/score: (\d+)/i);
                  const score =
                    v.score ?? (scoreMatch ? parseInt(scoreMatch[1]) : "N/A");
                  const reason =
                    v.reason ?? v.result.replace(/\(score: \d+\)/i, "").trim();
                  return (
                    <tr
                      key={v.t}
                      className="border-b border-line-soft last:border-b-0"
                    >
                      <td className="py-2 pr-2">
                        {new Date(v.t * 1000).toLocaleTimeString()}
                      </td>
                      <td
                        className={`py-2 px-2 font-medium ${clipped ? "text-lime" : "text-red"}`}
                      >
                        {score}
                      </td>
                      <td className="py-2 px-2">{reason}</td>
                      <td className="py-2 pl-2">
                        {v.clip_id ? (
                          <a
                            href={`/app/studio?job=${encodeURIComponent(activeJid)}`}
                            className="text-primary-500 hover:underline"
                          >
                            View Clip
                          </a>
                        ) : (
                          "N/A"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
