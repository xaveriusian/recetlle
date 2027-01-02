import crypto from 'node:crypto';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const MONTH_MAP = {
  jan: 0, januari: 0, january: 0,
  feb: 1, februari: 1, february: 1,
  mar: 2, maret: 2, march: 2,
  apr: 3, april: 3,
  may: 4, mei: 4,
  jun: 5, juni: 5, june: 5,
  jul: 6, juli: 6, july: 6,
  aug: 7, agu: 7, ags: 7, agustus: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, okt: 9, oktober: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, des: 11, desember: 11, december: 11,
};

const PROVIDER_REGISTRY = [
  {
    id: 'bca',
    label: 'BCA',
    match: /bca\.co\.id|mybca/i,
    amountLabels: [
      'Pay Amount',
      'Nominal Transaksi',
      'Jumlah Transfer',
      'Total Pembayaran',
      'Transaction Amount',
      'Transfer Amount',
      'Total Amount',
      'Nominal',
      'Jumlah',
      'Amount',
    ],
    merchantLabels: [
      'Company/Product Name',
      'Nama Merchant',
      'Merchant Name',
      'Payment to',
      'Nama Penerima',
      'Beneficiary Name',
      'Penerima',
      'Destination Account',
      'To',
    ],
    refLabels: [
      'No. Referensi',
      'Nomor Referensi',
      'Reference Number',
      'Reference No',
      'Ref No',
      'Transaction ID',
      'Journal No',
    ],
  },
  {
    id: 'mandiri',
    label: "Mandiri Livin'",
    match: /mandiri\.co\.id|livin/i,
    amountLabels: [
      'Total Pembayaran',
      'Total Transaksi',
      'Nominal Transaksi',
      'Nominal Transfer',
      'Nominal',
      'Total Amount',
      'Amount',
    ],
    merchantLabels: [
      'Nama Merchant',
      'Penerima',
      'Tujuan',
      'Nama Penerima',
      'Penyedia Jasa',
      'Merchant',
      'Beneficiary',
    ],
    refLabels: [
      'No. Transaksi',
      'Nomor Referensi',
      'No. Referensi',
      'Reference Number',
      'Transaction ID',
    ],
  },
  {
    id: 'bri',
    label: 'BRI',
    match: /bri\.co\.id|brimo/i,
    amountLabels: ['Nominal', 'Total Bayar', 'Total Pembayaran', 'Jumlah Transfer', 'Amount', 'Total'],
    merchantLabels: ['Nama Penerima', 'Tujuan', 'Merchant', 'Nama Merchant', 'Penerima'],
    refLabels: ['Nomor Referensi', 'No. Referensi', 'Ref No', 'Reference No', 'Kode Bayar'],
  },
  {
    id: 'bsi',
    label: 'BSI',
    match: /bankbsi\.co\.id|bsi\.co\.id|byond/i,
    amountLabels: ['Total Transaksi', 'Nominal Transaksi', 'Total Pembayaran', 'Jumlah Transfer', 'Nominal', 'Total', 'Amount'],
    merchantLabels: ['Nama Merchant', 'Nama Penerima', 'Penerima', 'Tujuan', 'Merchant', 'Beneficiary'],
    refLabels: ['No. Referensi', 'Nomor Referensi', 'No. Transaksi', 'Kode Referensi', 'Reference No', 'FT Number'],
  },
  {
    id: 'wondr',
    label: 'WONDR by BNI',
    match: /bni\.co\.id|wondr/i,
    amountLabels: ['Total Pembayaran', 'Total Transaksi', 'Nominal Transaksi', 'Nominal', 'Total', 'Amount'],
    merchantLabels: ['Nama Merchant', 'Merchant', 'Nama Penerima', 'Penerima', 'Tujuan'],
    refLabels: ['No. Referensi', 'Nomor Referensi', 'ID Transaksi', 'Reference No', 'Ref ID'],
  },
  {
    id: 'gopay',
    label: 'GoPay',
    match: /gojek\.com|gopay/i,
    amountLabels: ['Total Dibayar', 'Total Pembayaran', 'Total', 'Amount', 'Nominal', 'Bayar'],
    merchantLabels: ['Merchant', 'Dibayar ke', 'Paid to', 'Resto', 'Nama Merchant', 'Penerima'],
    refLabels: ['ID Pesanan', 'Order ID', 'No. Referensi', 'Transaction ID', 'Ref ID'],
  },
  {
    id: 'grab',
    label: 'Grab',
    match: /grab\.com/i,
    amountLabels: ['Total', 'Total Pembayaran', 'Amount Paid', 'Total Paid', 'Amount'],
    merchantLabels: ['Merchant', 'Restaurant', 'Store', 'Paid to', 'Pickup'],
    refLabels: ['Booking ID', 'Order ID', 'Receipt ID', 'Transaction ID'],
  },
  {
    id: 'shopeepay',
    label: 'ShopeePay',
    match: /shopeepay\.co\.id|shopee\.co\.id/i,
    amountLabels: ['Total Pembayaran', 'Total Pesanan', 'Jumlah Pembayaran', 'Total', 'Amount'],
    merchantLabels: ['Merchant', 'Nama Merchant', 'Penjual', 'Store', 'Dibayar ke', 'Penerima'],
    refLabels: ['No. Pesanan', 'Order ID', 'No. Referensi', 'Transaction ID'],
  },
];

