import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type AnyRouter, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { api, isKicked, isNotJoined } from "@/api/client";
import { QueryKey } from "@/hooks/query-keys";
import { useRoomState } from "@/hooks/use-room-state";

/** Who this browser is; fails with a 401 ApiError until the guest has joined. */
export const meQuery = queryOptions({ queryKey: [QueryKey.Me], queryFn: api.me, retry: false });

/** Public room info (name, guests). Used before joining, so no cookie needed; the code comes only after. */
export const roomInfoQuery = queryOptions({ queryKey: [QueryKey.Room], queryFn: api.room });

/** The join screen's code when the server won't tell it: the visitor types it. */
export const NO_CODE = "-";

/**
 * Who this browser is, from the cache unless the last answer said it's out:
 * a failed refetch keeps the old guest around, and trusting that would let
 * someone the server forgot back into a jam where nothing works.
 */
export function currentMe(queryClient: QueryClient) {
  const error = queryClient.getQueryState(meQuery.queryKey)?.error;
  return isNotJoined(error) || isKicked(error)
    ? queryClient.fetchQuery(meQuery)
    : queryClient.ensureQueryData(meQuery);
}

/**
 * The server says this browser hasn't joined, though it had (a restart, or it
 * left in another tab). Asks again who it is, then lets the open screen's own
 * guard decide: the join form for guests, the host key for /host.
 */
export async function rejoin(queryClient: QueryClient, router: AnyRouter) {
  await queryClient.refetchQueries({ queryKey: meQuery.queryKey });
  await router.invalidate();
}

/**
 * Route guard: resolves the guest, or redirects to the join screen when this
 * browser hasn't joined (or the server restarted and forgot it), to /waiting
 * while the host hasn't let them in, or to /removed when the host removed them.
 */
export async function requireGuest(queryClient: QueryClient) {
  let me;
  try {
    me = await currentMe(queryClient);
  } catch (err) {
    if (isKicked(err)) throw redirect({ to: "/removed", replace: true });
    // Asked again: a restart may have changed the code. The one we knew, if that fails.
    const room = await queryClient
      .fetchQuery({ ...roomInfoQuery, staleTime: 0 })
      .catch(() => queryClient.ensureQueryData(roomInfoQuery));
    throw redirect({ to: "/join/$code", params: { code: room.code || NO_CODE } });
  }
  if (me.waiting) throw redirect({ to: "/waiting", replace: true });
  return me;
}

export function useJoin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.join,
    meta: { inlineError: true }, // shown under the join button
    // The cookie changed, so whatever "me" we cached (usually a 401) is stale,
    // and the room info now carries the code.
    onSuccess: () =>
      Promise.all([
        // Insisted on: the form only moves on once this answers, and joining
        // again would be refused because the name is taken, by them.
        queryClient.fetchQuery({ ...meQuery, staleTime: 0, retry: 2 }),
        queryClient.invalidateQueries({ queryKey: roomInfoQuery.queryKey }),
      ]),
  });
}

/** Leaves the jam: the server forgets this guest (their songs stay queued), then back to the join screen. */
export function useLeave(code: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: api.leave,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: meQuery.queryKey });
      navigate({ to: "/join/$code", params: { code: code || NO_CODE }, replace: true });
    },
  });
}

/**
 * Sends this browser to /removed once the host removes its guest. Nothing is
 * pushed to just one guest: the snapshot simply stops listing them, so ask
 * /api/me why. Removed answers 410, a restart 401 (see rejoin); a snapshot
 * from before joining (200) leaves the screen as it is.
 */
export function useStillInTheJam() {
  const { data: me, refetch } = useQuery(meQuery);
  const room = useRoomState();
  const navigate = useNavigate();
  const router = useRouter();
  const missing = !!me && !!room && !room.guests?.some((g) => g.id === me.guest.id);
  const askWhy = useEffectEvent(async () => {
    const { error } = await refetch();
    if (isKicked(error)) navigate({ to: "/removed", replace: true });
    else if (isNotJoined(error)) router.invalidate();
  });
  // On the boolean, not the guest list: once per going missing, not on every
  // 1-second snapshot (which after a restart would poll /api/me forever).
  useEffect(() => {
    if (missing) askWhy();
  }, [missing]);
}
