/**
 * Recettle — Multi-Bank & E-Wallet Gmail Sync (Firebase Spark Tier)
 * Google Apps Script scanning unread transaction receipts and writing
 * deduplicated records directly to Cloud Firestore via the REST API.
 *
 * Supported providers (modular regex registry):
 *   BCA, Mandiri Livin', BRI, WONDR by BNI, GoPay, OVO, ShopeePay, and QRIS receipts.
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - FIREBASE_PROJECT_ID : Your Firebase project ID (e.g., "recettle-prod")
 *   - USER_UID            : Your Firebase Auth UID (shown in Recettle -> Profile)
 *
 * Optional Script Properties (for multiple Gmail accounts):
 *   - ACCOUNT_LABEL       : Optional label (e.g., "personal", "work") for logging/tagging
 *   - GMAIL_SEARCH_QUERY  : Override default search query across providers
 */

var DEFAULT_SEARCH_QUERY =
  '(from:bca@bca.co.id OR from:bankmandiri.co.id OR from:bri.co.id OR from:bni.co.id OR from:gopay.co.id OR from:gojek.com OR from:ovo.id OR from:shopee.co.id OR subject:QRIS OR subject:wondr) (in:inbox OR category:updates) is:unread';
var MAX_THREADS_PER_RUN = 50;
var DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // ±10 minutes
var WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

