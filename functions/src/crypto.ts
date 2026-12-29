import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const STATE_TTL_MS = 10 * 60 * 1000;

/**
 * Resolves the 32-byte symmetric key from `TOKEN_ENCRYPTION_KEY` (64-char hex or base64).
 */
export function getEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new Error('TOKEN_ENCRYPTION_KEY environment variable is not set.');
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32) {
    return b64;
  }

  throw new Error(
    'TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64.',
  );
}

/**
 * Encrypts a sensitive token string using AES-256-GCM.
 */
export function encryptToken(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    'v1',
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

/**
 * Decrypts an AES-256-GCM encrypted token string produced by `encryptToken`.
 */
export function decryptToken(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted token format.');
  }

  const [, ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

interface OAuthStatePayload {
  uid: string;
  nonce: string;
  exp: number;
}

/**
 * Creates an HMAC-SHA256 signed OAuth2 `state` parameter bound to a Firebase `uid`.
 */
export function signOAuthState(uid: string): string {
  const payload: OAuthStatePayload = {
    uid,
    nonce: randomBytes(16).toString('hex'),
    exp: Date.now() + STATE_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getEncryptionKey())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed OAuth2 `state` parameter and returns its `uid`.
 */
export function verifyOAuthState(state: string): { uid: string } {
  const dotIdx = state.indexOf('.');
  if (dotIdx <= 0) {
    throw new Error('Malformed OAuth state.');
  }

  const encoded = state.slice(0, dotIdx);
  const sig = state.slice(dotIdx + 1);
  const expectedSig = createHmac('sha256', getEncryptionKey())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    throw new Error('Invalid OAuth state signature.');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as OAuthStatePayload;

  if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
    throw new Error('OAuth state has expired.');
  }

  return { uid: parsed.uid };
}
