/**
 * IBXpress – compte à rebours d'un coupon de live (web).
 * PUR : testable sans navigateur.
 */
export function remainingLabel(expiresAt: string | null | undefined, nowMs = Date.now()): string | null {
  if (!expiresAt) return null;

  const diff = new Date(expiresAt).getTime() - nowMs;
  if (!Number.isFinite(diff)) return null;
  if (diff <= 0) return "expiré";

  const totalSeconds = Math.floor(diff / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function isExpired(expiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const value = new Date(expiresAt).getTime();
  return Number.isFinite(value) && value <= nowMs;
}
