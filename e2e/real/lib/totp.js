// e2e/real/lib/totp.js
// Authenticator codes (RFC 6238: HMAC-SHA1, 6 digits, 30-second steps), as
// the backend's speakeasy checks them. Test infrastructure only.

import { createHmac } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;

/** @param {string} text base32, as the server hands it out */
function base32(text) {
  const clean = text.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = '';
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('Not a base32 secret.');
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** The step (counter) for an instant. @param {number} [ms] */
export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

/**
 * The code for one step.
 * @param {string} secret base32
 * @param {number} step
 */
export function codeForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 0x0f;
  const n = ((mac[at] & 0x7f) << 24) | (mac[at + 1] << 16) | (mac[at + 2] << 8) | mac[at + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/** The code an authenticator shows now. @param {string} secret */
export const codeNow = (secret) => codeForStep(secret, stepAt());

/**
 * A code the server will accept that no earlier call has handed out: the
 * server takes the current step and one either side, and refuses a step it
 * has already seen. Waits for the next step when all three are spent.
 * @param {string} secret
 * @param {Set<number>} spent steps already used (updated)
 */
export async function freshCode(secret, spent) {
  for (;;) {
    const now = stepAt();
    for (const step of [now, now + 1]) {
      if (!spent.has(step)) {
        spent.add(step);
        return codeForStep(secret, step);
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** A six-digit code that is not this secret's code at any step the server would take now. @param {string} secret */
export function wrongCode(secret) {
  const now = stepAt();
  const near = new Set([now - 1, now, now + 1].map((s) => codeForStep(secret, s)));
  for (let n = 123456; ; n = (n + 7919) % 1_000_000) {
    const c = String(n).padStart(6, '0');
    if (!near.has(c)) return c;
  }
}
