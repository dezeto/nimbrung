import { createFileRoute, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { Skeleton } from "@web/ui/components/skeleton";
import { ChevronLeft } from "lucide-react";

import { ApiError, HttpStatus, SearchKind } from "@/api/client";
import { MiniPlayer } from "@/components/mini-player";
import { LinkYouTube } from "@/components/my-playlists";
import { PageHeader, backClass } from "@/components/page-header";
import { SearchRow, SearchRowStatus } from "@/components/search-row";
import { ShortcutHelp } from "@/components/shortcut-help";
import { useMyPlaylist, useYouTubeLink } from "@/hooks/use-google";
import { usePlayedTonight, usePlaylist, useRowAdds } from "@/hooks/use-queue";
import { useSaved } from "@/hooks/use-saved";
import { requireGuest, useStillInTheJam } from "@/hooks/use-session";
import { Shortcut, ariaShortcut, useShortcuts } from "@/hooks/use-shortcuts";
import { MadeWith } from "@/components/made-with";

export const Route = createFileRoute("/playlist/$playlistId")({
  // q is the search this was opened from, for Back when the page was opened cold.
  // mine: one of the guest's own lists, read from Google with their link
  // instead of from our server, which can't open a private one.
  validateSearch: (s: Record<string, unknown>): { q?: string; mine?: true } => ({
    ...(typeof s.q === "string" && s.q ? { q: s.q } : {}),
    ...(s.mine === true ? { mine: true as const } : {}),
  }),
  beforeLoad: ({ context }) => requireGuest(context.queryClient),
  component: PlaylistScreen,
});

function PlaylistScreen() {
  const { playlistId } = Route.useParams();
  const { q, mine } = Route.useSearch();
  const found = usePlaylist(mine ? undefined : playlistId);
  const own = useMyPlaylist(mine ? playlistId : undefined);
  const playlist = mine ? own : found;
  const youtube = useYouTubeLink();
  // Their list, but no link: a reload forgot it, or Google ended it after its hour.
  const unlinked = mine && !youtube.linked;
  const { add, statusOf, errorOf } = useRowAdds();
  const { isSaved } = useSaved();
  const played = usePlayedTonight();
  const navigate = useNavigate();
  useStillInTheJam();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  // Back is wherever this was opened from, scrolled where it was. Opened cold,
  // it's the search it came from; their own lists hang on the Search page itself.
  const back = () =>
    canGoBack
      ? router.history.back()
      : navigate({ to: "/search", search: mine || !q ? {} : { q, type: SearchKind.Playlists } });
  const shortcuts = useShortcuts([
    { shortcuts: [Shortcut.Back], label: "Back", run: back },
  ]);

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-md flex-col">
      <PageHeader
        back={
          <button
            type="button"
            onClick={back}
            aria-keyshortcuts={ariaShortcut(Shortcut.Back)}
            className={backClass}
          >
            <ChevronLeft className="size-5" /> Back
          </button>
        }
      >
        {unlinked ? (
          <h1 className="text-[26px] leading-8 font-bold tracking-[-0.025em]">Your playlist</h1>
        ) : playlist.data ? (
          <h1 className="text-[26px] leading-8 font-bold tracking-[-0.025em] break-words text-balance">
            {playlist.data.title}
          </h1>
        ) : (
          playlist.isPending && <Skeleton className="h-7 w-2/3 rounded-full" />
        )}
      </PageHeader>

      <main className="flex flex-1 flex-col px-4 pb-28">
        {unlinked ? (
          <LinkYouTube
            linking={youtube.link.isPending}
            error={youtube.link.error?.message}
            onLink={() => youtube.link.mutate()}
          >
            {youtube.available
              ? "Link YouTube again to open this playlist. A link lasts an hour."
              : "This playlist needs YouTube linked, and this jam’s address can’t do that."}
          </LinkYouTube>
        ) : playlist.isPending ? (
          <ul aria-label="Loading songs…" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <Skeleton className="size-12 rounded-[10px]" />
                <div className="grid flex-1 gap-2">
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </li>
            ))}
          </ul>
        ) : playlist.error instanceof ApiError && playlist.error.status === HttpStatus.NotFound ? (
          <p role="alert" className="py-8 text-center text-sm t-2">
            YouTube has no playlist here. Go back and search for the song by name.
          </p>
        ) : playlist.isError ? (
          <div role="alert" className="grid justify-items-center gap-3 py-8 text-center text-sm t-2">
            <p className="first-letter:uppercase">{playlist.error.message}</p>
            <button type="button" onClick={() => playlist.refetch()} className="btn-plain">
              Try again
            </button>
          </div>
        ) : playlist.data.tracks.length === 0 ? (
          <p className="py-8 text-center text-sm t-2">
            {mine ? "No songs here." : "No songs here. Private playlists can’t be opened."}
          </p>
        ) : (
          <ul className="list">
            {playlist.data.tracks.map((track) => {
              const status = statusOf(track.videoId);
              return (
                <SearchRow
                  key={track.videoId}
                  track={track}
                  status={status}
                  error={errorOf(track.videoId)}
                  onAdd={() => add.mutate({ videoId: track.videoId })}
                  saved={isSaved(track.videoId)}
                  note={status === SearchRowStatus.Add && played.has(track.videoId) ? "played tonight" : undefined}
                />
              );
            })}
          </ul>
        )}
        <MadeWith className="mt-auto pt-10" />
      </main>
      <MiniPlayer />
      <ShortcutHelp {...shortcuts} />
    </div>
  );
}
