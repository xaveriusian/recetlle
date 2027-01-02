/**
 * Base URL for the standalone `recettle-sync-api` OAuth & Gmail sync backend.
 * Always normalized to include a protocol (`https://`) and have no trailing slash.
 */
function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://recettle-production-c38a7ad7.up.railway.app';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const SYNC_API_BASE_URL = normalizeApiBaseUrl(
  import.meta.env.VITE_SYNC_API_URL || 'https://recettle-production-c38a7ad7.up.railway.app',
);
