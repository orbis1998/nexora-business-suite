/** Shown when no OpenWA socket is attached. A database status may still say connected later. */

export type CentralLineStatus = {
  connected: false;
  label: "Non connecté" | "En attente de configuration";
};

export function centralLineStatus(configured: boolean): CentralLineStatus {
  return { connected: false, label: configured ? "Non connecté" : "En attente de configuration" };
}

export function transportLabel(state: string | null | undefined): string {
  if (state === "accepted") return "Accepté par le transporteur";
  if (state === "sent") return "Envoyé";
  if (state === "delivered") return "Livré";
  if (state === "read") return "Lu";
  return "Non transmis";
}
