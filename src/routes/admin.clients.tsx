import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchRpc } from "@/lib/nexora/api";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/clients")({ component: ClientsPage });

type Customer = {
  id: string;
  display_name: string;
  phone: string;
  blocked: boolean;
  blocked_reason: string;
  conversations: number;
};

function ClientsPage() {
  const { access } = useSession();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setCustomers(await fetchRpc<Customer[]>("admin_list_customers", {}) ?? []);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <Panel><p className="text-sm">Accès réservé à l'administration.</p></Panel>;

  async function block(customer: Customer) {
    try {
      await fetchRpc("admin_block_customer", {
        p_customer_id: customer.id,
        p_blocked: !customer.blocked,
        p_reason: customer.blocked ? "" : "Signalé par l'administration",
      });
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Action impossible");
    }
  }

  return (
    <div>
      <PageHeader title="Clients" description="Fiches créées par le bac à sable ou, plus tard, par le numéro central." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <Panel className="overflow-x-auto">
        {customers.length === 0 ? <p className="text-sm text-muted-foreground">Aucun client enregistré.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Nom", "Numéro", "Conversations", "État", "Action"].map((header) => (
                  <th key={header} className="py-2 pr-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id} className="border-t border-border hover:bg-muted/40">
                  <td className="py-3 pr-3">{customer.display_name}</td>
                  <td className="py-3 pr-3">{customer.phone}</td>
                  <td className="py-3 pr-3">{customer.conversations}</td>
                  <td className="py-3 pr-3">{customer.blocked ? `Bloqué · ${customer.blocked_reason}` : "Actif"}</td>
                  <td className="py-3 pr-3"><Button variant="outline" onClick={() => void block(customer)}>{customer.blocked ? "Débloquer" : "Bloquer"}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
