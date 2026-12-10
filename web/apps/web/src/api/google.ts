// The port to Google, straight from this browser: its sign-in popup and the
// guest's own YouTube playlists and likes. Our server only says which client
// ID to use (RoomInfo.googleClientId); it never sees the token or the lists.

import type { Playlist, PlaylistPage, Track } from "@/api/client";

const SIGN_IN_SCRIPT = "https://accounts.google.com/gsi/client";
const YOUTUBE = "https://www.googleapis.com/youtube/v3";
// Read-only: lists playlists and likes, and can change nothing on the account.
const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
const PER_CALL = 50; // the most Google hands over at once
// ponytail: the first 100 songs, like a playlist opened from search. A "More"
// button carrying nextPageToken is the way past it.
const SONGS = 100;

/** The guest's likes, as a playlist ID: YouTube's own name for that list. */
export const LIKED = "LL";

type TokenResponse = { access_token?: string; error?: string; error_description?: string };
type TokenClientConfig = {
  client_id: string;
  scope: string;
  callback: (response: TokenResponse) => void;
  error_callback: (error: { type: string }) => void;
};
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient(config: TokenClientConfig): { requestAccessToken(): void } } } };
  }
}

type Thumbs = { medium?: { url: string }; default?: { url: string } };
type Page<T> = { items?: T[]; nextPageToken?: string };
type Video = {
  id: string;
  snippet: { title: string; channelTitle: string; thumbnails?: Thumbs };
  contentDetails?: { duration?: string };
};
type PlaylistItem = { contentDetails: { videoId: string } };
type OwnPlaylist = { id: string; snippet: { title: string; thumbnails?: Thumbs } };

export class GoogleError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Google no longer takes the token: an hour passed, or the guest took the access back. */
export const isUnlinked = (err: unknown) => err instanceof GoogleError && err.status === 401;

let script: Promise<void> | undefined;

/**
 * Fetches Google's sign-in script. Ahead of the tap, not in it: browsers
 * only open a popup straight from a tap, and waiting for a download first
 * loses that.
 */
function prepare(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SIGN_IN_SCRIPT;
    el.onload = () => resolve();
    el.onerror = () => {
      script = undefined; // so the next ask tries again
      el.remove();
      reject(new Error("couldn’t reach Google"));
    };
    document.head.append(el);
  });
  return script;
}

/** Opens Google's popup and resolves with a token good for about an hour. Call it straight from a tap. */
function signIn(clientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const oauth = window.google?.accounts.oauth2;
    if (!oauth) {
      prepare().catch(() => {});
      reject(new Error("Google isn’t ready yet. Try again."));
      return;
    }
    oauth
      .initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (response) =>
          response.access_token
            ? resolve(response.access_token)
            : reject(new Error(response.error_description || "Google didn’t link the account")),
        // Closing the popup lands here, not in callback.
        error_callback: ({ type }) =>
          reject(new Error(type === "popup_closed" ? "Sign-in closed before it finished" : "Couldn’t open Google’s sign-in")),
      })
      .requestAccessToken();
  });
}

async function get<T>(token: string, resource: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${YOUTUBE}/${resource}?${new URLSearchParams(params)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    // Google's own words: they name what's wrong with the host's project (API not switched on, quota).
    const body = await res.json().catch(() => ({}));
    throw new GoogleError(res.status, body.error?.message ?? res.statusText);
  }
  return res.json();
}

/** Follows nextPageToken until there are `wanted` items or no more pages. */
async function upTo<T>(wanted: number, token: string, resource: string, params: Record<string, string>): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    const page: Page<T> = await get(token, resource, {
      ...params,
      maxResults: String(PER_CALL),
      ...(pageToken && { pageToken }),
    });
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken && items.length < wanted);
  return items.slice(0, wanted);
}

const VIDEO_PARTS = "snippet,contentDetails";
const thumbOf = (thumbs?: Thumbs) => thumbs?.medium?.url ?? thumbs?.default?.url;

/** "PT1H2M3S" → 3723. Anything else (a live stream's "P0D") → 0, which rows read as unknown. */
export function isoSeconds(duration = "") {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

function toTrack(video: Video): Track {
  return {
    videoId: video.id,
    title: video.snippet.title,
    // A song's audio sits on a channel YouTube names "Artist - Topic".
    artist: video.snippet.channelTitle.replace(/ - Topic$/, ""),
    thumb: thumbOf(video.snippet.thumbnails),
    duration: isoSeconds(video.contentDetails?.duration),
  };
}

/**
 * A playlist's songs in its own order. The list itself only names videos, so
 * they're looked up 50 at a time; one YouTube deleted or made private since
 * isn't answered for, and drops out.
 */
async function songsIn(token: string, playlistId: string): Promise<Track[]> {
  const items = await upTo<PlaylistItem>(SONGS, token, "playlistItems", { part: "contentDetails", playlistId });
  const ids = items.map((item) => item.contentDetails.videoId);
  const found = new Map<string, Track>();
  for (let i = 0; i < ids.length; i += PER_CALL) {
    const page = await get<Page<Video>>(token, "videos", { part: VIDEO_PARTS, id: ids.slice(i, i + PER_CALL).join(",") });
    for (const video of page.items ?? []) found.set(video.id, toTrack(video));
  }
  return ids.flatMap((id) => found.get(id) ?? []);
}

export const google = {
  prepare,
  signIn,
  // ponytail: the guest's first 50 playlists; page with upTo if anyone has more.
  playlists: async (token: string): Promise<Playlist[]> => {
    const page = await get<Page<OwnPlaylist>>(token, "playlists", {
      part: "snippet",
      mine: "true",
      maxResults: String(PER_CALL),
    });
    return (page.items ?? []).map((p) => ({ id: p.id, title: p.snippet.title, thumb: thumbOf(p.snippet.thumbnails) }));
  },
  /** One of the guest's playlists, private ones too, or their likes (LIKED), newest first. */
  playlist: async (token: string, id: string): Promise<PlaylistPage> => {
    if (id === LIKED) {
      const liked = await upTo<Video>(SONGS, token, "videos", { part: VIDEO_PARTS, myRating: "like" });
      return { title: "Liked on YouTube", tracks: liked.map(toTrack) };
    }
    const [named, tracks] = await Promise.all([
      get<Page<OwnPlaylist>>(token, "playlists", { part: "snippet", id }),
      songsIn(token, id),
    ]);
    return { title: named.items?.[0]?.snippet.title ?? "Playlist", tracks };
  },
};
