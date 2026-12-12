/** One OpenWA process carries one WhatsApp number. Session files stay on the private volume. */

const SESSION_ID = /^nx[a-z0-9]{16,40}$/;

export function assertOneSession(sessionIds: readonly string[]): string {
  if (sessionIds.length !== 1) {
    throw new Error("Un processus OpenWA porte une seule session");
  }
  const sessionId = sessionIds[0];
  if (!sessionId || !SESSION_ID.test(sessionId)) {
    throw new Error("Identifiant de session invalide");
  }
  return sessionId;
}

export function sessionDataFile(sessionId: string): string {
  return `${assertOneSession([sessionId])}.data.json`;
}

export function assertSameBusiness(actorBusinessId: string, resourceBusinessId: string): void {
  if (!actorBusinessId || actorBusinessId !== resourceBusinessId) {
    throw new Error("Accès refusé");
  }
}