var MONTH_MAP = {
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
 * Modular provider regex registry.
 * Add new Indonesian banks or e-wallets by appending an entry here.
 */
var PROVIDER_REGISTRY = [
  {
    id: 'bca',
    label: 'BCA',
    senderRegex: /bca\.co\.id|mybca/i,
    subjectRegex: /\bbca\b|mybca|m-bca|tahapan/i,
    amountLabels: ['Pay Amount', 'Nominal Transaksi', 'Jumlah Transfer', 'Nominal Transfer', 'Total Pembayaran', 'Transaction Amount', 'Transfer Amount', 'Nominal', 'Amount'],
    merchantLabels: ['Company/Product Name', 'Nama Merchant', 'Merchant Name', 'Payment to', 'Nama Penerima', 'Beneficiary Name', 'Penerima', 'Kepada', 'Destination Account', 'To Account', 'To'],
    refLabels: ['No. Referensi', 'Nomor Referensi', 'Reference Number', 'Reference No', 'Ref. No', 'Ref No', 'Transaction ID', 'Journal No'],
    accountLabels: ['Source of Fund', 'Sumber Dana', 'Dari Rekening', 'From Account', 'Debit Account'],
  },
  {
    id: 'mandiri',
    label: "Mandiri Livin'",
    senderRegex: /bankmandiri\.co\.id|livin/i,
    subjectRegex: /mandiri|livin/i,
    amountLabels: ['Total Pembayaran', 'Total Transaksi', 'Nominal Transaksi', 'Nominal Transfer', 'Nominal', 'Total Amount', 'Amount'],
    merchantLabels: ['Nama Merchant', 'Penerima', 'Tujuan', 'Nama Penerima', 'Penyedia Jasa', 'Merchant', 'Beneficiary', 'To'],
    refLabels: ['No. Transaksi', 'Nomor Referensi', 'No. Referensi', 'Reference Number', 'Transaction ID', 'Kode Referensi'],
    accountLabels: ['Sumber Dana', 'Rekening Sumber', 'Dari Rekening', 'Source Account'],
  },
  {
    id: 'bri',
    label: 'BRI',
    senderRegex: /bri\.co\.id|brimo/i,
    subjectRegex: /\bbri\b|brimo/i,
    amountLabels: ['Nominal', 'Total Bayar', 'Total Pembayaran', 'Jumlah Transfer', 'Amount', 'Total'],
    merchantLabels: ['Nama Penerima', 'Tujuan', 'Merchant', 'Nama Merchant', 'Nama Pelanggan', 'Penerima'],
    refLabels: ['Nomor Referensi', 'No. Referensi', 'Ref No', 'Reference No', 'Kode Bayar'],
    accountLabels: ['Sumber Dana', 'Rekening Sumber', 'Dari Rekening'],
  },
  {
    id: 'wondr',
    label: 'WONDR by BNI',
    senderRegex: /bni\.co\.id|wondr/i,
    subjectRegex: /\bwondr\b|\bbni\b/i,
    amountLabels: ['Total Pembayaran', 'Total Transaksi', 'Nominal Transaksi', 'Nominal Transfer', 'Jumlah Transfer', 'Total Bayar', 'Nominal', 'Total', 'Amount'],
    merchantLabels: ['Nama Merchant', 'Merchant Name', 'Merchant', 'Nama Penerima', 'Penerima', 'Tujuan', 'Beneficiary', 'Penyedia Jasa'],
    refLabels: ['No. Referensi', 'Nomor Referensi', 'ID Transaksi', 'Reference Number', 'Reference No', 'Ref ID', 'Journal No'],
    accountLabels: ['Sumber Dana', 'Rekening Sumber', 'Dari Rekening', 'Source Account', 'From Account'],
  },
  {
    id: 'gopay',
    label: 'GoPay',
    senderRegex: /gopay\.co\.id|gojek\.com/i,
    subjectRegex: /gopay|gojek|gofood|goride|gocar/i,
    amountLabels: ['Total Dibayar', 'Total Pembayaran', 'Total', 'Amount', 'Nominal', 'Bayar'],
    merchantLabels: ['Merchant', 'Dibayar ke', 'Paid to', 'Resto', 'Nama Merchant', 'Penerima'],
    refLabels: ['ID Pesanan', 'Order ID', 'No. Referensi', 'Transaction ID', 'Ref ID'],
    accountLabels: ['Metode Pembayaran', 'Payment Method', 'Sumber Dana'],
  },
  {
    id: 'ovo',
    label: 'OVO',
    senderRegex: /ovo\.id/i,
    subjectRegex: /\bovo\b/i,
    amountLabels: ['Total Pembayaran', 'Total Bayar', 'Total', 'Nominal', 'Amount'],
    merchantLabels: ['Merchant', 'Nama Merchant', 'Toko', 'Tujuan', 'Penerima'],
    refLabels: ['No. Referensi', 'Reference ID', 'Ref No', 'Transaction ID'],
    accountLabels: ['Sumber Dana', 'Payment Method', 'Metode Pembayaran'],
  },
  {
    id: 'shopeepay',
    label: 'ShopeePay',
    senderRegex: /shopee\.co\.id|shopeepay/i,
    subjectRegex: /shopeepay|shopee/i,
    amountLabels: ['Total Pembayaran', 'Total Pesanan', 'Jumlah Pembayaran', 'Total', 'Amount'],
    merchantLabels: ['Merchant', 'Nama Merchant', 'Penjual', 'Store', 'Dibayar ke', 'Penerima'],
    refLabels: ['No. Pesanan', 'Order ID', 'No. Referensi', 'Transaction ID'],
    accountLabels: ['Metode Pembayaran', 'Payment Method'],
  },
  {
    id: 'qris',
    label: 'QRIS',
    senderRegex: /.*/i,
    subjectRegex: /\bqris\b/i,
    amountLabels: ['Total Pembayaran', 'Total Transaksi', 'Nominal Transaksi', 'Pay Amount', 'Nominal', 'Total', 'Amount'],
    merchantLabels: ['Nama Merchant', 'Merchant Name', 'Merchant', 'Company/Product Name', 'Penerima', 'Paid to'],
    refLabels: ['No. Referensi', 'Reference No', 'RRN', 'Transaction ID', 'ID Transaksi'],
    accountLabels: ['Sumber Dana', 'Source of Fund', 'Metode Pembayaran'],
  },
];

/**
 * Offline Indonesian merchant auto-tag dictionary.
 * Mirrors `@recettle/shared` `CATEGORY_KEYWORD_RULES`.
 */
var CATEGORY_KEYWORD_RULES = [
  {
    category: 'Shopping',
    keywords: [
      'shopee', 'tokopedia', 'lazada', 'blibli', 'tiktok shop', 'zalora',
      'uniqlo', 'miniso', 'indomaret', 'alfamart', 'alfamidi', 'superindo',
      'familymart', 'lawson', 'circle k', 'hypermart', 'transmart',
      'ranch market', 'hero',
    ],
  },
  {
    category: 'Transport',
    keywords: [
      'gojek', 'goride', 'gocar', 'grab', 'grabride', 'grabcar', 'maxim',
      'bluebird', 'mrt', 'lrt', 'transjakarta', 'krl', 'kai', 'whoosh',
      'pertamina', 'shell', 'bp ', 'vivo', 'parkir', 'toll', 'etoll',
      'flazz', 'bensin',
    ],
  },
  {
    category: 'Bills',
    keywords: [
      'pln', 'listrik', 'telkomsel', 'indosat', 'xl ', 'tri ', 'smartfren',
      'by.u', 'pdam', 'bpjs', 'indihome', 'biznet', 'first media',
      'myrepublic', 'pajak', 'wifi',
    ],
  },
  {
    category: 'Food & Beverage',
    keywords: [
      'warteg', 'warung', 'nasi', 'makan', 'kopi', 'coffee', 'starbucks',
      'kenangan', 'janji jiwa', 'fore', 'tuku', 'point coffee', 'mixue',
      'mcd', 'kfc', 'hokben', 'solaria', 'richeese', 'bakmi', 'soto',
      'padang', 'resto', 'cafe', 'bakery', 'gofood', 'grabfood', 'shopeefood',
    ],
  },
  {
    category: 'Entertainment',
    keywords: [
      'netflix', 'spotify', 'youtube', 'disney', 'vidio', 'steam',
      'playstation', 'nintendo', 'xxi', 'cgv', 'cinepolis', 'tix id',
    ],
  },
];

/**
 * Main entry point for time-driven trigger (e.g. every 15 minutes) or manual run.
 * Can be installed in multiple Gmail accounts pointing to the same FIREBASE_PROJECT_ID + USER_UID.
 */
function syncBankEmails() {
  var props = PropertiesService.getScriptProperties();
  var projectId = (props.getProperty('FIREBASE_PROJECT_ID') || '').trim();
  var userId = (props.getProperty('USER_UID') || '').trim();
  var accountLabel = (props.getProperty('ACCOUNT_LABEL') || '').trim();
  var searchQuery =
    (props.getProperty('GMAIL_SEARCH_QUERY') || '').trim() || DEFAULT_SEARCH_QUERY;

  if (!projectId || !userId) {
    throw new Error(
      'Missing Script Properties: FIREBASE_PROJECT_ID and USER_UID must be set.',
    );
  }

  var threads = GmailApp.search(searchQuery, 0, MAX_THREADS_PER_RUN);
  var token = ScriptApp.getOAuthToken();

  var stats = {
    accountLabel: accountLabel || 'default',
    scanned: 0,
    imported: 0,
    skippedDuplicates: 0,
    ignoredNonTransaction: 0,
    receipts: [],
  };

  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();
    for (var j = 0; j < messages.length; j++) {
      var message = messages[j];
      if (!message.isUnread()) continue;

      stats.scanned += 1;
      var from = message.getFrom() || '';
      var subject = message.getSubject() || '';
      var body = message.getBody() || message.getPlainBody() || '';
      var fallbackDate = message.getDate() || new Date();

      var parsed = parseReceiptEmail(from, subject, body, fallbackDate, accountLabel);
      if (!parsed) {
        stats.ignoredNonTransaction += 1;
        Logger.log('Skipped unparsed email: [' + from + '] ' + subject);
        continue;
      }

      // Smart Duplicate Guard: skip if same totalAmount exists within ±10 min
      if (hasNearbyDuplicate(projectId, userId, parsed.totalAmount, parsed.occurredAt, token)) {
        stats.skippedDuplicates += 1;
        Logger.log('Skipped ±10m duplicate: ' + JSON.stringify(toUnifiedJson(parsed)));
        message.markRead();
        continue;
      }

      var txId = computeTransactionDocId(parsed);
      var status = writeTransactionToFirestore(projectId, userId, txId, parsed, token);

      if (status === 200 || status === 201) {
        stats.imported += 1;
        stats.receipts.push(toUnifiedJson(parsed));
        message.markRead();
      } else if (status === 409) {
        stats.skippedDuplicates += 1;
        message.markRead();
      } else {
        throw new Error(
          'Firestore write failed for txId=' + txId + ' with HTTP ' + status,
        );
      }
    }
  }

  Logger.log(JSON.stringify(stats));
}

