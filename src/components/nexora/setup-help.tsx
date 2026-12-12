import type { ReactNode } from "react";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";
import { Panel } from "@/components/nexora/ui";

export function SetupHelp() {
  const urlReady = Boolean(supabaseUrl());
  const keyReady = Boolean(supabaseAnonKey());
  return (
    <Panel className="max-w-xl">
      <h1 className="text-xl font-semibold">Connexion Supabase incomplète</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Le registre est prêt côté base. L'application a encore besoin de la clé publique, qui reste dans `.env.local` et ne doit pas être envoyée dans le chat.
      </p>
      <ul className="mt-4 space-y-2 text-sm">
        <li>VITE_SUPABASE_URL : {urlReady ? "présent" : "manquant"}</li>
        <li>VITE_SUPABASE_ANON_KEY : {keyReady ? "présent" : "manquant"}</li>
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        Dans Supabase, ouvre Project Settings, puis API Keys. Copie la Publishable key, celle qui commence par sb_publishable_. Colle-la dans VITE_SUPABASE_ANON_KEY, puis relance le serveur. La Secret key ne va jamais dans l'application. {isSupabaseConfigured() ? "" : "Sans cette clé, aucune fiche n'est affichée."}
      </p>
    </Panel>
  );
}

export function LoadingState({ label = "Chargement…" }: { label?: string }) {
  return <p className="text-sm text-muted-foreground">{label}</p>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return <p className="text-sm text-destructive">{children}</p>;
}
