import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch, usePoll } from "../lib/api";
import {
  fetchLiveStatus,
  requestLiveClip,
  updateLiveSettings,
} from "../lib/live";
import { PageHeader } from "../components/ui";

interface LiveConsoleProps {
  jid?: string;
}

interface LiveJobOption {
  id: string;
  title?: string;
  status?: string;
}

function requestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function StatTile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card p-4">
      <p className="muted tiny uppercase mb-1">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}

export default function LiveConsole({
  jid: initialJid,
}: LiveConsoleProps = {}) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const jobId = initialJid || searchParams.get("job") || "";
  const listJobs = useCallback(
    (signal: AbortSignal) => apiFetch<LiveJobOption[]>("/api/jobs", { signal }),
    [],
  );
  const jobPoll = usePoll(listJobs, 10_000, !jobId);
  const activeJobs = (jobPoll.data ?? []).filter(
    (job) => job.status === "live",
  );
  const poll = useCallback(
    (signal: AbortSignal) => fetchLiveStatus(jobId, signal),
    [jobId],
  );
  const {
    data: liveStatus,
    loading,
    error,
    reload,
  } = usePoll(poll, 3000, Boolean(jobId));
  const [clippingSeconds, setClippingSeconds] = useState<number | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState("");
  const [pendingRequestSeconds, setPendingRequestSeconds] = useState<
    number | null
  >(null);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const isStale = Boolean(
    liveStatus &&
    clock !== null &&
    clock - new Date(liveStatus.observedAt).getTime() > 10_000,
  );

  const handleClipLast = useCallback(
    async (seconds: number) => {
      if (!jobId || !liveStatus?.isRecording) return;
      setClippingSeconds(seconds);
      setActionMessage("");
      setActionError("");
      const currentRequestId =
        pendingRequestSeconds === seconds && pendingRequestId
          ? pendingRequestId
          : requestId();
      setPendingRequestId(currentRequestId);
      setPendingRequestSeconds(seconds);
      try {
        const result = await requestLiveClip(jobId, seconds, currentRequestId);
        setPendingRequestId("");
        setPendingRequestSeconds(null);
        setActionMessage(
          result.replayed
            ? "This clip request was already received."
            : `Clip request ${result.state}.`,
        );
        reload();
      } catch (reason: unknown) {
        setActionError(
          reason instanceof Error
            ? reason.message
            : "Could not request a clip.",
        );
      } finally {
        setClippingSeconds(null);
      }
    },
    [
      jobId,
      liveStatus?.isRecording,
      pendingRequestId,
      pendingRequestSeconds,
      reload,
    ],
  );

  const handleFrequencyChange = async (value: number) => {
    if (!jobId || !liveStatus?.isRecording) return;
    setSettingsSaving(true);
    setActionError("");
    setActionMessage("");
    try {
      await updateLiveSettings(jobId, value);
      setActionMessage("AI check frequency updated.");
      reload();
    } catch (reason: unknown) {
      setActionError(
        reason instanceof Error
          ? reason.message
          : "Could not update the frequency.",
      );
    } finally {
      setSettingsSaving(false);
    }
  };

  useEffect(() => {
    const handleHotkey = (event: KeyboardEvent) => {
      const target = event.target;
      const editing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (!editing && (event.key === "c" || event.key === "C")) {
        event.preventDefault();
        void handleClipLast(30);
      }
    };
    window.addEventListener("keydown", handleHotkey);
    return () => window.removeEventListener("keydown", handleHotkey);
  }, [handleClipLast]);

  if (!jobId) {
    return (
      <div className="page">
        <PageHeader
          title="Live Console"
          subtitle="Monitor an active recording and request clips."
        />
        <section className="card stack max-w-2xl">
          <h2 className="card-title">Choose a recording</h2>
          {jobPoll.error && (
            <p className="text-danger" role="alert">
              Could not load active recordings: {jobPoll.error}
            </p>
          )}
          {jobPoll.loading ? (
            <p className="muted" role="status">
              Finding active recordings…
            </p>
          ) : activeJobs.length ? (
            <ul className="stack tight">
              {activeJobs.map((job) => (
                <li
                  key={job.id}
                  className="row-between gap-3 border-b border-line-soft py-2"
                >
                  <span>{job.title || "Live recording"}</span>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() =>
                      navigate(`/app/live?job=${encodeURIComponent(job.id)}`)
                    }
                  >
                    Open console
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              No active recordings are available. Start one from the existing
              recording workflow.
            </p>
          )}
          <Link className="btn-secondary w-fit" to="/app/discover">
            Browse Live now
          </Link>
        </section>
      </div>
    );
  }

  if (loading && !liveStatus) {
    return (
      <div className="page">
        <PageHeader
          title="Live Console"
          subtitle="Connecting to the recording…"
        />
        <section className="card max-w-2xl" role="status">
          Loading recording status…
        </section>
      </div>
    );
  }

  if (!liveStatus && error) {
    return (
      <div className="page">
        <PageHeader
          title="Live Console"
          subtitle="Recording status is unavailable."
        />
        <div className="notice error max-w-2xl" role="alert">
          <p>{error}</p>
          <button type="button" className="btn-secondary mt-2" onClick={reload}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!liveStatus) return null;

  const canClip =
    liveStatus.isRecording &&
    clippingSeconds === null &&
    liveStatus.bufferSeconds > 0;
  const lastUpdated = new Date(liveStatus.observedAt).toLocaleTimeString();

  return (
    <div className="page">
      <PageHeader
        title="Live Console"
        subtitle={
          liveStatus.isRecording
            ? `Recording · ${Math.round(liveStatus.elapsedSeconds)}s elapsed`
            : `Recording ${liveStatus.state}`
        }
      />

      {(error || isStale) && (
        <div className="notice error max-w-2xl" role="status">
          {error
            ? `Status refresh failed: ${error}`
            : `Last update was ${lastUpdated}.`}
          <button type="button" className="btn-secondary ml-2" onClick={reload}>
            Retry
          </button>
        </div>
      )}
      {actionError && (
        <div className="notice error max-w-2xl" role="alert">
          {actionError}
        </div>
      )}
      {actionMessage && !actionError && (
        <div className="notice ok max-w-2xl" role="status">
          {actionMessage}
        </div>
      )}

      <section className="card max-w-2xl stack">
        <div className="row between">
          <div>
            <p className="muted small">Elapsed</p>
            <p className="text-3xl font-bold text-primary-400">
              {Math.round(liveStatus.elapsedSeconds)}s
            </p>
          </div>
          <div>
            <p className="muted small">Available buffer</p>
            <p className="text-3xl font-bold text-lime">
              {liveStatus.bufferSeconds}s
            </p>
          </div>
        </div>

        <div>
          <p className="muted tiny mb-2">Loudness</p>
          <div
            className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-surface-2 p-1"
            aria-label="Recent loudness"
          >
            {liveStatus.level.map((value, index) => (
              <div
                key={`${index}:${value}`}
                className="flex-1 rounded-xs opacity-75 bg-primary-400"
                style={{ height: `${Math.max(8, Math.min(100, value + 50))}%` }}
              />
            ))}
          </div>
        </div>

        <div>
          <p className="muted tiny mb-2">Chat activity</p>
          <div
            className="flex items-end h-8 w-full gap-px rounded overflow-hidden bg-surface-2 p-1"
            aria-label="Recent chat activity"
          >
            {liveStatus.chat.map((value, index) => (
              <div
                key={`${index}:${value}`}
                className="flex-1 rounded-xs opacity-75 bg-primary-400"
                style={{ height: `${Math.max(2, Math.min(24, value))}px` }}
              />
            ))}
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
            value={liveStatus.analysisEveryMin}
            onChange={(event) =>
              void handleFrequencyChange(Number(event.target.value))
            }
            className="input"
            style={{ maxWidth: "220px" }}
            disabled={!liveStatus.isRecording || settingsSaving}
          >
            {liveStatus.limits.analysisEveryMinOptions.map((minutes) => (
              <option key={minutes} value={minutes}>
                Every {minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`}
              </option>
            ))}
          </select>
        </div>

        <div className="row-between">
          {[30, 60].map((seconds) => (
            <button
              key={seconds}
              type="button"
              disabled={
                !canClip ||
                seconds > liveStatus.limits.maxClipSeconds ||
                seconds > liveStatus.bufferSeconds
              }
              onClick={() => void handleClipLast(seconds)}
              className="btn-primary flex-1"
            >
              {clippingSeconds === seconds
                ? `Requesting ${seconds}s…`
                : `Clip last ${seconds}s`}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <StatTile label="Checks" value={liveStatus.checks} />
          <StatTile label="Skipped" value={liveStatus.skipped} />
          <StatTile label="Tokens" value={liveStatus.tokens} />
          <StatTile label="Pending clips" value={liveStatus.pendingClips} />
        </div>
      </section>

      <section className="max-w-2xl stack tight">
        <h2 className="card-title" style={{ fontSize: "var(--text-md)" }}>
          Manual clip requests
        </h2>
        {liveStatus.manualRequests.length === 0 ? (
          <p className="muted tiny">No manual clip requests yet.</p>
        ) : (
          <ul className="stack tight">
            {liveStatus.manualRequests.map((request) => (
              <li
                key={request.requestId}
                className="row-between border-b border-line-soft py-2"
              >
                <span>
                  Last {request.seconds}s · {request.state}
                </span>
                {request.clipId && (
                  <Link
                    className="text-primary-500 hover:underline"
                    to={`/app/studio?job=${encodeURIComponent(jobId)}&clip=${encodeURIComponent(request.clipId)}`}
                  >
                    Edit clip
                  </Link>
                )}
                {request.state === "failed" && request.error && (
                  <span className="small text-danger">{request.error}</span>
                )}
              </li>
            ))}
          </ul>
        )}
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
                {liveStatus.verdicts.slice(0, 5).map((verdict) => {
                  const clipped = verdict.result
                    .toLowerCase()
                    .includes("clipped");
                  const scoreMatch = verdict.result.match(/score: (\d+)/i);
                  const score =
                    verdict.score ??
                    (scoreMatch ? Number(scoreMatch[1]) : "N/A");
                  const reason =
                    verdict.reason ??
                    verdict.result.replace(/\(score: \d+\)/i, "").trim();
                  return (
                    <tr
                      key={verdict.t}
                      className="border-b border-line-soft last:border-b-0"
                    >
                      <td className="py-2 pr-2">
                        {new Date(verdict.t * 1000).toLocaleTimeString()}
                      </td>
                      <td
                        className={`py-2 px-2 font-medium ${clipped ? "text-lime" : "text-red"}`}
                      >
                        {score}
                      </td>
                      <td className="py-2 px-2">{reason}</td>
                      <td className="py-2 pl-2">
                        {verdict.clip_id ? (
                          <Link
                            to={`/app/studio?job=${encodeURIComponent(jobId)}&clip=${encodeURIComponent(verdict.clip_id)}`}
                            className="text-primary-500 hover:underline"
                          >
                            Edit clip
                          </Link>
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
