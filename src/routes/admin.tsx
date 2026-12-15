import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppShell } from "@/components/nexora/app-shell";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Administration — NEXORA" }] }),
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