const CATEGORY_RULES = [
  { category: 'Shopping', keywords: ['shopee', 'tokopedia', 'lazada', 'blibli', 'indomaret', 'alfamart', 'alfamidi', 'superindo', 'familymart', 'mart'] },
  { category: 'Transport', keywords: ['gojek', 'goride', 'gocar', 'grab', 'maxim', 'bluebird', 'mrt', 'kai', 'whoosh', 'pertamina', 'shell', 'parkir', 'bensin'] },
  { category: 'Bills', keywords: ['pln', 'listrik', 'telkomsel', 'indosat', 'pdam', 'bpjs', 'indihome', 'biznet'] },
  { category: 'Food & Beverage', keywords: ['warteg', 'warung', 'kopi', 'coffee', 'starbucks', 'kenangan', 'janji jiwa', 'fore', 'mcd', 'kfc', 'hokben', 'gofood', 'grabfood', 'shopeefood', 'resto', 'bakery', 'roti', 'cafe'] },
  { category: 'Health', keywords: ['apotek', 'apotheke', 'kimia farma', 'century', 'guardian', 'watsons', 'klinik', 'rumah sakit'] },
  { category: 'Entertainment', keywords: ['netflix', 'spotify', 'youtube', 'steam', 'xxi', 'cgv'] },
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .split('\n')
    .map((l) => l.replace(/[^\S\n\t]+/g, ' ').replace(/ *\t+ */g, '\t').trim())
    .filter(Boolean)
    .join('\n');
}

function parseIdr(raw) {
  const m = String(raw || '').replace(/^(?:rp|idr)\.?\s*/i, '').match(/[\d.,]+/);
  if (!m) return null;
  let token = m[0];
  if (/,\d{1,2}$/.test(token)) token = token.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '');
  else if (/\.\d{2}$/.test(token)) token = token.replace(/\.\d{2}$/, '').replace(/[.,]/g, '');
  else token = token.replace(/[.,]/g, '');
  return /^\d+$/.test(token) ? parseInt(token, 10) : null;
}

function parseWibDate(raw, fallbackDate) {
  const s = String(raw || '').replace(/\s*\(?(?:WIB|UTC\+7|GMT\+7)\)?$/i, '').trim();
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    return new Date(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1], +(dmy[4] || 0), +(dmy[5] || 0), +(dmy[6] || 0)) - WIB_OFFSET_MS);
  }
  const mon = s.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (mon && MONTH_MAP[mon[2].toLowerCase()] !== undefined) {
    return new Date(Date.UTC(+mon[3], MONTH_MAP[mon[2].toLowerCase()], +mon[1], +(mon[4] || 0), +(mon[5] || 0), +(mon[6] || 0)) - WIB_OFFSET_MS);
  }
  return fallbackDate || new Date();
}

