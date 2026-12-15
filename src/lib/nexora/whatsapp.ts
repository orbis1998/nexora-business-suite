const messages = {
  client: "Bonjour NEXORA, je souhaite découvrir les établissements disponibles.",
  pro: "Bonjour NEXORA, je souhaite référencer mon établissement.",
  demo: "Bonjour NEXORA, je souhaite tester votre assistant.",
} as const;

export type WhatsappIntent = keyof typeof messages;

export function nexoraWhatsappUrl(intent: WhatsappIntent) {
  const digits = String(import.meta.env.VITE_NEXORA_WHATSAPP_NUMBER ?? "").replace(/\D/g, "");
  if (!/^[0-9]{8,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(messages[intent])}`;
}

export function establishmentWhatsappUrl(phone: string, establishmentName: string) {
  const digits = phone.replace(/\D/g, "");
  if (!/^[0-9]{8,15}$/.test(digits)) return null;
  const message = `Bonjour ${establishmentName}, je vous contacte depuis NEXORA.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
