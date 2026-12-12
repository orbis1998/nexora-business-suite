/** Contract for the single central OpenWA 5.15.1 session. This implementation does not open a socket. */

export const OPENWA_ENGINE = "openwa-5.15.1" as const;

export type ProviderHealth = {
  engine: typeof OPENWA_ENGINE;
  connected: false;
  label: "Non connecté" | "En attente de configuration";
  qr: null;
};

export type InboundEnvelope = {
  messageId: string;
  from: string;
  body: string;
};

export type SendRefusal = {
  accepted: false;
  delivered: false;
  reason: string;
};

export interface WhatsappProvider {
  health(): ProviderHealth;
  acceptInbound(event: InboundEnvelope): SendRefusal;
  sendText(to: string, body: string): SendRefusal;
}

const REFUSAL = "Le connecteur OpenWA n'est pas démarré. Aucun message n'est transmis.";

export function pendingWhatsappProvider(configured: boolean): WhatsappProvider {
  const health: ProviderHealth = {
    engine: OPENWA_ENGINE,
    connected: false,
    label: configured ? "Non connecté" : "En attente de configuration",
    qr: null,
  };
  return {
    health: () => health,
    acceptInbound: () => ({ accepted: false, delivered: false, reason: REFUSAL }),
    sendText: () => ({ accepted: false, delivered: false, reason: REFUSAL }),
  };
}
