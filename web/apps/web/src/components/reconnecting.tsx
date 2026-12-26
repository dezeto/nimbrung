import Loader from "@/components/loader";
import { useStreamLost } from "@/hooks/use-room-state";

/** Says the live updates stopped, so an old screen isn't taken for the jam. Nothing while they flow. */
export function Reconnecting({ className = "" }: { className?: string }) {
  if (!useStreamLost()) return null;
  return (
    <p role="status" className={`swap-in glass-card px-4 py-3 text-sm ${className}`}>
      Can’t reach the jam. Trying again…
    </p>
  );
}

/** Before the first snapshot: a spinner, and why it's taking long when it is. */
export function Connecting() {
  return (
    <div className="mx-auto grid max-w-md gap-6 px-4">
      <Loader />
      <Reconnecting className="text-center" />
    </div>
  );
}