/**
 * Backward-compatible alias for existing Apps Script time-driven triggers.
 */
function syncBcaEmails() {
  syncBankEmails();
}

/**
 * Unified JSON representation across all registered providers:
 * { amount, merchant, timestamp, source, refId }
 */
function toUnifiedJson(parsed) {
  return {
    amount: parsed.totalAmount,
    merchant: parsed.merchant,
    timestamp: parsed.occurredAt.toISOString(),
    source: parsed.providerId,
    refId: parsed.referenceNo || null,
  };
}

/**
 * Checks Firestore for an existing transaction with the same totalAmount within ±10 minutes.
 * Gracefully returns false if the query fails (relying on deterministic doc ID 409 dedup).
 */
function hasNearbyDuplicate(projectId, userId, totalAmount, occurredAt, oauthToken) {
  var minIso = new Date(occurredAt.getTime() - DUPLICATE_WINDOW_MS).toISOString();
  var maxIso = new Date(occurredAt.getTime() + DUPLICATE_WINDOW_MS).toISOString();

  var url =
    'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) +
    '/databases/(default)/documents/users/' +
    encodeURIComponent(userId) +
    ':runQuery';

  var body = {
    structuredQuery: {
      from: [{ collectionId: 'transactions' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: 'occurredAt' },
                op: 'GREATER_THAN_OR_EQUAL',
                value: { timestampValue: minIso },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'occurredAt' },
                op: 'LESS_THAN_OR_EQUAL',
                value: { timestampValue: maxIso },
              },
            },
          ],
        },
      },
      limit: 25,
    },
  };

  try {
    var resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + oauthToken },
      payload: JSON.stringify(body),
    });
    if (resp.getResponseCode() !== 200) return false;
    var rows = JSON.parse(resp.getContentText());
    if (!Array.isArray(rows)) return false;
    for (var i = 0; i < rows.length; i++) {
      var doc = rows[i].document;
      if (!doc || !doc.fields || !doc.fields.totalAmount) continue;
      var existing = parseInt(doc.fields.totalAmount.integerValue || '0', 10);
      if (existing === totalAmount) {
        return true;
      }
    }
  } catch (err) {
    Logger.log('Duplicate check skipped: ' + err);
  }
  return false;
}

