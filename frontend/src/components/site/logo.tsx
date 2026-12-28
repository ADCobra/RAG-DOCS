import { BRAND } from "@/lib/brand";

/** A lens over a line that has been marked with a highlighter. app/icon.svg is the same drawing. */
export function LensMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <circle cx="13.5" cy="13.5" r="10.5" className="fill-paper stroke-foreground" strokeWidth="2.5" />
      <path d="M6.5 13.5h14" className="stroke-primary" strokeWidth="7" />
      <path d="M9 13.5h9" className="stroke-foreground" strokeWidth="2.25" strokeLinecap="round" />
      <path d="m21.75 21.75 6.5 6.5" className="stroke-foreground" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function Logo() {
  return (
    <span className="flex items-center gap-2 font-serif text-2xl leading-none font-medium tracking-tight">
      <LensMark className="size-7" />
      {BRAND}
    </span>
  );
}

export default Logo;
