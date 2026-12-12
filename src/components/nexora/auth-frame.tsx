import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Logo } from "@/components/nexora/Logo";

export function AuthFrame({ title, description, children, alternate }: { title: string; description: string; children: ReactNode; alternate: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section className="hidden flex-col justify-between bg-navy px-10 py-12 text-navy-foreground lg:flex">
        <Link to="/" aria-label="NEXORA, accueil"><Logo inverted /></Link>
        <div className="max-w-sm">
          <p className="text-sm text-sidebar-foreground">Découvrir. Relier. Vivre.</p>
          <h2 className="mt-3 text-3xl font-semibold">Un registre vérifié, puis des demandes que l'établissement confirme.</h2>
        </div>
        <p className="text-sm text-sidebar-foreground">Kinshasa · NEXORA</p>
      </section>
      <section className="flex items-center px-5 py-16">
        <div className="mx-auto grid w-full max-w-md gap-6">
          <Link to="/" className="lg:hidden" aria-label="NEXORA, accueil"><Logo /></Link>
          <div>
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
          </div>
          {children}
          <p className="text-sm text-muted-foreground">{alternate}</p>
        </div>
      </section>
    </main>
  );
}
