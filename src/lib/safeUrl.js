// src/lib/safeUrl.js
// =============================================================================
// The one gate for a link, a frame or an image whose address came from the
// server (a document a business sent, a payment proof, a website, a file in a
// chat). Whoever wrote that address may have written `javascript:` into it.
//
// An address is kept only when it parses as an absolute web address over
// https or http. Everything else is refused: other schemes (javascript:,
// data:, vbscript:, file:, blob:), an address with no scheme of its own (a
// relative path, or a protocol-relative //host that would borrow the page's),
// and anything that does not parse. The address handed back is the parsed
// one, so what is checked is what is used.
//
// One narrow exception, asked for by name: an image the server drew itself
// (the two-step sign-in QR code) arrives as a base64 PNG, JPEG, GIF or WebP
// data address. It is allowed only where `image: true` is passed, and only
// for an <img>, which runs no script.
// =============================================================================

const WEB = new Set(['https:', 'http:']);
const IMAGE_DATA = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/]+=*$/i;

/**
 * The address, if it is safe to put in an href, a src or a frame; otherwise null.
 * @param {unknown} value
 * @param {{ image?: boolean }} [opts]   image: also allow a base64 raster image data address
 * @returns {string | null}
 */
export function safeUrl(value, opts = {}) {
  if (typeof value !== 'string') return null;
  // The URL parser itself drops leading and trailing spaces and control
  // characters and every tab and newline inside, as a browser does, so a
  // scheme hidden behind them is still seen for what it is.
  const text = value.trim();
  if (!text) return null;
  if (opts.image && IMAGE_DATA.test(text)) return text;
  let parsed;
  try {
    // No base: an address without its own scheme does not parse, and is refused.
    parsed = new URL(text);
  } catch {
    return null;
  }
  if (!WEB.has(parsed.protocol)) return null;
  if (!parsed.hostname) return null;
  return parsed.href;
}
