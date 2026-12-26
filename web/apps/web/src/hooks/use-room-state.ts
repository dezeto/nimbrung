import { useEffect, useReducer, useSyncExternalStore } from "react";

import {
  ServerEvent,
  eventsUrl,
  type FeedEntry,
  type NowPlaying,
  type ReactionSent,
  type RoomState,
} from "@/api/client";

/** What each SSE event that is a moment, not a snapshot, carries. */
type Moments = { [ServerEvent.Reaction]: ReactionSent; [ServerEvent.Feed]: FeedEntry };

// How long the stream may be down before the screen says so: a blip isn't news.
const LOST_AFTER_MS = 3000;
// EventSource retries a dropped connection itself, but gives up for good on an
// error page (a tunnel answering 502 while the server restarts). Then we do it.
const REOPEN_MS = 3000;
// Hidden for longer than this, a phone may have cut the connection without a word.
const STALE_AFTER_MS = 10_000;

// One EventSource shared by every component: opened by the first subscriber,
// closed when the last one unmounts. The server sends a full snapshot on
// connect, so there is nothing to resync.
let state: RoomState | null = null;
let heardAt = 0; // performance.now() when state landed
let source: EventSource | null = null;
let lost = false; // down for long enough that state may be out of date
let lostTimer: ReturnType<typeof setTimeout> | undefined;
let reopenTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
// Kept apart from the EventSource, so a new one still reaches them.
const handlers: { [E in keyof Moments]: Set<(data: Moments[E]) => void> } = {
  [ServerEvent.Reaction]: new Set(),
  [ServerEvent.Feed]: new Set(),
};

function setLost(now: boolean) {
  clearTimeout(lostTimer);
  lostTimer = undefined;
  lost = now;
}

function open() {
  close();
  const stream = new EventSource(eventsUrl);
  source = stream;
  stream.addEventListener(ServerEvent.State, (e) => {
    state = JSON.parse(e.data);
    heardAt = performance.now();
    setLost(false);
    listeners.forEach((l) => l());
  });
  relay(stream, ServerEvent.Reaction);
  relay(stream, ServerEvent.Feed);
  stream.onerror = () => {
    lostTimer ??= setTimeout(() => {
      setLost(true);
      listeners.forEach((l) => l());
    }, LOST_AFTER_MS);
    if (stream.readyState === EventSource.CLOSED) reopenTimer = setTimeout(open, REOPEN_MS);
  };
}

function relay<E extends keyof Moments>(stream: EventSource, event: E) {
  stream.addEventListener(event, (e: MessageEvent<string>) => {
    const data = JSON.parse(e.data) as Moments[E];
    handlers[event].forEach((handle) => handle(data));
  });
}

function close() {
  clearTimeout(reopenTimer);
  source?.close();
  source = null;
}

// A locked phone or a changed network can leave a dead connection that never
// reports an error. Coming back is the moment to start a fresh one.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (listeners.size > 0 && Date.now() - hiddenAt > STALE_AFTER_MS) open();
});
window.addEventListener("online", () => {
  if (listeners.size > 0) open();
});

function subscribe(listener: () => void) {
  if (listeners.size === 0) open();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    close();
    setLost(false);
  };
}

/** Live room snapshot pushed over SSE; null until the first event lands. */
export function useRoomState() {
  return useSyncExternalStore(subscribe, () => state);
}

/** True while the stream has been down for a few seconds: what's on screen may be old. */
export function useStreamLost() {
  return useSyncExternalStore(subscribe, () => lost);
}

/**
 * Where the song is, in seconds. A song playing on isn't news, so the server
 * sends no snapshot for it: this counts on from the last one, redrawing every
 * `every` ms, up to the song's end (the plugin can report past it too).
 */
export function useSongTime(song: NowPlaying | null | undefined, every = 1000) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const playing = !!song && !song.isPaused;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(redraw, every);
    return () => clearInterval(id);
  }, [playing, every]);

  if (!song) return 0;
  const time = song.elapsed + (playing ? (performance.now() - heardAt) / 1000 : 0);
  return song.duration > 0 ? Math.min(time, song.duration) : time;
}

/**
 * Calls handle with each reaction or feed entry as it arrives, until the
 * returned function is called. Nothing keeps them: a moment missed is gone,
 * and the feed's history comes with the snapshot instead.
 */
export function onServerEvent<E extends keyof Moments>(
  event: E,
  handle: (data: Moments[E]) => void,
) {
  const release = subscribe(() => {}); // holds the shared EventSource open
  handlers[event].add(handle);
  return () => {
    handlers[event].delete(handle);
    release();
  };
}
