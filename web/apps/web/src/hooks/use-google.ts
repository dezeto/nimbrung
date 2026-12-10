import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { google, isUnlinked } from "@/api/google";
import { QueryKey } from "@/hooks/query-keys";
import { roomInfoQuery } from "@/hooks/use-session";

// Google's token stays in this tab's memory and goes nowhere else: not to
// our server, not into storage. A reload forgets it, and Google ends it
// after an hour anyway; linking again is one tap.
let token: string | undefined;
const listeners = new Set<() => void>();

function setToken(next: string | undefined) {
  token = next;
  for (const notify of listeners) notify();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

const useLinked = () => useSyncExternalStore(subscribe, () => !!token);

/** Asks Google as the linked guest; a token Google no longer takes unlinks, so the screen offers to link again. */
async function asLinked<T>(ask: (token: string) => Promise<T>): Promise<T> {
  try {
    return await ask(token ?? "");
  } catch (err) {
    if (isUnlinked(err)) setToken(undefined);
    throw err;
  }
}

/**
 * Linking YouTube, to pick from one's own playlists: whether this jam offers
 * it, whether this guest has linked, and the button's action.
 */
export function useYouTubeLink() {
  const { data: room } = useQuery(roomInfoQuery);
  const clientId = room?.googleClientId ?? "";
  // Google only signs people in on https (or localhost), so the Wi-Fi link
  // (http://192.168…) has nothing to offer.
  const available = !!clientId && window.isSecureContext;
  const linked = useLinked();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (available) google.prepare().catch(() => {}); // the button says so if it's still missing at the tap
  }, [available]);
  const link = useMutation({
    mutationFn: () => google.signIn(clientId),
    meta: { inlineError: true }, // shown under the button
    onSuccess: (next) => {
      // Whoever linked before may have been someone else.
      queryClient.removeQueries({ queryKey: [QueryKey.Mine] });
      setToken(next);
    },
  });
  return { available, linked, link };
}

/** The linked guest's own playlists; asks nothing until they link. */
export function useMyPlaylists() {
  return useQuery({
    queryKey: [QueryKey.Mine, "playlists"],
    queryFn: () => asLinked(google.playlists),
    enabled: useLinked(),
    staleTime: 5 * 60_000,
    retry: false, // a refused token won't get better; anything else has "Try again"
  });
}

/** One of the linked guest's playlists, or their likes (LIKED). No id, or not linked: no ask. */
export function useMyPlaylist(id: string | undefined) {
  return useQuery({
    queryKey: [QueryKey.Mine, "playlist", id],
    queryFn: () => asLinked((t) => google.playlist(t, id!)),
    enabled: useLinked() && !!id,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
