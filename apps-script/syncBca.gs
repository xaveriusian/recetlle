/**
 * Recettle — Plan B (Firebase Spark Tier, 100% Free)
 * Google Apps Script for auto-syncing BCA transaction alerts (`from:bca@bca.co.id`)
 * directly into Cloud Firestore via the Firestore REST API.
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   - FIREBASE_PROJECT_ID : Your Firebase project ID (e.g., "recettle-prod")
 *   - USER_UID            : Your Firebase Auth UID (shown in Recettle -> Integrations)
 */

var BCA_SEARCH_QUERY = 'from:bca@bca.co.id newer_than:2d is:unread';
var MAX_THREADS_PER_RUN = 50;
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
 * Main entry point for time-driven trigger (e.g. every 15 minutes) or manual run.
 */
function syncBcaEmails() {
  var props = PropertiesService.getScriptProperties();
  var projectId = (props.getProperty('FIREBASE_PROJECT_ID') || '').trim();
  var userId = (props.getProperty('USER_UID') || '').trim();

  if (!projectId || !userId) {
    throw new Error(
      'Missing Script Properties: FIREBASE_PROJECT_ID and USER_UID must be set.',
    );
  }

  var threads = GmailApp.search(BCA_SEARCH_QUERY, 0, MAX_THREADS_PER_RUN);
  var token = ScriptApp.getOAuthToken();

  var scanned = 0;
  var imported = 0;
  var skippedDuplicates = 0;
  var ignoredNonTransaction = 0;

  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();
    for (var j = 0; j < messages.length; j++) {
      var message = messages[j];
      if (!message.isUnread()) {
        continue;
      }

      scanned += 1;
      var subject = message.getSubject() || '';
      var body = message.getBody() || message.getPlainBody() || '';
      var parsed = parseBcaEmail(subject, body);

      if (!parsed) {
        ignoredNonTransaction += 1;
        Logger.log('Skipped unparsed BCA email subject: ' + subject);
        continue;
      }

      var txId = computeTransactionDocId(parsed);
      var status = writeTransactionToFirestore(projectId, userId, txId, parsed, token);

      if (status === 200 || status === 201) {
        imported += 1;
        message.markRead();
      } else if (status === 409) {
        skippedDuplicates += 1;
        message.markRead();
      } else {
        throw new Error(
          'Firestore write failed for txId=' + txId + ' with HTTP ' + status,
        );
      }
    }
  }

  Logger.log(
    JSON.stringify({
      scanned: scanned,
      imported: imported,
      skippedDuplicates: skippedDuplicates,
      ignoredNonTransaction: ignoredNonTransaction,
    }),
  );
}

/**
 * Writes a parsed BCA transaction to Firestore REST API using `?documentId={txId}`.
 * Returns the HTTP status code (200/201 on create, 409 if document already exists).
 */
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
    headers: {
      Authorization: 'Bearer ' + oauthToken,
    },
    payload: JSON.stringify(payload),
  });

  var code = response.getResponseCode();
  if (code !== 200 && code !== 201 && code !== 409) {
    Logger.log('Firestore REST error (' + code + '): ' + response.getContentText());
  }
  return code;
}

/**
 * Strips HTML tags and normalizes whitespace into line-oriented plain text.
 */
function stripHtml(htmlOrText) {
  var withoutBlocks = String(htmlOrText || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');

  var withLineBreaks = withoutBlocks
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\t');

  var noTags = withLineBreaks.replace(/<[^>]+>/g, ' ');

  var decoded = noTags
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
    if (line) {
      cleaned.push(line);
    }
  }
  return cleaned.join('\n');
}

/**
 * Parses an IDR currency string (e.g. "Rp 1.250.000,00", "IDR 50.000", "IDR 1,423,173.00") into integer IDR.
 */
function parseIdrInteger(raw) {
  var cleaned = String(raw || '').replace(/^(?:rp|idr)\.?\s*/i, '').trim();
  var numMatch = cleaned.match(/[\d.,]+/);
  if (!numMatch) {
    return null;
  }

  var token = numMatch[0];
  if (/,\d{1,2}$/.test(token)) {
    token = token.replace(/,\d{1,2}$/, '').replace(/[.,]/g, '');
  } else if (/\.\d{2}$/.test(token)) {
    token = token.replace(/\.\d{2}$/, '').replace(/[.,]/g, '');
  } else {
    token = token.replace(/[.,]/g, '');
  }

  if (!/^\d+$/.test(token)) {
    return null;
  }
  return parseInt(token, 10);
}

