// All encryption/decryption runs entirely in the browser.
// The server only ever sees random salt, an opaque verifier blob, and
// AES-GCM ciphertexts — it never receives the plaintext or the key.

const PBKDF2_ITERATIONS = 310_000; // OWASP PBKDF2-HMAC-SHA-256 minimum (2023)
const SALT_BYTES = 16;
const IV_BYTES = 12; // AES-GCM standard IV size
const VERIFY_PLAINTEXT = 'j-diary-v1-ok';

// ── Helpers ───────────────────────────────────────────────────────────────────

function bufToB64(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

function b64ToBuf(b64) {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

// ── Public API ────────────────────────────────────────────────────────────────

export function generateSalt() {
  return bufToB64(crypto.getRandomValues(new Uint8Array(SALT_BYTES)).buffer);
}

export async function deriveKey(password, saltB64) {
  const raw = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBuf(saltB64), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encrypt(key, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { iv: bufToB64(iv.buffer), ciphertext: bufToB64(ciphertext) };
}

export async function decrypt(key, ivB64, ciphertextB64) {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBuf(ivB64) },
    key,
    b64ToBuf(ciphertextB64),
  );
  return new TextDecoder().decode(plain);
}

export async function createVerifier(key) {
  return encrypt(key, VERIFY_PLAINTEXT);
}

export async function verifyKey(key, ivB64, ciphertextB64) {
  try {
    return (await decrypt(key, ivB64, ciphertextB64)) === VERIFY_PLAINTEXT;
  } catch {
    return false;
  }
}
