import { apiFetch } from "./api";

export type ManualRequestState = "queued" | "processing" | "completed" | "failed";

export interface LiveVerdict {
  t: number;
  result: string;
  score?: number;
  reason?: string;
  clip_id?: string;
}

export interface LiveManualRequest {
  requestId: string;
  seconds: number;
  state: ManualRequestState;
  clipId: string | null;
  error?: string | null;
}

export interface LiveStatus {
  jobId: string;
  state: "recording" | "stopped" | "ended";
  isRecording: boolean;
  observedAt: string;
  elapsedSeconds: number;
  bufferSeconds: number;
  analysisEveryMin: number;
  pendingClips: number;
  level: number[];
  chat: number[];
  verdicts: LiveVerdict[];
  manualRequests: LiveManualRequest[];
  checks: number;
  skipped: number;
  tokens: number;
  words: number;
  limits: {
    maxClipSeconds: number;
    analysisEveryMinOptions: number[];
  };
}

export function fetchLiveStatus(
  jobId: string,
  signal?: AbortSignal,
): Promise<LiveStatus> {
  return apiFetch(`/api/live/${encodeURIComponent(jobId)}/status`, { signal });
}

export function requestLiveClip(
  jobId: string,
  seconds: number,
  requestId: string,
): Promise<{
  jobId: string;
  requestId: string;
  state: ManualRequestState;
  clipId: string | null;
  replayed: boolean;
}> {
  return apiFetch(`/api/live/${encodeURIComponent(jobId)}/clip`, {
    method: "POST",
    body: JSON.stringify({ seconds, requestId }),
  });
}

export function updateLiveSettings(
  jobId: string,
  analysisEveryMin: number,
): Promise<{ jobId: string; analysisEveryMin: number }> {
  return apiFetch(`/api/live/${encodeURIComponent(jobId)}/settings`, {
    method: "PATCH",
    body: JSON.stringify({ analysisEveryMin }),
  });
}