function writeTransactionToFirestore(projectId, userId, txId, parsed, oauthToken) {
  var url =
    'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) +
    '/databases/(default)/documents/users/' +
    encodeURIComponent(userId) +
    '/transactions?documentId=' +
    encodeURIComponent(txId);

  var nowIso = new Date().toISOString();
  var payload = {
    fields: {
      amount: { integerValue: String(parsed.amount) },
      fee: { integerValue: String(parsed.fee) },
      totalAmount: { integerValue: String(parsed.totalAmount) },
      merchant: { stringValue: parsed.merchant },
      category: { stringValue: parsed.category },
      transactionType: { stringValue: parsed.transactionType },
      source: { stringValue: 'gmail' },
      sourceAccount: { stringValue: parsed.sourceAccount },
      referenceNo: parsed.referenceNo
        ? { stringValue: parsed.referenceNo }
        : { nullValue: null },
      note: { nullValue: null },
      occurredAt: { timestampValue: parsed.occurredAt.toISOString() },
      createdAt: { timestampValue: nowIso },
      updatedAt: { timestampValue: nowIso },
    },
  };

  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + oauthToken },
    payload: JSON.stringify(payload),
  });

  var code = response.getResponseCode();
  if (code !== 200 && code !== 201 && code !== 409) {
    Logger.log('Firestore REST error (' + code + '): ' + response.getContentText());
  }
  return code;
}

function matchProvider(from, subject) {
  var sender = String(from || '');
  var subj = String(subject || '');
  for (var i = 0; i < PROVIDER_REGISTRY.length; i++) {
    var p = PROVIDER_REGISTRY[i];
    if (p.id === 'qris') continue;
    if (p.senderRegex.test(sender) || p.subjectRegex.test(subj)) {
      return p;
    }
  }
  var qris = PROVIDER_REGISTRY[PROVIDER_REGISTRY.length - 1];
  if (qris.subjectRegex.test(subj)) return qris;
  return null;
}

function stripHtml(htmlOrText) {
  var withoutBlocks = String(htmlOrText || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');

  var withLineBreaks = withoutBlocks
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t');

  var decoded = withLineBreaks
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'");

  var lines = decoded.split('\n');
  var cleaned = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
      .replace(/[^\S\n\t]+/g, ' ')
      .replace(/ *\t+ */g, '\t')
      .trim();
    if (line) cleaned.push(line);
  }
  return cleaned.join('\n');
}

