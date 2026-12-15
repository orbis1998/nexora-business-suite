import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function DemoBadge({ className, children = "Démo" }: { className?: string; children?: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-warning", className)}>{children}</span>;
}

const tone: Record<string, string> = {
  ok: "bg-success-soft text-success",
  wait: "bg-warning-soft text-warning",
  off: "bg-muted text-muted-foreground",
  bad: "bg-destructive/10 text-destructive",
  info: "bg-secondary text-accent-foreground",
};
const map: Record<string, keyof typeof tone> = {
  Confirmée: "ok", Disponible: "ok", Publiée: "ok", Publié: "ok", Active: "ok", Présente: "ok", Livrée: "ok", Prête: "ok", "Arrivée effectuée": "info", Approuvé: "ok",
  "En attente": "wait", Reçue: "wait", "En préparation": "info", Occupée: "wait", "En congé": "wait", "En validation": "wait",
  Terminée: "off", "Départ effectué": "off", Masquée: "off", Masqué: "off", Inactive: "off", "Hors service": "off", Épuisé: "bad",
  Annulée: "bad", Refusée: "bad", Suspendu: "bad",
};
export function StatusPill({ value }: { value: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", tone[map[value] ?? "info"])}>{value}</span>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 grid grid-cols-1 gap-4 sm:flex sm:items-end sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground sm:text-[2.1rem]">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-2xl border border-border/80 bg-card p-5 shadow-card sm:p-6", className)}>{children}</div>;
}

export const fieldClass = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30";

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Panel>
      <h2 className="font-semibold">{title}</h2>
      {children ? <div className="mt-2 text-sm text-muted-foreground">{children}</div> : null}
    </Panel>
  );
}
