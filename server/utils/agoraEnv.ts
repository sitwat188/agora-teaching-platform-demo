/** True if value is missing or still the README placeholder. */
export function isPlaceholderAppId(v: string | undefined): boolean {
  if (!v?.trim()) return true;
  return v.trim().toLowerCase() === "your_app_id_here";
}

/** Real certificate from Agora Console (not placeholder / empty). */
export function hasUsableAppCertificate(v: string | undefined): boolean {
  if (!v?.trim()) return false;
  return v.trim().toLowerCase() !== "your_app_certificate_here";
}
