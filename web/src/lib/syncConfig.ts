/**
 * Base URL for the standalone `recettle-sync-api` OAuth & Gmail sync backend.
 */
export const SYNC_API_BASE_URL =
  import.meta.env.VITE_SYNC_API_URL || 'http://localhost:3000';
