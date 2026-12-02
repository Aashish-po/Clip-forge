export interface ClipItem {
  jobId: string;
  clipId: string;
  clip: {
    id: string;
    start: number;
    end: number;
    file?: string;
    thumb?: string;
    hook?: string;
    title?: string;
    score?: number;
    [key: string]: any;
  };
  creator: string | null;
  title: string;
  score: number;
  duration: number;
  file?: string;
  start: number;
  end: number;
}

export const clipKey = (jobId: string, clipId: string): string =>
  JSON.stringify([jobId, clipId]);

export const formatDuration = (secs: number): string => {
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
};

export const clipThumbUrl = (item: ClipItem): string =>
  item.clip.thumb || `/media/${item.jobId}/thumb.jpg`;

export const clipDownloadUrl = (item: ClipItem): string | null => {
  if (!item.clip.file) return null;
  const filename = item.clip.file.split("/").pop();
  if (!filename) return null;
  return `/media/${item.jobId}/${filename}?download=1`;
};

export const clipScore = (item: ClipItem): number =>
  Math.round(item.clip.score || 0);
