/** Accept OpenWA data URLs that include codecs=opus before ;base64,. */
export function normalizeAudioDataUrl(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const match = /^data:(audio\/[a-z0-9.+-]+)(?:;[^,;]+)*;base64,([A-Za-z0-9+/]+=*)$/i.exec(raw);
  if (!match?.[1] || !match[2]) return "";
  return `data:${match[1].toLowerCase()};base64,${match[2]}`;
}
