export const SOURCE_LABEL: Record<SourceKind, string> = {
  youtube: "YouTube",
  twitch: "Twitch",
  kick: "Kick",
  direct: "Video file link",
  other: "Link",
};

export type SourceKind = "youtube" | "twitch" | "kick" | "direct" | "other";

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".mkv", ".webm", ".m4v", ".ts", ".flv"];

const hostIs = (host: string, domain: string) =>
  host === domain || host.endsWith(`.${domain}`);

/**
 * Validates and classifies what the user pasted. Unknown hosts are still
 * accepted ("other"), because the backend may support more sites than we list.
 */
export function parseSource(raw: string): { kind: SourceKind; url: string } | null {
  const text = raw.trim();
  if (!text) return null;
  const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".")) return null;

  let kind: SourceKind = "other";
  if (hostIs(host, "youtube.com") || host === "youtu.be") kind = "youtube";
  else if (hostIs(host, "twitch.tv")) kind = "twitch";
  else if (hostIs(host, "kick.com")) kind = "kick";
  else if (VIDEO_EXTENSIONS.some((ext) => parsed.pathname.toLowerCase().endsWith(ext)))
    kind = "direct";

  return { kind, url: parsed.toString() };
}
