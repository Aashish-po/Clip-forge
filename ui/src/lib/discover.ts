import { apiFetch } from "./api";

export interface Stream {
  key: string;
  name: string;
  platform: "twitch" | "youtube" | "kick";
  channels: Record<string, string>;
  viewers: number;
  title: string;
  game: string;
  lang: string;
  thumb: string;
  pic: string;
  followers: number;
  gated: boolean;
}

export interface FamousStreamer {
  key: string;
  name: string;
  channels: Record<string, string>;
  cover: string;
  pic: string;
  live: { platform: string; viewers: number; embed: string; thumb: string; gated: boolean } | null;
  followers: number;
  group: string;
}

export interface LiveResponse {
  streams: Stream[];
  langs: Record<string, string>;
  /** One sentence per platform that is not answering. Empty when every platform replied. */
  notes?: string[];
}

export interface FamousResponse {
  streamers: FamousStreamer[];
  groups: Record<string, string>;
  max_live: number;
}

export function getLive(lang: string, kind: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ lang, kind });
  return apiFetch<LiveResponse>(`/api/discover/live?${query}`, { signal });
}

export function getFamous(signal?: AbortSignal) {
  return apiFetch<FamousResponse>("/api/discover/famous", { signal });
}

export function searchStreams(q: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ q });
  return apiFetch<{ streams: Stream[]; q: string }>(
    `/api/discover/search?${query}`,
    { signal },
  );
}
