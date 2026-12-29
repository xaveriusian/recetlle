import { parseWibToUtcDate } from '@recettle/shared';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Formats an integer IDR amount (e.g. `50000` -> `"Rp 50.000"`).
 */
export function formatIdr(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

/**
 * Formats a digit string with 3-digit dot separators (e.g. `"10000000"` -> `"10.000.000"`).
 */
export function formatThousandDots(rawDigits: string): string {
  const digits = rawDigits.replace(/\D/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Formats a UTC Date in WIB (Asia/Jakarta, UTC+7) for display using English (en-GB).
 */
export function formatWibDateTime(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Formats only the time (HH:mm) in WIB (Asia/Jakarta, UTC+7) for compact rows.
 */
export function formatWibTime(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Converts a UTC `Date` into a `YYYY-MM-DDTHH:mm` string in WIB (UTC+7)
 * suitable for `<input type="datetime-local" />`.
 */
export function toWibInputString(date: Date): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(
    wib.getUTCDate(),
  )}T${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
}

/**
 * Parses a WIB `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DD HH:mm:ss`) string to a UTC `Date`.
 */
export function fromWibInputString(wibValue: string): Date {
  return parseWibToUtcDate(wibValue);
}

/**
 * Returns YYYY-MM-DD in WIB for day/month comparisons.
 */
export function getWibDateKey(date: Date): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(
    wib.getUTCDate(),
  )}`;
}
