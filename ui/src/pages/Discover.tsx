import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { Plus, RefreshCw, Search, Users } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { apiFetch, usePoll } from "../lib/api";
import {
  getFamous,
  getLive,
  searchStreams,
  type FamousStreamer,
  type Stream,
} from "../lib/discover";
import "../styles/discover.css";

const EMPTY_STREAMS: Stream[] = [];

const PLATFORM_NAMES: Record<string, string> = {
  twitch: "Twitch",
  youtube: "YouTube",
  kick: "Kick",
};

function platformName(platform: string) {
  return PLATFORM_NAMES[platform] || platform;
}

interface PlayerSelection {
  key: string;
  name: string;
  platform: string;
  channel: string;
  embed: string;
  title: string;
  thumb: string;
  viewers: number;
  gated: boolean;
}

function playerFor(stream: Stream): PlayerSelection {
  return {
    key: stream.key,
    name: stream.name,
    platform: stream.platform,
    channel: stream.channels[stream.platform] || "",
    embed: stream.key.slice(stream.key.indexOf(":") + 1),
    title: stream.title,
    thumb: stream.thumb,
    viewers: stream.viewers,
    gated: stream.gated,
  };
}

function playerForFamous(streamer: FamousStreamer): PlayerSelection | null {
  if (!streamer.live) return null;
  const platform = streamer.live.platform.toLowerCase();
  return {
    key: `${streamer.key}:${platform}:${streamer.live.embed}`,
    name: streamer.name,
    platform,
    channel: streamer.channels[platform] || "",
    embed: streamer.live.embed,
    title: "",
    thumb: streamer.live.thumb || streamer.cover,
    viewers: streamer.live.viewers,
    gated: streamer.live.gated,
  };
}

function formatViewers(value: number) {
  return new Intl.NumberFormat(undefined, { notation: "compact" }).format(
    value || 0,
  );
}

function playerUrl(selection: PlayerSelection) {
  if (selection.platform === "twitch") {
    return `https://player.twitch.tv/?${new URLSearchParams({
      channel: selection.embed,
      parent: window.location.hostname,
      muted: "true",
      autoplay: "true",
    })}`;
  }
  if (selection.platform === "youtube") {
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(selection.embed)}?autoplay=1&mute=1&playsinline=1&controls=0&rel=0`;
  }
  if (selection.platform === "kick") {
    return `https://player.kick.com/${encodeURIComponent(selection.embed)}?muted=true&autoplay=true`;
  }
  return "";
}

function useLazyVisible(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return visible;
}

