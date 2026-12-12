import { cn } from "@/lib/utils";

// Wordmark placeholder: swap the mark for the approved NEXORA logo file when provided.
export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-display text-[1.05rem] font-semibold tracking-tight", inverted ? "text-navy-foreground" : "text-navy", className)}>
      <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <path d="M10 22V10l12 12V10" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      NEXORA
    </span>
  );
}
