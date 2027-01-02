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
 * Distinguishes banks/wallets synced via Gmail without breaking legacy BCA rows
 * whose `sourceAccount` only holds a masked account number (e.g. `2760xxxx55`).
 */
export function formatSourceTag(
  source: 'gmail' | 'ocr' | 'manual',
  sourceAccount?: string | null,
  txId?: string | null,
): string {
  if (source === 'ocr') return 'OCR';
  if (source === 'manual') return 'Manual';

  const id = (txId || '').toLowerCase();
  if (id.startsWith('ref_bsi_')) return 'BSI';
  if (id.startsWith('ref_wondr_')) return 'WONDR';
  if (id.startsWith('ref_mandiri_')) return 'Mandiri';
  if (id.startsWith('ref_bri_')) return 'BRI';
  if (id.startsWith('ref_gopay_')) return 'GoPay';
  if (id.startsWith('ref_grab_')) return 'Grab';
  if (id.startsWith('ref_ovo_')) return 'OVO';
  if (id.startsWith('ref_shopeepay_')) return 'ShopeePay';
  if (id.startsWith('ref_qris_')) return 'QRIS';
  if (id.startsWith('ref_bca_')) return 'BCA';

  const rawAcct = (sourceAccount || '').trim();
  const acct = rawAcct.toLowerCase();
  if (acct.includes('bsi') || acct.includes('byond') || acct.includes('bankbsi')) return 'BSI';
  if (acct.includes('wondr') || acct.includes('bni') || acct.includes('taplus')) return 'WONDR';
  if (acct.includes('mandiri') || acct.includes('livin')) return 'Mandiri';
  if (acct.includes('bri') || acct.includes('brimo') || acct.includes('britama') || acct.includes('simpedes')) return 'BRI';
  if (acct.includes('gopay') || acct.includes('gojek')) return 'GoPay';
  if (acct.includes('grab')) return 'Grab';
  if (acct.includes('ovo')) return 'OVO';
  if (acct.includes('shopee')) return 'ShopeePay';
  if (acct.includes('qris')) return 'QRIS';
  if (acct.includes('bca') || acct.includes('tahapan') || acct.includes('mybca')) return 'BCA';

  // Legacy BCA Gmail imports stored bare masked account numbers (e.g. "2760xxxx55").
  if (/^\d{2,}[x*]+\d+$/i.test(rawAcct)) return 'BCA';
  if (rawAcct) return rawAcct;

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