function extractField(text, labels) {
  const lines = text.split('\n');
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 1. Same-line: "Label : Value" or "Label\tValue"
    const sameLine = text.match(new RegExp(`^${escaped}\\.?(?:\\s*[:\\-]\\s*|\\s*\\t\\s*)(.+)$`, 'im'));
    if (sameLine?.[1]) {
      const val = sameLine[1].replace(/\t+/g, ' ').trim();
      if (val && val !== '-') return val;
    }
    // 2. Next-line: HTML table/div stacked as "Label\nValue"
    const labelIdx = lines.findIndex((l) => new RegExp(`^${escaped}\\.?\\s*[:\\-]?$`, 'i').test(l.trim()));
    if (labelIdx !== -1 && lines[labelIdx + 1]) {
      const val = lines[labelIdx + 1].replace(/\t+/g, ' ').trim();
      if (val && val !== '-') return val;
    }
  }
  return null;
}

function inferCategory(merchant, type) {
  const lower = merchant.toLowerCase();
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) return rule.category;
  }
  if (type === 'transfer') return 'Transfer';
  if (type === 'topup') return 'Top-Up';
  if (type === 'refund') return 'Refund';
  if (type === 'income') return 'Income';
  if (type === 'qris') return 'QRIS';
  return 'Uncategorized';
}

export function parseBankEmail(from, subject, htmlOrText, fallbackDate) {
  const provider =
    PROVIDER_REGISTRY.find((p) => p.match.test(from) || p.match.test(subject)) ||
    (/qris/i.test(subject)
      ? {
          id: 'qris',
          label: 'QRIS',
          amountLabels: ['Total Pembayaran', 'Nominal', 'Total', 'Amount'],
          merchantLabels: ['Nama Merchant', 'Merchant', 'Penerima'],
          refLabels: ['No. Referensi', 'RRN', 'Transaction ID'],
        }
      : null);
  if (!provider) return null;

  const text = stripHtml(htmlOrText);
  if (!text) return null;

  let amount = parseIdr(extractField(text, provider.amountLabels));
  if (!amount) {
    const inline = text.match(/(?:total|amount|nominal|bayar|jumlah|debit|transfer|sebesar)[^\n\d]{0,30}(?:rp|idr)\.?\s*([\d.,]+)/i);
    if (inline) amount = parseIdr(inline[1]);
  }
  if (!amount) {
    // Last-resort: first valid Rp / IDR amount in the email
    const anyIdr = text.match(/(?:rp|idr)\.?\s*([\d]{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?)/i);
    if (anyIdr) amount = parseIdr(anyIdr[1]);
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  const merchant = (extractField(text, provider.merchantLabels) || `${provider.label} Transaction`).slice(0, 200);
  const dateRaw = extractField(text, ['Tanggal Transaksi', 'Waktu Transaksi', 'Transaction Date', 'Date & Time', 'Tanggal', 'Date']);
  const timestamp = parseWibDate(dateRaw, fallbackDate);

  const combined = `${subject}\n${text}`.toLowerCase();
  const transactionType = combined.includes('qris')
    ? 'qris'
    : combined.includes('refund') || combined.includes('pengembalian')
      ? 'refund'
      : combined.includes('dana masuk') || combined.includes('kredit')
        ? 'income'
        : combined.includes('transfer')
          ? 'transfer'
          : combined.includes('top up') || combined.includes('topup')
            ? 'topup'
            : 'expense';

  const rawRef = extractField(text, provider.refLabels);
  const refId = rawRef
    ? rawRef.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
    : crypto.createHash('sha256').update(`${provider.id}|${timestamp.getTime()}|${amount}|${merchant.toLowerCase()}`).digest('hex').slice(0, 24);

  return {
    amount,
    merchant,
    timestamp,
    refId,
    source: 'gmail_api',
    category: inferCategory(merchant, transactionType),
    transactionType,
    sourceAccount: provider.label,
    referenceNo: rawRef ? rawRef.slice(0, 200) : null,
  };
}