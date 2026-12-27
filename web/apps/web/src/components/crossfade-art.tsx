import { type ComponentProps, useState } from "react";

const FADE = { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }; // as .swap-in

/**
 * A song's artwork filling its box (give the box `relative`). When the song
 * changes, the last cover stays until the new one has loaded and faded in over
 * it, so the box never blinks empty.
 */
export function CrossfadeArt({ src, fetchPriority }: Pick<ComponentProps<"img">, "src" | "fetchPriority">) {
  const [layers, setLayers] = useState(src ? [src] : []);
  // Adjusted while rendering, so the new cover starts loading without a wasted frame.
  if (src ? layers.at(-1) !== src : layers.length > 0) {
    setLayers(src ? [...layers.filter((l) => l !== src).slice(-1), src] : []);
  }
  return layers.map((layer, i) => (
    <img
      key={layer}
      src={layer}
      alt=""
      fetchPriority={fetchPriority}
      className="absolute inset-0 size-full object-cover"
      onLoad={(e) => i > 0 && e.currentTarget.animate({ opacity: [0, 1] }, FADE)}
      // No cover to show: drop the old one too, or it would pass for this song's.
      onError={() => setLayers((all) => all.slice(-1))}
    />
  ));
}
