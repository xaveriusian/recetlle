import { inferCategoryFromMerchant, type TransactionType } from '@recettle/shared';
import type { TransactionDraft } from '../components/TransactionForm';
import { toWibInputString } from './format';

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  januari: '01',
  january: '01',
  feb: '02',
  februari: '02',
  february: '02',
  mar: '03',
  maret: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  mei: '05',
  jun: '06',
  juni: '06',
  june: '06',
  jul: '07',
  juli: '07',
  july: '07',
  aug: '08',
  agu: '08',
  ags: '08',
  agustus: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  okt: '10',
  oktober: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  des: '12',
  desember: '12',
  december: '12',
};

/**
 * Parses IDR amounts handling dot/comma ambiguity:
 * - "Rp 50.000" -> 50000
 * - "Rp 1.250.000,00" -> 1250000
 * - "50,000.00" -> 50000
 * - "50,000" -> 50000
 */
export function parseAmbiguousIdr(raw: string): number | null {
  const match = raw.match(/(?:rp|idr)?\.?\s*([\d.,]+)/i);
  if (!match?.[1]) {
    return null;
  }

  let token = match[1].replace(/[.,]+$/, '');
  if (!token) {
    return null;
  }

  if (/,\d{2}$/.test(token)) {
    // 50.000,00 or 1.250.000,00 -> strip decimal ,00
    token = token.replace(/,\d{2}$/, '').replace(/[.,]/g, '');
  } else if (/\.\d{2}$/.test(token)) {
    // 50,000.00 or 50000.00 -> strip decimal .00
    token = token.replace(/\.\d{2}$/, '').replace(/[.,]/g, '');
  } else {
    // 50.000 or 50,000 -> strip thousand separators
    token = token.replace(/[.,]/g, '');
  }

  if (!/^\d+$/.test(token)) {
    return null;
  }

  return Number.parseInt(token, 10);
}

function findLabeledAmount(lines: string[], labels: string[]): number | null {
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (labels.some((l) => lower.includes(l))) {
      const parsed = parseAmbiguousIdr(line);
      if (parsed !== null) {
        return parsed;
      }
    }
  }
  return null;
}

function findLabeledText(lines: string[], labels: string[]): string | null {
  for (const line of lines) {
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = line.match(new RegExp(`^${escaped}\\s*[:\\-]?\\s+(.+)$`, 'i'));
      if (m?.[1]?.trim()) {
        return m[1].trim();
      }
    }
  }
  return null;
}

function inferType(text: string): TransactionType {
  const lower = text.toLowerCase();
  if (lower.includes('qris')) return 'qris';
  if (
    lower.includes('top up') ||
    lower.includes('top-up') ||
    lower.includes('topup') ||
    lower.includes('isi saldo')
  ) {
    return 'topup';
  }
  if (lower.includes('transfer') || lower.includes('bi-fast')) return 'transfer';
  if (lower.includes('refund')) return 'refund';
  if (lower.includes('pembayaran') || lower.includes('virtual account')) {
    return 'payment';
  }
  return 'expense';
}

function inferSourceAccount(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes('gopay')) return 'GoPay';
  if (lower.includes('ovo')) return 'OVO';
  if (lower.includes('dana')) return 'DANA';
  if (lower.includes('shopeepay')) return 'ShopeePay';
  if (lower.includes('mandiri')) return 'Mandiri';
  if (lower.includes('bri')) return 'BRI';
  if (lower.includes('bni')) return 'BNI';
  return 'BCA';
}

function extractWibInputDate(text: string): string {
  const iso = text.match(
    /(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}):(\d{2}))?/,
  );
  if (iso) {
    const [, y, m, d, hh = '00', mm = '00'] = iso;
    return `${y}-${m}-${d}T${hh.padStart(2, '0')}:${mm}`;
  }

  const dmy = text.match(
    /(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/,
  );
  if (dmy) {
    const [, d, m, y, hh = '00', mm = '00'] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}`;
  }

  const mon = text.match(
    /(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/,
  );
  if (mon) {
    const [, d, mWord, y, hh = '00', mm = '00'] = mon;
    const m = MONTH_MAP[mWord.toLowerCase()];
    if (m) {
      return `${y}-${m}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm}`;
    }
  }

  return toWibInputString(new Date());
}

/**
 * Extracts candidate transaction fields from raw Tesseract OCR output
 * for user review in an editable confirmation form.
 */
export function parseOcrReceiptText(rawText: string): Partial<TransactionDraft> {
  const lines = rawText
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const fee =
    findLabeledAmount(lines, ['biaya admin', 'biaya layanan', 'biaya', 'admin', 'fee']) ??
    0;

  let totalAmount = findLabeledAmount(lines, [
    'total pembayaran',
    'total bayar',
    'total transaksi',
    'total',
  ]);
  let amount = findLabeledAmount(lines, [
    'nominal',
    'jumlah',
    'subtotal',
    'nilai transaksi',
    'amount',
  ]);

  if (totalAmount === null && amount === null) {
    const candidates = lines
      .filter((l) => /(?:rp|idr)/i.test(l))
      .map((l) => parseAmbiguousIdr(l))
      .filter((n): n is number => n !== null && n > 0);
    if (candidates.length > 0) {
      totalAmount = Math.max(...candidates);
    }
  }

  if (amount === null && totalAmount !== null) {
    amount = Math.max(0, totalAmount - fee);
  } else if (totalAmount === null && amount !== null) {
    totalAmount = amount + fee;
  }

  const merchant =
    findLabeledText(lines, [
      'nama merchant',
      'merchant',
      'penerima',
      'kepada',
      'tujuan',
      'penyedia jasa',
    ]) ?? '';

  const referenceNo =
    findLabeledText(lines, [
      'no. referensi',
      'nomor referensi',
      'no referensi',
      'reference no',
      'id transaksi',
      'kode referensi',
      'ref',
    ]) ?? '';

  const transactionType = inferType(rawText);
  const sourceAccount = inferSourceAccount(rawText);

  return {
    amount: amount ?? undefined,
    fee,
    totalAmount: totalAmount ?? undefined,
    merchant,
    category: inferCategoryFromMerchant(merchant || rawText, transactionType),
    transactionType,
    sourceAccount,
    referenceNo,
    occurredAtWib: extractWibInputDate(rawText),
  };
}
