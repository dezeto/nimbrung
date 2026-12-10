import { Link } from "@tanstack/react-router";
import { Skeleton } from "@web/ui/components/skeleton";
import { Heart, ListMusic } from "lucide-react";
import type { ReactNode } from "react";

import type { Playlist } from "@/api/client";
import { LIKED } from "@/api/google";

type Props = {
  /** The heading's id, unique on the screen. */
  id: string;
  linked: boolean;
  linking: boolean;
  /** Why linking failed. */
  linkError?: string;
  onLink: () => void;
  playlists: Playlist[];
  loading: boolean;
  /** Why the playlists didn't come. */
  error?: string;
  onRetry: () => void;
};

/**
 * The guest's own YouTube playlists as a strip of covers, their likes first;
 * before they link YouTube, the button that does.
 */
export function MyPlaylists({ id, linked, linking, linkError, onLink, playlists, loading, error, onRetry }: Props) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="shelf-heading">
        Your playlists
      </h2>
      {!linked ? (
        <LinkYouTube linking={linking} error={linkError} onLink={onLink}>
          Add from your own YouTube playlists and likes.
        </LinkYouTube>
      ) : error ? (
        <div role="alert" className="flex items-center justify-between gap-3 pt-2 text-sm t-2">
          <p className="first-letter:uppercase">{error}</p>
          <button type="button" onClick={onRetry} className="btn-plain h-11 shrink-0 px-4">
            Try again
          </button>
        </div>
      ) : (
        <ul className="shelf" aria-busy={loading}>
          <li>
            <Tile id={LIKED} title="Liked">
              <Heart className="size-8 fill-current text-[var(--nb-accent)]" aria-hidden />
            </Tile>
          </li>
          {loading
            ? Array.from({ length: 2 }, (_, i) => (
                <li key={i}>
                  <Skeleton className="size-[132px] rounded-[var(--lg-radius-md)]" />
                </li>
              ))
            : playlists.map((playlist) => (
                <li key={playlist.id}>
                  <Tile id={playlist.id} title={playlist.title}>
                    {playlist.thumb ? (
                      <img src={playlist.thumb} alt="" loading="lazy" className="size-full object-cover" />
                    ) : (
                      <ListMusic className="size-8 t-2" aria-hidden />
                    )}
                  </Tile>
                </li>
              ))}
        </ul>
      )}
    </section>
  );
}

/** A square cover, like an album's, that opens one of the guest's own lists. */
function Tile({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Link to="/playlist/$playlistId" params={{ playlistId: id }} search={{ mine: true }} className="album-tile">
      <span className="album-art">{children}</span>
      <span className="tile-title">{title}</span>
    </Link>
  );
}

type LinkProps = { linking: boolean; error?: string; onLink: () => void; children: ReactNode };

/** One line on what linking gives, and the button. Google's popup opens from the tap. */
export function LinkYouTube({ linking, error, onLink, children }: LinkProps) {
  return (
    <div className="grid justify-items-start gap-3 pt-2">
      <p className="text-sm t-2">{children}</p>
      <button
        type="button"
        // Busy, not disabled: it stays visible while Google's popup is open.
        onClick={() => !linking && onLink()}
        aria-disabled={linking}
        className={`btn-plain h-11 gap-2 px-4 ${linking ? "is-busy" : ""}`}
      >
        <ListMusic className="size-4" aria-hidden />
        Link YouTube
      </button>
      {error && (
        <p role="alert" className="first-letter:uppercase text-xs t-mine">
          {error}
        </p>
      )}
    </div>
  );
}
