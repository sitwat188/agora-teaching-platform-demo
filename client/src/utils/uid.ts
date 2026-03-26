/**
 * Generates a random positive 32-bit uid for Agora RTC.
 *
 * Why random: Agora requires the UID to be unique within a channel.
 * A deterministic UID (name-based) can cause UID_CONFLICT if two users pick
 * the same name/role or one user opens multiple tabs with the same identity.
 */
export function createAgoraUid(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const n = (buf[0] ?? 0) >>> 0;
  return (n % 2147483646) + 1;
}
