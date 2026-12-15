import { cn } from "@/lib/utils";

// A transparent, letter-free symbol for connected conversations.
export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-display text-[1.05rem] font-semibold tracking-tight", inverted ? "text-navy-foreground" : "text-navy", className)}>
      <NexoraMark inverted={Boolean(inverted)} className="h-7 w-7 shrink-0" />
      NEXORA
    </span>
  );
}

export function NexoraMark({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("shrink-0", className)} aria-hidden="true">
      <path
        d="M12 7.5h15a5.5 5.5 0 0 1 5.5 5.5v7a5.5 5.5 0 0 1-5.5 5.5h-5.2l-7.3 5v-5H12a5.5 5.5 0 0 1-5.5-5.5v-7A5.5 5.5 0 0 1 12 7.5Z"
        fill="none"
        className={inverted ? "stroke-navy-foreground" : "stroke-navy"}
        strokeWidth="2.25"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 19.5h5.8a4.2 4.2 0 0 1 4.2 4.2v1.1a4.2 4.2 0 0 1-4.2 4.2h-2.5l-4.1 3v-3h-.8"
        fill="none"
        className={inverted ? "stroke-navy-foreground" : "stroke-navy"}
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
