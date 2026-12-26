import { Skeleton } from "@web/ui/components/skeleton";

export enum ShelfShape {
  Artists = "artists",
  Albums = "albums",
  Videos = "videos",
}

// The real tiles' own classes, so the strip that replaces this is the same height.
const TILE = {
  [ShelfShape.Artists]: { item: "artist-tile", art: "artist-face rounded-full", lines: 1 },
  [ShelfShape.Albums]: { item: "album-tile", art: "album-art rounded-[var(--lg-radius-md)]", lines: 2 },
  [ShelfShape.Videos]: { item: "video-card", art: "video-art rounded-[var(--lg-radius-md)]", lines: 2 },
};

/** Keeps a strip's place while it loads, so the songs under it don't move as someone reaches for one. */
export function ShelfSkeleton({ shape }: { shape: ShelfShape }) {
  const { item, art, lines } = TILE[shape];
  return (
    <div aria-hidden>
      <div className="shelf-heading">
        <Skeleton className="inline-block h-3 w-16 rounded-full" />
      </div>
      <ul className="shelf">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className={item}>
            <Skeleton className={art} />
            <span className={lines === 2 ? "tile-title" : undefined}>
              <Skeleton className="inline-block h-2.5 w-14 rounded-full" />
            </span>
            {lines === 2 && (
              <span className="tile-sub">
                <Skeleton className="inline-block h-2.5 w-20 rounded-full" />
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