function parseIdrInteger(raw) {
  var cleaned = String(raw || '').replace(/^(?:rp|idr)\.?\s*/i, '').trim();
  var numMatch = cleaned.match(/[\d.,]+/);
  if (!numMatch) return null;

  var token = numMatch[0];
  if (/,\d{1,2}$/.test(token)) {
    token = token.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '');
  } else if (/\.\d{2}$/.test(token)) {
    token = token.replace(/\.\d{2}$/, '').replace(/[.,]/g, '');
  } else {
    token = token.replace(/[.,]/g, '');
  }

  return /^\d+$/.test(token) ? parseInt(token, 10) : null;
}

function parseWibTimestamp(raw) {
  var cleaned = String(raw || '')
    .replace(/\s*\(?(?:WIB|UTC\+7|GMT\+7)\)?$/i, '')
    .trim();

  var isoMatch = cleaned.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (isoMatch) {
    return wibPartsToUtcDate(
      isoMatch[1], isoMatch[2], isoMatch[3],
      isoMatch[4] || '00', isoMatch[5] || '00', isoMatch[6] || '00',
    );
  }

  var dmyMatch = cleaned.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:(?:\s*,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (dmyMatch) {
    return wibPartsToUtcDate(
      dmyMatch[3], dmyMatch[2], dmyMatch[1],
      dmyMatch[4] || '00', dmyMatch[5] || '00', dmyMatch[6] || '00',
    );
  }

  var monMatch = cleaned.match(
    /^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})(?:(?:\s*,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (monMatch) {
    var month = MONTH_MAP[monMatch[2].toLowerCase()];
    if (!month) return null;
    return wibPartsToUtcDate(
      monMatch[3], month, monMatch[1],
      monMatch[4] || '00', monMatch[5] || '00', monMatch[6] || '00',
    );
  }

  return null;
}

function wibPartsToUtcDate(year, month, day, hour, minute, second) {
  var utcMsIfUtc = Date.UTC(
    Number(year), Number(month) - 1, Number(day),
    Number(hour), Number(minute), Number(second), 0,
  );
  return new Date(utcMsIfUtc - WIB_OFFSET_MS);
}

function extractField(text, labels) {
  for (var i = 0; i < labels.length; i++) {
    var escaped = labels[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var regex = new RegExp(
      '^' + escaped + '\\.?(?:\\s*[:\\-]\\s*|\\s*\\t\\s*)(.+)$',
      'im',
    );
    var match = text.match(regex);
    if (match && match[1]) {
      var value = match[1].replace(/\t+/g, ' ').trim();
      if (value && value !== '-') return value;
    }
  }
  return null;
}

function inferTransactionType(subject, text, providerId) {
  var combined = (subject + '\n' + text).toLowerCase();
  if (providerId === 'qris' || combined.indexOf('qris') !== -1) return 'qris';
  if (combined.indexOf('top up') !== -1 || combined.indexOf('top-up') !== -1 || combined.indexOf('isi ulang') !== -1) {
    return 'topup';
  }
  if (combined.indexOf('transfer') !== -1 || combined.indexOf('bi-fast') !== -1) {
    return 'transfer';
  }
  if (combined.indexOf('refund') !== -1 || combined.indexOf('pengembalian') !== -1) {
    return 'refund';
  }
  if (combined.indexOf('dana masuk') !== -1 || combined.indexOf('kredit') !== -1) {
    return 'income';
  }
  if (combined.indexOf('pembayaran') !== -1 || combined.indexOf('virtual account') !== -1 || combined.indexOf('tagihan') !== -1) {
    return 'payment';
  }
  return 'expense';
}

function inferCategory(transactionType, merchant) {
  var lower = String(merchant || '').toLowerCase();
  for (var i = 0; i < CATEGORY_KEYWORD_RULES.length; i++) {
    var rule = CATEGORY_KEYWORD_RULES[i];
    for (var j = 0; j < rule.keywords.length; j++) {
      if (lower.indexOf(rule.keywords[j]) !== -1) {
        return rule.category;
      }
    }
  }
  if (transactionType === 'transfer') return 'Transfer';
  if (transactionType === 'topup') return 'Top-Up';
  if (transactionType === 'income') return 'Income';
  if (transactionType === 'refund') return 'Refund';
  return 'Uncategorized';
}

function parseReceiptEmail(from, subject, htmlOrText, fallbackDate, accountLabel) {
  var provider = matchProvider(from, subject);
  if (!provider) return null;

  var text = stripHtml(htmlOrText);
  if (!text) return null;

  var amountRaw = extractField(text, provider.amountLabels);
  var amount = amountRaw ? parseIdrInteger(amountRaw) : null;
  if (amount === null || amount <= 0) {
    // Fallback regex for inline "Rp 50.000" / "IDR 50,000.00" amounts on receipt lines
    var inlineMatch = text.match(/(?:total|amount|nominal|bayar)[^\n\d]{0,20}(?:rp|idr)\.?\s*([\d.,]+)/i);
    if (inlineMatch) amount = parseIdrInteger(inlineMatch[1]);
  }
  if (amount === null || amount <= 0) return null;

  var feeRaw = extractField(text, ['Biaya Admin', 'Biaya Transaksi', 'Admin Fee', 'Transaction Fee', 'Service Fee', 'Biaya', 'Fee']);
  var fee = (feeRaw ? parseIdrInteger(feeRaw) : null) || 0;

  var totalRaw = extractField(text, ['Total Pembayaran', 'Total Transaksi', 'Total Debet', 'Total Payment', 'Total Debit', 'Total Amount', 'Total']);
  var totalParsed = totalRaw ? parseIdrInteger(totalRaw) : null;
  var totalAmount = totalParsed !== null && totalParsed >= amount ? totalParsed : amount + fee;

  var dateRaw = extractField(text, ['Tanggal Transaksi', 'Waktu Transaksi', 'Tanggal & Waktu', 'Transaction Date', 'Transaction Time', 'Date & Time', 'Tanggal', 'Date']);
  var occurredAt = (dateRaw ? parseWibTimestamp(dateRaw) : null) || fallbackDate || new Date();

  var transactionType = inferTransactionType(subject || '', text, provider.id);
  var merchant = extractField(text, provider.merchantLabels) || provider.label + ' Transaction';
  var extractedAccount = extractField(text, provider.accountLabels);
  var baseAccount = provider.label;
  if (extractedAccount) {
    baseAccount = extractedAccount.toLowerCase().indexOf(provider.id) !== -1 ||
      extractedAccount.toLowerCase().indexOf(provider.label.toLowerCase()) !== -1
      ? extractedAccount
      : provider.label + ' · ' + extractedAccount;
  }
  var sourceAccount = accountLabel ? baseAccount + ' (' + accountLabel + ')' : baseAccount;
  var referenceNo = extractField(text, provider.refLabels);

  return {
    providerId: provider.id,
    amount: amount,
    fee: fee,
    totalAmount: totalAmount,
    merchant: merchant.slice(0, 200),
    category: inferCategory(transactionType, merchant),
    transactionType: transactionType,
    sourceAccount: sourceAccount.slice(0, 100),
    referenceNo: referenceNo ? referenceNo.slice(0, 200) : null,
    occurredAt: occurredAt,
  };
}

/**
 * Backward-compatible alias for single-provider testing.
 */
function parseBcaEmail(subject, htmlOrText) {
  return parseReceiptEmail('bca@bca.co.id', subject, htmlOrText, null, '');
}

function sha256Hex(input) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    input,
    Utilities.Charset.UTF_8,
  );
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    hex.push((b < 16 ? '0' : '') + b.toString(16));
  }
  return hex.join('');
}

function computeTransactionDocId(parsed) {
  if (parsed.referenceNo) {
    var sanitized = parsed.referenceNo.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (sanitized.length > 0 && sanitized.length <= 100) {
      return 'ref_' + parsed.providerId + '_' + sanitized;
    }
    return 'ref_' + parsed.providerId + '_' + sha256Hex(parsed.referenceNo).slice(0, 32);
  }
  var fingerprint =
    parsed.providerId + '|' +
    parsed.occurredAt.getTime() + '|' +
    parsed.totalAmount + '|' +
    parsed.merchant.toLowerCase().trim();
  return 'hash_' + sha256Hex(fingerprint).slice(0, 32);
}
