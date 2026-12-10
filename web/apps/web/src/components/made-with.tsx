import { cn } from "@web/ui/lib/utils";

/**
 * The quiet credit line, so a guest who likes the jam knows where to get
 * Nimbrung for their own. The root pins one to the foot of every screen.
 */
export function MadeWith({ className = "" }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs t-2", className)}>
      Made with Nimbrung ·{" "}
      <a
        href="https://nimbrung.dezeto.dev"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-[var(--lg-ink)]"
      >
        nimbrung.dezeto.dev
      </a>
    </p>
  );
}
