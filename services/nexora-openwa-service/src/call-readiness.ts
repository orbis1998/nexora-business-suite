/** Shared call-stack readiness — no PII, no secrets. Updated by the voice assistant. */

export type CallReadinessSnapshot = {
  listenersReady: boolean;
  capsControl: boolean | null;
  capsAudio: boolean | null;
  licenseStatus: string | null;
  licenseCalls: boolean | null;
  pageProvider: boolean | null;
  pageHost: boolean | null;
  rtc: boolean | null;
  getUserMedia: boolean | null;
  activeCall: boolean;
  lastError: string | null;
  lastEventAt: string | null;
  openaiConfigured: boolean | null;
};

const snapshot: CallReadinessSnapshot = {
  listenersReady: false,
  capsControl: null,
  capsAudio: null,
  licenseStatus: null,
  licenseCalls: null,
  pageProvider: null,
  pageHost: null,
  rtc: null,
  getUserMedia: null,
  activeCall: false,
  lastError: null,
  lastEventAt: null,
  openaiConfigured: null,
};

export function getCallReadiness(): CallReadinessSnapshot {
  return { ...snapshot };
}

export function patchCallReadiness(patch: Partial<CallReadinessSnapshot>) {
  Object.assign(snapshot, patch);
  if (patch.lastError !== undefined || patch.activeCall !== undefined || patch.listenersReady) {
    snapshot.lastEventAt = new Date().toISOString();
  }
}