/**
 * Parses WIB (UTC+7) date/time strings from BCA alerts into a UTC Date.
 */
function parseBcaWibTimestamp(raw) {
  var cleaned = String(raw || '')
    .replace(/\s*\(?(?:WIB|UTC\+7|GMT\+7)\)?$/i, '')
    .trim();

  var isoMatch = cleaned.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (isoMatch) {
    return wibPartsToUtcDate(
      isoMatch[1],
      isoMatch[2],
      isoMatch[3],
      isoMatch[4] || '00',
      isoMatch[5] || '00',
      isoMatch[6] || '00',
    );
  }

  var dmyMatch = cleaned.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:(?:\s*,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (dmyMatch) {
    return wibPartsToUtcDate(
      dmyMatch[3],
      dmyMatch[2],
      dmyMatch[1],
      dmyMatch[4] || '00',
      dmyMatch[5] || '00',
      dmyMatch[6] || '00',
    );
  }

  var monMatch = cleaned.match(
    /^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})(?:(?:\s*,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (monMatch) {
    var month = MONTH_MAP[monMatch[2].toLowerCase()];
    if (!month) {
      return null;
    }
    return wibPartsToUtcDate(
      monMatch[3],
      month,
      monMatch[1],
      monMatch[4] || '00',
      monMatch[5] || '00',
      monMatch[6] || '00',
    );
  }

  return null;
}

function wibPartsToUtcDate(year, month, day, hour, minute, second) {
  var utcMsIfUtc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    0,
  );
  return new Date(utcMsIfUtc - WIB_OFFSET_MS);
}

function extractField(text, labels) {
  for (var i = 0; i < labels.length; i++) {
    var escaped = labels[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Allow optional trailing period (e.g. "Reference No. :")
    var regex = new RegExp(
      '^' + escaped + '\\.?(?:\\s*[:\\-]\\s*|\\s*\\t\\s*)(.+)$',
      'im',
    );
    var match = text.match(regex);
    if (match && match[1]) {
      var value = match[1].replace(/\t+/g, ' ').trim();
      if (value && value !== '-') {
        return value;
      }
    }
  }
  return null;
}

function inferTransactionType(subject, text) {
  var combined = (subject + '\n' + text).toLowerCase();
  if (combined.indexOf('qris') !== -1) return 'qris';
  if (
    combined.indexOf('top up') !== -1 ||
    combined.indexOf('top-up') !== -1 ||
    combined.indexOf('topup') !== -1 ||
    combined.indexOf('isi ulang') !== -1
  ) {
    return 'topup';
  }
  if (
    combined.indexOf('transfer') !== -1 ||
    combined.indexOf('bi-fast') !== -1 ||
    combined.indexOf('bifast') !== -1
  ) {
    return 'transfer';
  }
  if (
    combined.indexOf('refund') !== -1 ||
    combined.indexOf('pengembalian') !== -1
  ) {
    return 'refund';
  }
  if (
    combined.indexOf('dana masuk') !== -1 ||
    combined.indexOf('kredit') !== -1
  ) {
    return 'income';
  }
  if (
    combined.indexOf('pembayaran') !== -1 ||
    combined.indexOf('virtual account') !== -1 ||
    combined.indexOf('tagihan') !== -1
  ) {
    return 'payment';
  }
  return 'expense';
}

function inferCategory(transactionType, merchant) {
  var lower = String(merchant || '').toLowerCase();
  var rules = [
    {
      category: 'Shopping',
      keywords: ['shopee', 'tokopedia', 'lazada', 'blibli', 'tiktok shop', 'zalora', 'uniqlo', 'miniso'],
    },
    {
      category: 'Transport',
      keywords: ['gojek', 'grab', 'maxim', 'bluebird', 'mrt', 'kai', 'whoosh', 'pertamina', 'shell', 'parkir'],
    },
    {
      category: 'Bills',
      keywords: ['pln', 'telkomsel', 'indosat', 'by.u', 'pdam', 'bpjs', 'indihome', 'biznet', 'first media'],
    },
    {
      category: 'Food & Beverage',
      keywords: [
        'kopi', 'starbucks', 'kenangan', 'janji jiwa', 'fore', 'mcd', 'kfc',
        'hokben', 'solaria', 'warung', 'resto', 'cafe', 'bakery', 'gofood', 'grabfood',
        'shopeefood', 'alfamart', 'indomaret', 'superindo', 'familymart',
      ],
    },
    {
      category: 'Entertainment',
      keywords: ['netflix', 'spotify', 'youtube', 'steam', 'playstation', 'xxi', 'cgv'],
    },
  ];
  for (var i = 0; i < rules.length; i++) {
    for (var j = 0; j < rules[i].keywords.length; j++) {
      if (lower.indexOf(rules[i].keywords[j]) !== -1) {
        return rules[i].category;
      }
    }
  }
  if (transactionType === 'transfer') return 'Transfer';
  if (transactionType === 'topup') return 'Top-Up';
  if (transactionType === 'income') return 'Income';
  if (transactionType === 'refund') return 'Refund';
  return 'Uncategorized';
}

/**
 * Parses a BCA notification email into a structured transaction, or returns null.
 */
function parseBcaEmail(subject, htmlOrText) {
  var text = stripHtml(htmlOrText);
  if (!text) {
    return null;
  }

  var amountRaw = extractField(text, [
    'Nominal Transaksi',
    'Jumlah Transaksi',
    'Jumlah Transfer',
    'Nominal Transfer',
    'Nilai Transaksi',
    'Total Pembayaran',
    'Total Payment',
    'Transaction Amount',
    'Transfer Amount',
    'Payment Amount',
    'Pay Amount',
    'Nominal',
    'Jumlah',
    'Amount',
  ]);
  var amount = amountRaw ? parseIdrInteger(amountRaw) : null;
  if (amount === null || amount < 0) {
    return null;
  }

  var feeRaw = extractField(text, [
    'Biaya Admin',
    'Biaya Transaksi',
    'Admin Fee',
    'Transaction Fee',
    'Service Fee',
    'Biaya',
    'Fee',
  ]);
  var feeParsed = feeRaw ? parseIdrInteger(feeRaw) : null;
  var fee = feeParsed !== null ? feeParsed : 0;

  var totalRaw = extractField(text, [
    'Total Pembayaran',
    'Total Transaksi',
    'Total Debet',
    'Total Payment',
    'Total Transaction',
    'Total Debit',
    'Total Amount',
    'Total',
  ]);
  var totalParsed = totalRaw ? parseIdrInteger(totalRaw) : null;
  var totalAmount = totalParsed !== null ? totalParsed : amount + fee;

  var dateRaw = extractField(text, [
    'Tanggal Transaksi',
    'Waktu Transaksi',
    'Tanggal & Waktu',
    'Transaction Date',
    'Transaction Time',
    'Date & Time',
    'Date/Time',
    'Tanggal',
    'Date',
  ]);
  var occurredAt = dateRaw ? parseBcaWibTimestamp(dateRaw) : null;
  if (!occurredAt) {
    return null;
  }

  var transactionType = inferTransactionType(subject || '', text);

  var merchant =
    extractField(text, [
      'Company/Product Name',
      'Nama Merchant',
      'Merchant Name',
      'Merchant',
      'Payment to',
      'Nama Penerima',
      'Beneficiary Name',
      'Penerima',
      'Recipient',
      'Kepada',
      'Ke Rekening',
      'Rekening Tujuan',
      'Destination Account',
      'To Account',
      'To',
      'Tujuan',
      'Penyedia Jasa',
      'Biller',
      'Produk',
      'Beneficiary',
      'Name',
    ]) || 'BCA Transaction';

  var sourceAccount =
    extractField(text, [
      'Source of Fund',
      'Sumber Dana',
      'Dari Rekening',
      'Rekening Sumber',
      'From Account',
      'Debit Account',
      'Account Number',
      'Nomor Kartu',
      'Card Number',
      'Kartu',
      'Source Account',
    ]) || 'BCA';

  var referenceNo = extractField(text, [
    'No. Referensi',
    'Nomor Referensi',
    'No Referensi',
    'Reference Number',
    'Reference No',
    'Ref. No',
    'Ref No',
    'Transaction ID',
    'Journal No',
    'Ref',
  ]);

  return {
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

/**
 * Computes a deterministic Firestore document ID for deduplication:
 * uses `ref_<referenceNo>` when present, otherwise `hash_<sha256>`.
 */
function computeTransactionDocId(parsed) {
  if (parsed.referenceNo) {
    var sanitized = parsed.referenceNo.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (sanitized.length > 0 && sanitized.length <= 100) {
      return 'ref_' + sanitized;
    }
    return 'ref_' + sha256Hex(parsed.referenceNo).slice(0, 32);
  }

  var fingerprint =
    parsed.occurredAt.getTime() +
    '|' +
    parsed.totalAmount +
    '|' +
    parsed.merchant.toLowerCase().trim();
  return 'hash_' + sha256Hex(fingerprint).slice(0, 32);
}