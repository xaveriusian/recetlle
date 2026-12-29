import { createHash } from 'node:crypto';
import { parseWibToUtcDate, type TransactionType } from '@recettle/shared';

export interface ParsedBcaTransaction {
  amount: number;
  fee: number;
  totalAmount: number;
  merchant: string;
  category: string;
  transactionType: TransactionType;
  sourceAccount: string;
  referenceNo: string | null;
  occurredAt: Date;
}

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
 * Strips HTML tags and normalizes whitespace into clean line-oriented text.
 */
export function stripHtml(htmlOrText: string): string {
  const withoutBlocks = htmlOrText
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');

  const withLineBreaks = withoutBlocks
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ');

  const noTags = withLineBreaks.replace(/<[^>]+>/g, ' ');

  const decoded = noTags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'");

  return decoded
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Parses an IDR currency string (e.g. "Rp 1.250.000,00", "IDR 50.000") into integer IDR.
 */
export function parseIdrInteger(raw: string): number | null {
  const cleaned = raw.replace(/^(?:rp|idr)\.?\s*/i, '').trim();
  const numMatch = cleaned.match(/[\d.,]+/);
  if (!numMatch) {
    return null;
  }

  let token = numMatch[0];

  // Indonesian format: 1.250.000,00 or 50.000,00 -> strip decimal comma part
  if (/,\d{1,2}$/.test(token)) {
    token = token.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '');
  } else if (/\.\d{2}$/.test(token) && token.includes(',')) {
    // US-style 1,250,000.00 -> strip .00 decimal
    token = token.replace(/\.\d{2}$/, '').replace(/,/g, '');
  } else {
    token = token.replace(/[.,]/g, '');
  }

  if (!/^\d+$/.test(token)) {
    return null;
  }

  return Number.parseInt(token, 10);
}

/**
 * Parses common BCA WIB timestamp formats into a UTC `Date`.
 */
export function parseBcaWibTimestamp(raw: string): Date | null {
  const cleaned = raw.replace(/\s+WIB$/i, '').trim();

  // YYYY-MM-DD HH:mm[:ss]
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(cleaned)) {
    return parseWibToUtcDate(cleaned);
  }

  // DD/MM/YYYY HH:mm[:ss] or DD-MM-YYYY HH:mm[:ss]
  const dmyMatch = cleaned.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (dmyMatch) {
    const [, day, month, year, hour = '00', minute = '00', second = '00'] = dmyMatch;
    const isoWib = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')} ${hour.padStart(2, '0')}:${minute}:${second}`;
    return parseWibToUtcDate(isoWib);
  }

  // DD Mon YYYY HH:mm[:ss] (Indonesian or English month names)
  const monMatch = cleaned.match(
    /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (monMatch) {
    const [, day, monWord, year, hour = '00', minute = '00', second = '00'] = monMatch;
    const month = MONTH_MAP[monWord.toLowerCase()];
    if (!month) {
      return null;
    }
    const isoWib = `${year}-${month}-${day.padStart(2, '0')} ${hour.padStart(2, '0')}:${minute}:${second}`;
    return parseWibToUtcDate(isoWib);
  }

  return null;
}

