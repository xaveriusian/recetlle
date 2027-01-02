/**
 * Structural Firestore Timestamp interface compatible with both
 * `firebase-admin/firestore` and `firebase/firestore` `Timestamp` classes.
 */
export interface FirestoreTimestamp {
  readonly seconds: number;
  readonly nanoseconds: number;
  toDate(): Date;
  toMillis(): number;
}

export const TRANSACTION_SOURCES = ['gmail', 'ocr', 'manual'] as const;
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number];

export const TRANSACTION_TYPES = [
  'qris',
  'transfer',
  'topup',
  'payment',
  'expense',
  'income',
  'refund',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/**
 * Firestore document schema for `/users/{userId}/transactions/{txId}`.
 *
 * Monetary fields (`amount`, `fee`, `totalAmount`) are stored as integer IDR.
 * `occurredAt` is stored as a UTC Firestore Timestamp parsed from WIB (UTC+7).
 */
export interface Transaction<TTimestamp = FirestoreTimestamp> {
  /** Base transaction amount in integer IDR (>= 0). */
  amount: number;
  /** Transaction/admin fee in integer IDR (>= 0). */
  fee: number;
  /** Total amount in integer IDR (amount + fee, >= 0). */
  totalAmount: number;
  /** Merchant, payee, or counterparty name. */
  merchant: string;
  /** Transaction category (e.g., "Food & Beverage", "Transport"). */
  category: string;
  /** Classification of the transaction. */
  transactionType: TransactionType;
  /** Origin of the transaction record. */
  source: TransactionSource;
  /** Account, bank, or e-wallet used (e.g., "BCA", "GoPay", "Cash"). */
  sourceAccount: string;
  /** Bank/e-wallet/receipt reference number, or null if unavailable. */
  referenceNo: string | null;
  /** Optional user-entered note explaining the transaction purpose. */
  note?: string | null;
  /** UTC Timestamp of when the transaction occurred (parsed from WIB). */
  occurredAt: TTimestamp;
  /** UTC Timestamp when this document was created. */
  createdAt: TTimestamp;
  /** UTC Timestamp when this document was last updated. */
  updatedAt: TTimestamp;
}

/**
 * Transaction document hydrated with its Firestore document ID.
 */
export interface TransactionWithId<TTimestamp = FirestoreTimestamp>
  extends Transaction<TTimestamp> {
  id: string;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Parses a WIB (Asia/Jakarta, UTC+7) date/time string into a UTC `Date`.
 *
 * - If `wibInput` already contains an explicit timezone offset (`Z`, `+HH:MM`, `-HH:MM`),
 *   it is parsed directly as an instant in time.
 * - Otherwise, `wibInput` is interpreted as wall-clock WIB (UTC+7) and shifted to UTC.
 */
export function parseWibToUtcDate(wibInput: string): Date {
  const trimmed = wibInput.trim();
  if (!trimmed) {
    throw new Error('WIB timestamp string cannot be empty.');
  }

  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (hasTimezone) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid timestamp: "${wibInput}"`);
    }
    return parsed;
  }

  const match = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/,
  );
  if (!match) {
    throw new Error(`Invalid WIB timestamp format: "${wibInput}"`);
  }

  const [, year, month, day, hour = '00', minute = '00', second = '00', ms = '0'] =
    match;
  const utcMsIfUtc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(ms.padEnd(3, '0')),
  );

  return new Date(utcMsIfUtc - WIB_OFFSET_MS);
}

const CATEGORY_KEYWORD_RULES: ReadonlyArray<{
  category: string;
  keywords: readonly string[];
}> = [
  {
    category: 'Shopping',
    keywords: [
      'shopee',
      'tokopedia',
      'lazada',
      'blibli',
      'tiktok shop',
      'zalora',
      'uniqlo',
      'miniso',
      'indomaret',
      'alfamart',
      'alfamidi',
      'superindo',
      'familymart',
      'lawson',
      'circle k',
      'hypermart',
      'transmart',
      'ranch market',
      'hero',
    ],
  },
  {
    category: 'Transport',
    keywords: [
      'gojek',
      'goride',
      'gocar',
      'grab',
      'grabride',
      'grabcar',
      'maxim',
      'bluebird',
      'mrt',
      'lrt',
      'transjakarta',
      'krl',
      'kai',
      'whoosh',
      'pertamina',
      'shell',
      'bp ',
      'vivo',
      'parkir',
      'toll',
      'etoll',
      'flazz',
      'bensin',
    ],
  },
  {
    category: 'Bills',
    keywords: [
      'pln',
      'listrik',
      'telkomsel',
      'indosat',
      'xl ',
      'tri ',
      'smartfren',
      'by.u',
      'pdam',
      'bpjs',
      'indihome',
      'biznet',
      'first media',
      'myrepublic',
      'pajak',
      'wifi',
    ],
  },
  {
    category: 'Food & Beverage',
    keywords: [
      'warteg',
      'warung',
      'nasi',
      'makan',
      'kopi',
      'coffee',
      'starbucks',
      'kenangan',
      'janji jiwa',
      'fore',
      'tuku',
      'point coffee',
      'mixue',
      'mcd',
      'kfc',
      'hokben',
      'solaria',
      'richeese',
      'bakmi',
      'soto',
      'padang',
      'resto',
      'cafe',
      'bakery',
      'gofood',
      'grabfood',
      'shopeefood',
    ],
  },
  {
    category: 'Entertainment',
    keywords: [
      'netflix',
      'spotify',
      'youtube',
      'disney',
      'vidio',
      'steam',
      'playstation',
      'nintendo',
      'xxi',
      'cgv',
      'cinepolis',
      'tix id',
    ],
  },
];

/**
 * Infers a transaction category from merchant keywords, falling back to
 * transaction type defaults.
 */
export function inferCategoryFromMerchant(
  merchant: string,
  transactionType: TransactionType = 'expense',
): string {
  const lower = merchant.toLowerCase();
  for (const rule of CATEGORY_KEYWORD_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.category;
    }
  }

  if (transactionType === 'transfer') return 'Transfer';
  if (transactionType === 'topup') return 'Top-Up';
  if (transactionType === 'income') return 'Income';
  if (transactionType === 'refund') return 'Refund';
  if (transactionType === 'qris') return 'QRIS';
  return 'Uncategorized';
}
