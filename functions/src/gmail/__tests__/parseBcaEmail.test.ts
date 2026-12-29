import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptToken,
  encryptToken,
  signOAuthState,
  verifyOAuthState,
} from '../../crypto';
import { computeTransactionDocId, parseBcaEmail } from '../parseBcaEmail';

test('parseBcaEmail parses a BCA QRIS HTML alert into integer IDR and UTC Date', () => {
  const subject = 'Transaksi QRIS Berhasil';
  const html = `
    <html>
      <head><style>.label { font-weight: bold; }</style></head>
      <body>
        <p>Nasabah Yth., berikut adalah detail transaksi QRIS Anda:</p>
        <table>
          <tr><td>Tanggal Transaksi</td><td>: 28/12/2026 14:06:38 WIB</td></tr>
          <tr><td>Sumber Dana</td><td>: Tahapan BCA - 1234567890</td></tr>
          <tr><td>Nama Merchant</td><td>: KOPI KENANGAN</td></tr>
          <tr><td>Nominal</td><td>: Rp 50.000,00</td></tr>
          <tr><td>Biaya Admin</td><td>: Rp 0,00</td></tr>
          <tr><td>Total Pembayaran</td><td>: Rp 50.000,00</td></tr>
          <tr><td>No. Referensi</td><td>: 20261228140638000123</td></tr>
        </table>
      </body>
    </html>
  `;

  const parsed = parseBcaEmail(subject, html);
  assert.ok(parsed, 'Expected QRIS email to parse');
  assert.equal(parsed.amount, 50000);
  assert.equal(parsed.fee, 0);
  assert.equal(parsed.totalAmount, 50000);
  assert.equal(parsed.merchant, 'KOPI KENANGAN');
  assert.equal(parsed.transactionType, 'qris');
  assert.equal(parsed.sourceAccount, 'Tahapan BCA - 1234567890');
  assert.equal(parsed.referenceNo, '20261228140638000123');
  assert.equal(parsed.occurredAt.toISOString(), '2026-12-28T07:06:38.000Z');
  assert.equal(computeTransactionDocId(parsed), 'ref_20261228140638000123');
});

test('parseBcaEmail parses a BCA Transfer alert with fee and Indonesian month', () => {
  const subject = 'Bukti Transaksi Transfer Berhasil';
  const text = `
    Tanggal Transaksi : 28 Des 2026 09:15:00 WIB
    Dari Rekening     : BCA - 1234567890
    Penerima          : BUDI SANTOSO
    Nominal Transfer  : Rp 1.250.000,00
    Biaya Admin       : Rp 2.500,00
    Total Debet       : Rp 1.252.500,00
    Nomor Referensi   : FT263620001234
  `;

  const parsed = parseBcaEmail(subject, text);
  assert.ok(parsed, 'Expected transfer email to parse');
  assert.equal(parsed.amount, 1250000);
  assert.equal(parsed.fee, 2500);
  assert.equal(parsed.totalAmount, 1252500);
  assert.equal(parsed.merchant, 'BUDI SANTOSO');
  assert.equal(parsed.transactionType, 'transfer');
  assert.equal(parsed.sourceAccount, 'BCA - 1234567890');
  assert.equal(parsed.referenceNo, 'FT263620001234');
  assert.equal(parsed.occurredAt.toISOString(), '2026-12-28T02:15:00.000Z');
  assert.equal(computeTransactionDocId(parsed), 'ref_FT263620001234');
});

test('parseBcaEmail falls back to deterministic hash when referenceNo is missing', () => {
  const subject = 'Transaksi Top Up Berhasil';
  const text = `
    Tanggal : 2026-12-28 11:00:00 WIB
    Penyedia Jasa : GOPAY CUSTOMER
    Nominal : IDR 100.000
    Biaya : Rp 1.000
  `;

  const parsed1 = parseBcaEmail(subject, text);
  const parsed2 = parseBcaEmail(subject, text);
  assert.ok(parsed1 && parsed2);
  assert.equal(parsed1.transactionType, 'topup');
  assert.equal(parsed1.totalAmount, 101000);
  assert.equal(parsed1.referenceNo, null);

  const id1 = computeTransactionDocId(parsed1);
  const id2 = computeTransactionDocId(parsed2);
  assert.match(id1, /^hash_[0-9a-f]{32}$/);
  assert.equal(id1, id2);
});

test('parseBcaEmail returns null for non-transaction emails', () => {
  const result = parseBcaEmail(
    'Promo Spesial Kartu Kredit BCA',
    '<p>Nikmati diskon 50% di merchant pilihan!</p>',
  );
  assert.equal(result, null);
});

test('encryptToken/decryptToken and OAuth state signing round-trip', () => {
  process.env.TOKEN_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const secret = '1//0gRefreshTokenExample';
  const encrypted = encryptToken(secret);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptToken(encrypted), secret);

  const state = signOAuthState('user-123');
  const verified = verifyOAuthState(state);
  assert.equal(verified.uid, 'user-123');
});
