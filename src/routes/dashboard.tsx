import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppShell } from "@/components/nexora/app-shell";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Mon établissement — NEXORA" },
      { name: "description", content: "Gestion de l'établissement sur NEXORA." },
    ],
  }),
  component: Shell,
});

function Shell() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
