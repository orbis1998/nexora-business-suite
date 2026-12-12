import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { transportLabel } from "@nexora/protocol";
import { PageHeader, Panel, fieldClass } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { fetchInbox, fetchRpc, type InboxItem } from "@/lib/nexora/api";
import { composeCustomerReply } from "@/lib/nexora/assistant.functions";
import { useSession } from "@/lib/supabase/session";

export const Route = createFileRoute("/admin/conversations")({ component: ConversationsPage });

const filters = [
  ["all", "Toutes"],
  ["unread", "Non lues"],
  ["open", "En cours"],
  ["pending", "En attente"],
  ["closed", "Terminées"],
  ["transferred", "Transférées"],
  ["ai", "IA"],
  ["human", "Humain"],
  ["needs_human", "Intervention"],
] as const;

type ThreadMessage = {
  id: string;
  direction: string;
  body: string;
  kind: string;
  created_at: string;
  transport_state: string | null;
  media_kind: string | null;
  transcript: string | null;
};

type Thread = {
  conversation: {
    id: string;
    customer_name: string;
    customer_phone: string;
    status: string;
    mode: string;
    needs_human: boolean;
    category: string;
    source: string;
    customer_id: string | null;
  };
  business_name: string | null;
  messages: ThreadMessage[];
  notes: { id: string; body: string; created_at: string }[];
  activity: { id: string; action: string; detail: string; created_at: string }[];
  reservations: { id: string; name: string; on: string; status: string }[];
};

