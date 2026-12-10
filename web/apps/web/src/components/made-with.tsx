import { cn } from "@web/ui/lib/utils";

const SITE = "https://nimbrung.dezeto.dev";

/**
 * The quiet credit line at the foot of a screen, so a guest who likes the jam
 * knows where to get Nimbrung for their own.
 */
export function MadeWith({ className = "" }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs t-2", className)}>
      Made with Nimbrung ·{" "}
      <a
        href={SITE}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-[var(--lg-ink)]"
      >
        nimbrung.dezeto.dev
      </a>
    </p>
  );
}

/**
 * The same credit as a tile for the Queue's dock: the logo is always on
 * screen there without a line of text over the list. Tapping it opens the site.
 */
export function MadeWithTile() {
  return (
    <a
      href={SITE}
      target="_blank"
      rel="noreferrer"
      aria-label="Made with Nimbrung. Opens nimbrung.dezeto.dev"
      title="Made with Nimbrung · nimbrung.dezeto.dev"
      className="glass-btn is-round is-lens glass-rim rounded-[20px]"
    >
      {/* The 64px icon the PWA build makes from public/logo.png */}
      <img src="/pwa-64x64.png" alt="" className="size-[34px] rounded-[9px]" />
    </a>
  );
}
