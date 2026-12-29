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

/**
 * Formats a compact display tag for a transaction source + account.
 * Distinguishes banks/wallets synced via Gmail instead of hardcoding "BCA".
 */
export function formatSourceTag(
  source: 'gmail' | 'ocr' | 'manual',
  sourceAccount?: string | null,
): string {
  if (source === 'ocr') return 'OCR';
  if (source === 'manual') return 'Manual';
  const acct = (sourceAccount || '').toLowerCase();
  if (acct.includes('wondr') || acct.includes('bni')) return 'WONDR';
  if (acct.includes('mandiri') || acct.includes('livin')) return 'Mandiri';
  if (acct.includes('bri') || acct.includes('brimo')) return 'BRI';
  if (acct.includes('gopay')) return 'GoPay';
  if (acct.includes('ovo')) return 'OVO';
  if (acct.includes('shopee')) return 'ShopeePay';
  if (acct.includes('qris')) return 'QRIS';
  if (acct.includes('bca')) return 'BCA';
  return 'Gmail';
}

/**
 * Computes days remaining until the next payday (1–31) in WIB (Asia/Jakarta).
 * Clamps paydayDate to the target month's length and always returns >= 1.
 */
export function getDaysUntilPayday(now: Date, paydayDate: number): number {
  const clampedDay = Math.max(1, Math.min(31, Math.round(paydayDate)));
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth();
  const d = wib.getUTCDate();

  const daysInThisMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const thisMonthPayday = Math.min(clampedDay, daysInThisMonth);

  if (d < thisMonthPayday) {
    return thisMonthPayday - d;
  }

  const nextMonth = m + 1;
  const nextYear = nextMonth > 11 ? y + 1 : y;
  const nm = nextMonth % 12;
  const daysInNextMonth = new Date(Date.UTC(nextYear, nm + 1, 0)).getUTCDate();
  const nextPayday = Math.min(clampedDay, daysInNextMonth);

  const todayUtc = Date.UTC(y, m, d);
  const targetUtc = Date.UTC(nextYear, nm, nextPayday);
  return Math.max(1, Math.round((targetUtc - todayUtc) / (24 * 60 * 60 * 1000)));
}