function extractField(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^${escaped}\\s*[:\\-]\\s*(.+)$`, 'im');
    const match = text.match(regex);
    if (match?.[1]) {
      const value = match[1].trim();
      if (value && value !== '-') {
        return value;
      }
    }
  }
  return null;
}

function inferTransactionType(subject: string, text: string): TransactionType {
  const combined = `${subject}\n${text}`.toLowerCase();

  if (combined.includes('qris')) {
    return 'qris';
  }
  if (
    combined.includes('top up') ||
    combined.includes('top-up') ||
    combined.includes('topup') ||
    combined.includes('isi ulang')
  ) {
    return 'topup';
  }
  if (
    combined.includes('transfer') ||
    combined.includes('bi-fast') ||
    combined.includes('bifast')
  ) {
    return 'transfer';
  }
  if (combined.includes('refund') || combined.includes('pengembalian')) {
    return 'refund';
  }
  if (combined.includes('dana masuk') || combined.includes('kredit')) {
    return 'income';
  }
  if (
    combined.includes('pembayaran') ||
    combined.includes('virtual account') ||
    combined.includes('tagihan')
  ) {
    return 'payment';
  }
  return 'expense';
}

function inferCategory(transactionType: TransactionType): string {
  switch (transactionType) {
    case 'transfer':
      return 'Transfer';
    case 'topup':
      return 'Top-Up';
    case 'income':
      return 'Income';
    case 'refund':
      return 'Refund';
    default:
      return 'Uncategorized';
  }
}

/**
 * Parses a BCA notification email (`bca@bca.co.id`) into a structured transaction,
 * or returns `null` if the email is not a recognized transaction alert.
 */
export function parseBcaEmail(
  subject: string,
  htmlOrText: string,
): ParsedBcaTransaction | null {
  const text = stripHtml(htmlOrText);
  if (!text) {
    return null;
  }

  const amountRaw = extractField(text, [
    'Nominal Transaksi',
    'Jumlah Transaksi',
    'Jumlah Transfer',
    'Nominal Transfer',
    'Nilai Transaksi',
    'Nominal',
    'Jumlah',
    'Amount',
  ]);
  const amount = amountRaw ? parseIdrInteger(amountRaw) : null;
  if (amount === null || amount < 0) {
    return null;
  }

  const feeRaw = extractField(text, [
    'Biaya Admin',
    'Biaya Transaksi',
    'Biaya',
    'Fee',
  ]);
  const fee = (feeRaw ? parseIdrInteger(feeRaw) : null) ?? 0;

  const totalRaw = extractField(text, [
    'Total Pembayaran',
    'Total Transaksi',
    'Total Debet',
    'Total',
    'Total Amount',
  ]);
  const totalAmount = (totalRaw ? parseIdrInteger(totalRaw) : null) ?? amount + fee;

  const dateRaw = extractField(text, [
    'Tanggal Transaksi',
    'Waktu Transaksi',
    'Tanggal & Waktu',
    'Tanggal',
    'Date',
  ]);
  const occurredAt = dateRaw ? parseBcaWibTimestamp(dateRaw) : null;
  if (!occurredAt) {
    return null;
  }

  const transactionType = inferTransactionType(subject, text);

  const merchant =
    extractField(text, [
      'Nama Merchant',
      'Merchant',
      'Nama Penerima',
      'Penerima',
      'Kepada',
      'Ke Rekening',
      'Rekening Tujuan',
      'Tujuan',
      'Penyedia Jasa',
      'Produk',
      'Beneficiary',
    ]) ?? 'BCA Transaction';

  const sourceAccount =
    extractField(text, [
      'Sumber Dana',
      'Dari Rekening',
      'Rekening Sumber',
      'Nomor Kartu',
      'Kartu',
      'Source Account',
    ]) ?? 'BCA';

  const referenceNo = extractField(text, [
    'No. Referensi',
    'Nomor Referensi',
    'No Referensi',
    'Reference No',
    'Ref',
  ]);

  return {
    amount,
    fee,
    totalAmount,
    merchant: merchant.slice(0, 200),
    category: inferCategory(transactionType),
    transactionType,
    sourceAccount: sourceAccount.slice(0, 100),
    referenceNo: referenceNo ? referenceNo.slice(0, 200) : null,
    occurredAt,
  };
}

/**
 * Computes a deterministic Firestore document ID for deduplication:
 * uses `referenceNo` when present, otherwise hashes `occurredAt + totalAmount + merchant`.
 */
export function computeTransactionDocId(parsed: ParsedBcaTransaction): string {
  if (parsed.referenceNo) {
    const sanitized = parsed.referenceNo.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (sanitized.length > 0 && sanitized.length <= 100) {
      return `ref_${sanitized}`;
    }
    const refHash = createHash('sha256')
      .update(parsed.referenceNo)
      .digest('hex')
      .slice(0, 32);
    return `ref_${refHash}`;
  }

  const fingerprint = `${parsed.occurredAt.getTime()}|${parsed.totalAmount}|${parsed.merchant.toLowerCase().trim()}`;
  const hash = createHash('sha256').update(fingerprint).digest('hex').slice(0, 32);
  return `hash_${hash}`;
}