function StreamPlayer({
  selection,
  gatedStarted,
  onPlayGated,
}: {
  selection: PlayerSelection;
  gatedStarted: boolean;
  onPlayGated: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useLazyVisible(ref);
  const src = playerUrl(selection);
  const canPlay = !selection.gated || gatedStarted;

  return (
    <div className="discover-player" ref={ref}>
      {visible && canPlay && src ? (
        <iframe
          key={selection.key}
          src={src}
          title={`${selection.name} live stream`}
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <div
          className="discover-player-poster"
          style={
            selection.thumb
              ? { backgroundImage: `url("${selection.thumb}")` }
              : undefined
          }
        >
          <div className="discover-player-overlay">
            {selection.gated && !gatedStarted ? (
              <button
                type="button"
                className="btn-primary"
                onClick={onPlayGated}
              >
                Play {selection.name}
              </button>
            ) : (
              <span>
                {visible ? "Stream unavailable" : "Player loads when visible"}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Discover() {
  const [kind, setKind] = useState("gaming");
  const [lang, setLang] = useState("en");
  const [selectedKey, setSelectedKey] = useState("");
  const [gatedKey, setGatedKey] = useState("");
  const [searchText, setSearchText] = useState("");
  const [searchRows, setSearchRows] = useState<Stream[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [famousGroup, setFamousGroup] = useState("all");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState("");
  const live = usePoll((signal) => getLive(lang, kind, signal), 120_000);
  const famous = usePoll(getFamous, 120_000);

  const rows = live.data?.streams ?? EMPTY_STREAMS;
  const selected = useMemo(() => {
    const stream = [...rows, ...(searchRows ?? [])].find(
      (row) => row.key === selectedKey,
    );
    if (stream) return playerFor(stream);
    const streamers = famous.data?.streamers || [];
    const chosen = streamers.find((person) => person.key === selectedKey);
    if (chosen) return playerForFamous(chosen);
    if (rows[0]) return playerFor(rows[0]);
    const fallback = streamers.find((person) => person.live);
    return fallback ? playerForFamous(fallback) : null;
  }, [famous.data, rows, searchRows, selectedKey]);

  const selectStream = (stream: Stream) => {
    setSelectedKey(stream.key);
    setGatedKey("");
  };

  const selectFamous = (streamer: FamousStreamer) => {
    setSelectedKey(streamer.key);
    setGatedKey("");
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    const query = searchText.trim();
    if (!query) {
      setSearchRows(null);
      setSearchError("");
      return;
    }
    try {
      const result = await searchStreams(query);
      setSearchRows(result.streams);
      setSearchError("");
    } catch (error) {
      setSearchError(
        error instanceof Error
          ? error.message
          : "Search didn't work. Try again.",
      );
    }
  };

  const addCreator = async (stream: Stream) => {
    setAdding(stream.key);
    setNotice("");
    try {
      const created = await apiFetch<{ id: string }>("/api/creators", {
        method: "POST",
        body: JSON.stringify({ name: stream.name }),
      });
      const channel = stream.channels[stream.platform];
      await apiFetch(`/api/creators/${encodeURIComponent(created.id)}`, {
        method: "PUT",
        body: JSON.stringify({
          channel,
          channels: stream.channels,
          lang: stream.lang || "en",
        }),
      });
      setNotice(`${stream.name} was added to your creators.`);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Couldn't add that streamer.",
      );
    } finally {
      setAdding("");
    }
  };

  const visibleFamous = (famous.data?.streamers || []).filter(
    (person) =>
      !person.live && (famousGroup === "all" || person.group === famousGroup),
  );
  const liveFamous = (famous.data?.streamers || []).filter(
    (person) => person.live,
  );
  const visibleSearch = searchRows || [];
  const languageOptions = live.data?.langs || {
    en: "English",
    any: "Any language",
  };
  // One sentence per platform that did not answer. Streams from the platforms that did are still shown.
  const quiet = (live.data?.notes || []).join(" ");

  return (
    <div className="page discover-page">
      <PageHeader
        title="Live now"
        subtitle="Find a stream and add its channel to your creators."
        optionalAction={
          <button
            type="button"
            className="btn-secondary"
            onClick={live.reload}
            disabled={live.loading}
          >
            <RefreshCw size={16} aria-hidden="true" /> Refresh
          </button>
        }
      />

      <div className="discover-toolbar">
        <div
          className="discover-chips"
          role="group"
          aria-label="Stream category"
        >
          {[
            ["gaming", "Gaming"],
            ["all", "Everything"],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={`discover-chip${kind === value ? " active" : ""}`}
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                setSelectedKey("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="discover-language">
          <span>Language</span>
          <select
            className="input"
            value={lang}
            onChange={(event) => setLang(event.target.value)}
          >
            {Object.entries(languageOptions).map(([code, label]) => (
              <option value={code} key={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <form
          className="discover-search"
          onSubmit={(event) => void search(event)}
        >
          <label className="sr-only" htmlFor="discover-search">
            Search streams
          </label>
          <input
            id="discover-search"
            className="input"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search a channel, game or title"
            maxLength={60}
          />
          <button type="submit" className="btn-secondary" aria-label="Search">
            <Search size={17} aria-hidden="true" />
          </button>
        </form>
      </div>

      {(live.error || famous.error || searchError || notice || quiet) && (
        <div
          className={`discover-notice${notice ? " success" : ""}`}
          role="status"
        >
          {notice || searchError || live.error || famous.error || quiet}
          {(live.error || famous.error) && !notice && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                if (live.error) live.reload();
                if (famous.error) famous.reload();
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {searchRows !== null ? (
        <section
          className="discover-section"
          aria-labelledby="search-results-title"
        >
          <div className="discover-section-head">
            <h2 id="search-results-title">Search results</h2>
            <button
              type="button"
              className="text-button"
              onClick={() => setSearchRows(null)}
            >
              Clear
            </button>
          </div>
          {visibleSearch.length ? (
            <div className="discover-grid">
              {visibleSearch.map((stream) => (
                <StreamCard
                  key={stream.key}
                  stream={stream}
                  onSelect={() => selectStream(stream)}
                  onAdd={() => void addCreator(stream)}
                  adding={adding === stream.key}
                />
              ))}
            </div>
          ) : (
            <p className="discover-empty">
              No matching streams. Try a channel name or game.
            </p>
          )}
        </section>
      ) : (
        <>
          {selected && (
            <section
              className="discover-stage"
              aria-label="Featured live stream"
            >
              <div className="discover-stage-main">
                <StreamPlayer
                  selection={selected}
                  gatedStarted={gatedKey === selected.key}
                  onPlayGated={() => setGatedKey(selected.key)}
                />
                <div className="discover-stage-caption">
                  <div>
                    <span className="live-pill">LIVE</span>
                    <h2>{selected.name}</h2>
                    {selected.title && <p>{selected.title}</p>}
                  </div>
                  <span className="discover-viewers">
                    {formatViewers(selected.viewers)} watching on{" "}
                    {platformName(selected.platform)}
                  </span>
                </div>
              </div>
              <div
                className="discover-stage-rail"
                aria-label="Other live streams"
              >
                {rows
                  .filter((row) => row.key !== selected.key)
                  .slice(0, 5)
                  .map((stream) => (
                    <button
                      type="button"
                      className="discover-rail-row"
                      key={stream.key}
                      onClick={() => selectStream(stream)}
                      aria-label={`Watch ${stream.name}`}
                    >
                      <span className="discover-rail-thumb">
                        {stream.thumb && (
                          <img src={stream.thumb} alt="" loading="lazy" />
                        )}
                        <span className="live-pill">LIVE</span>
                      </span>
                      <span className="discover-rail-copy">
                        <strong>{stream.name}</strong>
                        <span>
                          {stream.game || platformName(stream.platform)}
                        </span>
                        <small>{formatViewers(stream.viewers)} watching</small>
                      </span>
                    </button>
                  ))}
                {!rows.length &&
                  visibleFamous.slice(0, 3).map((person) => (
                    <div className="discover-rail-row quiet" key={person.key}>
                      <span className="discover-rail-thumb">
                        <Users size={20} />
                      </span>
                      <span className="discover-rail-copy">
                        <strong>{person.name}</strong>
                        <span>Followed creator</span>
                      </span>
                    </div>
                  ))}
              </div>
            </section>
          )}

          <section
            className="discover-section"
            aria-labelledby="live-list-title"
          >
            <div className="discover-section-head">
              <div>
                <h2 id="live-list-title">Live streams</h2>
                <p>
                  {rows.length} channels streaming now on Twitch and YouTube
                </p>
              </div>
            </div>
            {live.loading && !live.data ? (
              <div className="discover-grid" aria-label="Loading streams">
                {Array.from({ length: 6 }, (_, index) => (
                  <div className="discover-skeleton" key={index} />
                ))}
              </div>
            ) : rows.length ? (
              <div className="discover-grid">
                {rows.map((stream) => (
                  <StreamCard
                    key={stream.key}
                    stream={stream}
                    onSelect={() => selectStream(stream)}
                    onAdd={() => void addCreator(stream)}
                    adding={adding === stream.key}
                  />
                ))}
              </div>
            ) : (
              <p className="discover-empty">
                Nobody is live in this language right now.
              </p>
            )}
          </section>

          {liveFamous.length > 0 && (
            <section
              className="discover-section"
              aria-labelledby="tracked-live-title"
            >
              <div className="discover-section-head">
                <div>
                  <h2 id="tracked-live-title">Your streamers live now</h2>
                  <p>
                    Tracked Twitch, YouTube and Kick channels that are live.
                  </p>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={famous.reload}
                >
                  Refresh
                </button>
              </div>
              <div className="discover-famous-grid">
                {liveFamous.map((person) => (
                  <article className="discover-famous-card" key={person.key}>
                    {person.cover && (
                      <img src={person.cover} alt="" loading="lazy" />
                    )}
                    <div>
                      <strong>{person.name}</strong>
                      <span>
                        {formatViewers(person.live?.viewers || 0)} watching ·{" "}
                        {person.live?.platform}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => selectFamous(person)}
                    >
                      Watch
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {visibleFamous.length > 0 && (
            <section
              className="discover-section"
              aria-labelledby="famous-title"
            >
              <div className="discover-section-head">
                <div>
                  <h2 id="famous-title">Creators to check out</h2>
                  <p>
                    Hand-picked channels. Their live status may take a moment to
                    update.
                  </p>
                </div>
                <button
                  type="button"
                  className="text-button"
                  onClick={famous.reload}
                >
                  Refresh
                </button>
              </div>
              <div
                className="discover-chips"
                role="group"
                aria-label="Featured creator group"
              >
                {[
                  ["all", "All"],
                  ...Object.entries(famous.data?.groups || {}),
                ].map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={`discover-chip${famousGroup === value ? " active" : ""}`}
                    aria-pressed={famousGroup === value}
                    onClick={() => setFamousGroup(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="discover-famous-grid">
                {visibleFamous.map((person) => {
                  const channel = Object.values(person.channels)[0];
                  return (
                    <article className="discover-famous-card" key={person.key}>
                      {person.cover && (
                        <img src={person.cover} alt="" loading="lazy" />
                      )}
                      <div>
                        <strong>{person.name}</strong>
                        <span>
                          {person.live ? "Live now" : "Not live right now"}
                        </span>
                      </div>
                      {channel && (
                        <a
                          className="btn-secondary"
                          href={channel}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Visit
                        </a>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function StreamCard({
  stream,
  onSelect,
  onAdd,
  adding,
}: {
  stream: Stream;
  onSelect: () => void;
  onAdd: () => void;
  adding: boolean;
}) {
  return (
    <article className="discover-card">
      <button type="button" className="discover-card-select" onClick={onSelect}>
        <span className="discover-card-cover">
          {stream.thumb && <img src={stream.thumb} alt="" loading="lazy" />}
          <span className="live-pill">LIVE</span>
          <span className="discover-viewers">
            {formatViewers(stream.viewers)} watching
          </span>
        </span>
        <span className="discover-card-details">
          <span className="discover-avatar">
            {stream.pic && <img src={stream.pic} alt="" loading="lazy" />}
            {!stream.pic && stream.name.slice(0, 1)}
          </span>
          <span className="discover-card-text">
            <strong>{stream.name}</strong>
            <span>
              {stream.game
                ? `${platformName(stream.platform)} · ${stream.game}`
                : platformName(stream.platform)}
            </span>
            <small>{stream.title || "Live now"}</small>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="discover-add"
        onClick={onAdd}
        disabled={adding}
        aria-label={`Add ${stream.name} to your creators`}
      >
        <Plus size={16} aria-hidden="true" /> {adding ? "Adding…" : "Add"}
      </button>
    </article>
  );
}