function ConversationsPage() {
  const { access, session } = useSession();
  const [filter, setFilter] = useState<(typeof filters)[number][0]>("all");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<InboxItem[]>([]);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [phone, setPhone] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [replies, setReplies] = useState<{ id: string; title: string; body: string }[]>([]);
  const [replyTitle, setReplyTitle] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function loadList(nextFilter = filter, nextQuery = query, nextOffset = offset) {
    setOffset(nextOffset);
    setItems(await fetchInbox(nextFilter, nextQuery, nextOffset));
  }

  async function openThread(id: string) {
    setSelected(id);
    const next = await fetchRpc<Thread>("admin_conversation", { p_id: id });
    setThread(next);
    setPhone(next.conversation.customer_phone);
  }

  useEffect(() => {
    if (!access?.isAdmin) return;
    void loadList().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible"));
    void fetchRpc<{ id: string; title: string; body: string }[]>("admin_quick_replies", {}).then((rows) => setReplies(rows ?? [])).catch(() => undefined);
  }, [access?.isAdmin]);

  if (!access?.isAdmin) return <Panel><p className="text-sm">Accès réservé à l'administration.</p></Panel>;

  async function sendSandbox() {
    const message = draft;
    try {
      const result = await fetchRpc<{ conversation_id: string; delivered: boolean }>("sandbox_customer_message", {
        p_phone: phone,
        p_body: message,
        p_conversation_id: thread?.conversation.source === "sandbox" ? thread.conversation.id : null,
      });
      if (result.delivered) toast.error("Le bac à sable ne doit pas marquer un message comme livré.");
      const composed = await composeCustomerReply({ data: { accessToken: session?.access_token ?? "", message } });
      if (composed.configured && composed.text && !composed.error) {
        await fetchRpc("sandbox_record_reply", {
          p_conversation_id: result.conversation_id,
          p_reply: `TEST / SANDBOX. ${composed.text} Ce message n'a pas été envoyé sur WhatsApp.`.slice(0, 4000),
        });
      } else if (composed.error) {
        toast.error(composed.error);
      }
      setDraft("");
      await loadList();
      await openThread(result.conversation_id);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Envoi impossible");
    }
  }

  async function act(name: string, args: Record<string, unknown>) {
    if (!selected) return;
    try {
      await fetchRpc(name, args);
      await openThread(selected);
      await loadList();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Action impossible");
    }
  }

  return (
    <div>
      <PageHeader title="Conversations" description="Le bac à sable est un essai interne. Il n'envoie rien sur WhatsApp." />
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <div className="mb-4 flex gap-2 overflow-x-auto">
        {filters.map(([id, label]) => (
          <button key={id} type="button" className={filter === id ? "rounded-md bg-secondary px-3 py-1.5 text-sm" : "rounded-md px-3 py-1.5 text-sm text-muted-foreground"} onClick={() => { setFilter(id); void loadList(id, query, 0); }}>{label}</button>
        ))}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[280px_minmax(0,1fr)_300px]">
        <Panel className="max-h-[70vh] overflow-auto">
          <input className={`${fieldClass} mb-3 w-full`} value={query} aria-label="Rechercher une conversation" placeholder="Rechercher" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void loadList(filter, event.currentTarget.value, 0); }} />
          {items.length === 0 ? <p className="text-sm text-muted-foreground">Aucune conversation.</p> : (
            <ul className="grid gap-2">
              {items.map((item) => (
                <li key={item.id}>
                  <button type="button" className={selected === item.id ? "w-full rounded-md border border-primary bg-secondary p-3 text-left" : "w-full rounded-md border border-border p-3 text-left"} onClick={() => void openThread(item.id)}>
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-medium">{initials(item.customer_name || item.customer_phone)}</span>
                    <span className="mt-2 block font-medium">{item.customer_name || item.customer_phone}</span>
                    <span className="block text-xs text-muted-foreground">{item.customer_phone} · {item.source === "sandbox" ? "TEST / SANDBOX" : "WhatsApp"}</span>
                    <span className="mt-1 block truncate text-sm">{item.last_body || "Sans message"}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{new Date(item.updated_at).toLocaleString("fr-FR")} · {item.mode === "ai" ? "IA" : "Humain"} · {item.unread_count} non lu(s)</span>
                    <span className="block text-xs text-muted-foreground">{item.business_name || "Établissement non identifié"}{item.category ? ` · ${item.category}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="outline" disabled={offset === 0} onClick={() => void loadList(filter, query, Math.max(0, offset - 30))}>Précédents</Button>
            <Button type="button" variant="outline" disabled={items.length < 30} onClick={() => void loadList(filter, query, offset + 30)}>Suivants</Button>
          </div>
        </Panel>
        <div className="grid gap-4">
          <Panel>
            <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">TEST / SANDBOX — ces messages ne sont pas des messages WhatsApp.</p>
            {thread ? (
              <div className="mt-4">
                <h2 className="font-semibold">{thread.conversation.customer_name}</h2>
                <p className="text-sm text-muted-foreground">{thread.conversation.customer_phone} · {thread.business_name || "Aucun établissement associé"} · {thread.conversation.mode === "ai" ? "IA" : "Opérateur"}</p>
                <ul className="mt-4 grid max-h-80 gap-3 overflow-auto">
                  {thread.messages.map((message) => (
                    <li key={message.id} className={message.direction === "out" ? "ml-8 rounded-md bg-secondary p-3" : "mr-8 rounded-md border border-border p-3"}>
                      <p className="text-sm">{message.body}</p>
                      {message.media_kind ? <p className="mt-1 text-xs text-muted-foreground">Pièce : {message.media_kind}</p> : null}
                      {message.transcript ? <p className="mt-1 text-xs text-muted-foreground">Transcription : {message.transcript}</p> : null}
                      <p className="mt-2 text-xs text-muted-foreground">{new Date(message.created_at).toLocaleString("fr-FR")} · {message.direction === "out" ? transportLabel(message.transport_state) : "Reçu dans NEXORA"}</p>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void act("admin_assign_conversation", { p_id: thread.conversation.id })}>Prendre la conversation</Button>
                  <Button variant="outline" onClick={() => void act("admin_set_handling", { p_id: thread.conversation.id, p_mode: "human", p_needs_human: true, p_status: "pending" })}>Passer à un opérateur</Button>
                  <Button variant="outline" onClick={() => void act("admin_set_handling", { p_id: thread.conversation.id, p_mode: "ai", p_needs_human: false, p_status: "open" })}>Rendre à l'IA</Button>
                  <Button variant="outline" onClick={() => void act("admin_set_handling", { p_id: thread.conversation.id, p_mode: thread.conversation.mode, p_needs_human: false, p_status: "closed" })}>Terminer</Button>
                </div>
              </div>
            ) : <p className="mt-4 text-sm text-muted-foreground">Choisissez une conversation, ou envoyez un message de test.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {replies.map((reply) => <button key={reply.id} type="button" className="rounded-md border border-border px-2 py-1 text-xs" onClick={() => setDraft(reply.body)}>{reply.title}</button>)}
            </div>
            <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]" onSubmit={(event) => {
              event.preventDefault();
              void fetchRpc("admin_save_quick_reply", { p_title: replyTitle, p_body: replyBody })
                .then(() => fetchRpc<{ id: string; title: string; body: string }[]>("admin_quick_replies", {}))
                .then((rows) => {
                  setReplies(rows ?? []);
                  setReplyTitle("");
                  setReplyBody("");
                })
                .catch((caught: unknown) => toast.error(caught instanceof Error ? caught.message : "Réponse impossible"));
            }}>
              <input className={fieldClass} value={replyTitle} placeholder="Titre de la réponse" onChange={(event) => setReplyTitle(event.target.value)} />
              <input className={fieldClass} value={replyBody} placeholder="Texte inséré dans le message de test" onChange={(event) => setReplyBody(event.target.value)} />
              <Button type="submit" variant="outline">Enregistrer</Button>
            </form>
            <form className="mt-4 grid gap-3" onSubmit={(event) => { event.preventDefault(); void sendSandbox(); }}>
              <label className="grid gap-1 text-sm">Numéro du client test
                <input className={fieldClass} value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" />
              </label>
              <label className="grid gap-1 text-sm">Message de test
                <textarea className={fieldClass} rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} />
              </label>
              <Button type="submit">Enregistrer dans le bac à sable</Button>
            </form>
          </Panel>
        </div>
        <div className="grid content-start gap-4">
          {thread ? (
            <>
              <Panel>
                <h3 className="font-semibold">Client</h3>
                <p className="mt-2 text-sm">{thread.conversation.customer_name}</p>
                <p className="text-sm text-muted-foreground">{thread.conversation.customer_phone}</p>
                <p className="mt-3 text-sm text-muted-foreground">{thread.business_name || "Aucun établissement associé"}{thread.conversation.category ? ` · ${thread.conversation.category}` : ""}</p>
                <h3 className="mt-5 font-semibold">Note interne</h3>
                <form className="mt-3 grid gap-2" onSubmit={(event) => { event.preventDefault(); void act("admin_add_note", { p_id: thread.conversation.id, p_body: note }).then(() => setNote("")); }}>
                  <textarea className={fieldClass} rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
                  <Button type="submit" variant="outline">Ajouter la note</Button>
                </form>
                <ul className="mt-3 grid gap-2 text-sm">{thread.notes.map((item) => <li key={item.id}>{item.body}</li>)}</ul>
              </Panel>
              <Panel>
                <h3 className="font-semibold">Réservations liées</h3>
                {thread.reservations.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Aucune réservation au nom de ce client pour l'établissement associé.</p> : (
                  <ul className="mt-2 text-sm">{thread.reservations.map((item) => <li key={item.id}>{item.on} · {item.status}</li>)}</ul>
                )}
                <h3 className="mt-4 font-semibold">Journal</h3>
                <ul className="mt-2 text-sm text-muted-foreground">{thread.activity.map((item) => <li key={item.id}>{item.action} · {item.detail}</li>)}</ul>
              </Panel>
            </>
          ) : (
            <Panel>
              <h3 className="font-semibold">Contexte</h3>
              <p className="mt-2 text-sm text-muted-foreground">Le client, l'établissement et les notes apparaissent ici lorsqu'une conversation est ouverte.</p>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function initials(value: string) {
  const parts = value.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0] ?? "").join("").toUpperCase() || "?";
}
