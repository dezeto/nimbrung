import { cn } from "@web/ui/lib/utils";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { QueueItem, SongMove } from "@/api/client";
import { QueueRow } from "@/components/queue-row";

type Props = {
  queue: QueueItem[];
  meId: string;
  canRemove: (item: QueueItem) => boolean;
  removingId?: string;
  pendingMove?: SongMove;
  onRemove: (videoId: string) => void;
  onMove: (move: SongMove) => void;
  /** Seconds left of the song playing now, to say when each row starts. */
  nowLeft?: number;
};

/**
 * Up Next that anyone can reorder: ↑/↓ on each row (phones have no usable
 * drag), and drag-and-drop for mouse users.
 */
export function ReorderableQueue({
  queue,
  meId,
  canRemove,
  removingId,
  pendingMove,
  onRemove,
  onMove,
  nowLeft = 0,
}: Props) {
  const [dragKey, setDragKey] = useState<string>();
  const [dragOver, setDragOver] = useState<number>();
  // Show an in-flight move as done, so the row doesn't jump back until the
  // server's snapshot catches up.
  const rows = pendingMove ? withMove(queue, pendingMove) : queue;

  // Keyed by song, not queue index, so a moving row keeps its DOM node and
  // focus; the count keeps a song the player queued twice unique.
  const keys = rows.map((r, i) => `${r.videoId}-${rows.slice(0, i).filter((q) => q.videoId === r.videoId).length}`);
  const list = useSlidingRows(keys);
  // Found again on every render: the queue shifts mid-drag, and a remembered
  // number would drop a different song. Gone from the list means no drag.
  const found = dragKey === undefined ? -1 : keys.indexOf(dragKey);
  const dragFrom = found < 0 ? undefined : found;

  // When each row starts: what's left of now playing plus every row above it.
  const startsIn = rows.map((_, i) =>
    rows.slice(0, i).reduce((sum, r) => sum + r.duration, nowLeft),
  );

  function move(from: number, to: number) {
    const song = rows[from];
    if (song && rows[to] && to !== from) onMove({ videoId: song.videoId, position: to });
  }

  function endDrag() {
    setDragKey(undefined);
    setDragOver(undefined);
  }

  return (
    <ul
      ref={list}
      className={cn("list has-handle", dragFrom !== undefined && "select-none")}
      // Off the list, letting go does nothing, so the drop line goes too.
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragOver(undefined)}
    >
      {rows.map((item, i) => {
        return (
          <QueueRow
            key={keys[i]}
            item={item}
            mine={item.addedById === meId}
            position={i + 1}
            startsIn={startsIn[i]}
            canRemove={canRemove(item)}
            removing={removingId === item.videoId}
            onRemove={() => onRemove(item.videoId)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", item.videoId); // Firefox won't drag without data
              setDragKey(keys[i]);
              // The drag picture is the art alone, centred under the pointer: the
              // whole row would cover the rows it's being dragged over.
              const art = e.currentTarget.querySelector(".thumb");
              if (art) e.dataTransfer.setDragImage(art, art.clientWidth / 2, art.clientHeight / 2);
            }}
            onDragOver={(e) => {
              if (dragFrom === undefined) return; // a file or link, not one of our rows
              e.preventDefault();
              setDragOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== undefined) move(dragFrom, i);
              endDrag();
            }}
            onDragEnd={endDrag}
            className={cn(dragFrom === i && "opacity-50", dropLine(dragFrom, dragOver, i))}
            dragHandle={
              <div className="handle">
                {/* aria-disabled, not disabled: a song moved to the top keeps focus on
                    its ↑. move() ignores a step past either end. */}
                <button
                  type="button"
                  aria-label={`Move ${item.title} up`}
                  aria-disabled={i === 0}
                  onClick={() => move(i, i - 1)}
                >
                  <ChevronUp className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${item.title} down`}
                  aria-disabled={i === rows.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ChevronDown className="size-4" />
                </button>
              </div>
            }
          />
        );
      })}
    </ul>
  );
}

const SLIDE = { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }; // as .swap-in

/**
 * Slides each row from where it was to where it is when the order changes, so
 * it's clear which song went where, whoever moved it; a new row fades in. When
 * a row leaves, the rest just close up: what's under the list jumps then too,
 * and sliding rows would cross it.
 */
function useSlidingRows(keys: string[]) {
  const list = useRef<HTMLUListElement>(null);
  const last = useRef<Map<string, number>>(undefined);
  useLayoutEffect(() => {
    if (!list.current) return;
    const rows = [...list.current.children] as HTMLElement[];
    const before = last.current;
    const now = new Map(rows.map((row, i) => [keys[i], row.offsetTop - rows[0].offsetTop]));
    last.current = now;
    if (!before || [...before.keys()].some((key) => !now.has(key))) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rows.forEach((row, i) => {
      const from = before.get(keys[i]);
      if (from === undefined) {
        row.animate({ opacity: [0, 1] }, SLIDE);
        return;
      }
      const moved = from - now.get(keys[i])!;
      if (moved === 0 || calm) return;
      // Plus how far a slide still running has left, so a quick second tap doesn't jump.
      const left = new DOMMatrix(getComputedStyle(row).transform).m42;
      row.animate({ transform: [`translateY(${moved + left}px)`, "none"] }, SLIDE);
    });
  }, [keys.join()]);
  return list;
}

function withMove(queue: QueueItem[], { videoId, position }: SongMove) {
  const song = queue.find((q) => q.videoId === videoId);
  return song ? queue.filter((q) => q !== song).toSpliced(position, 0, song) : queue;
}

// The line sits where the song will land: above the row when moving up, below it when moving down (glass.css draws it).
function dropLine(from: number | undefined, over: number | undefined, i: number) {
  if (from === undefined || over !== i || over === from) return undefined;
  return from > over ? "is-drop-above" : "is-drop-below";
}
