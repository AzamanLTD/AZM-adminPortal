// src/lib/codeWords.js
// One way to say a server code in words, for every page.
//
// Review of the redesign (#105) found five helpers saying the same codes
// differently ("Usdc", "Kyc pending", "P2p trade") and calling a cedi payout
// "Cash": the server's FIAT payout method is its mobile-money rail. Each page
// keeps its own rule for what is not a code; the words themselves live here.

import { usdcOn } from './cryptoScope';

/** Codes whose words are not their parts said one by one. */
const SAID = Object.freeze({
  // Payout methods and rails
  MTN_MOMO: 'MTN MoMo',
  MOMO: 'Mobile money',
  MOBILE_MONEY: 'Mobile money',
  FIAT: 'Mobile money',
  TELECEL_CASH: 'Telecel Cash',
  VODAFONE_CASH: 'Vodafone Cash',
  AIRTELTIGO: 'AirtelTigo Money',
  BANK_TRANSFER: 'Bank transfer',
  BINANCE_P2P: 'Binance P2P',
  BINANCE_ID: 'Binance ID',
  BINANCE_PAY: 'Binance Pay',
  TRC20: 'Tron (TRC-20)',
  ERC20: 'Ethereum (ERC-20)',
  BEP20: 'BNB Smart Chain (BEP-20)',
  // Kinds of movement
  DEPOSIT_FIAT: 'Cedi deposit',
  WITHDRAWAL_FIAT: 'Cedi withdrawal',
  DEPOSIT_CRYPTO: 'Crypto deposit',
  WITHDRAWAL_CRYPTO: 'Crypto withdrawal',
  EWA_WITHDRAWAL: 'Earned-wage withdrawal',
  // States and documents
  FROZEN_DISPUTE: 'Frozen in a dispute',
  SMARTESCROW: 'Smart escrow',
  SAVINGSGOAL: 'Savings goal',
  GHANA_CARD: 'Ghana Card',
  NATIONAL_ID: 'National ID',
  DRIVERS_LICENSE: "Driver's licence",
  DRIVERS_LICENCE: "Driver's licence",
});

/** What the same movements are called while USDC is out of the portal (lib/cryptoScope). */
const SAID_IN_CEDIS = Object.freeze({
  DEPOSIT_CRYPTO: 'Wallet deposit',
  WITHDRAWAL_CRYPTO: 'Wallet withdrawal',
});

/** Parts of a code that stay in capitals when said: KYC_PENDING → KYC pending. */
const CAPITALS = new Set(['ai', 'api', 'azm', 'ghs', 'id', 'ip', 'kyb', 'kyc', 'mtn', 'otp', 'p2p', 'qr', 'sms', 'usd', 'usdc']);

/**
 * A server code as words: SUPER_ADMIN → "Super admin", KYC_PENDING →
 * "KYC pending", FIAT → "Mobile money". The caller decides first whether its
 * value is a code at all.
 * @param {string} code
 * @returns {string}
 */
export function sayCode(code) {
  const k = String(code);
  if (!usdcOn() && SAID_IN_CEDIS[k]) return SAID_IN_CEDIS[k];
  if (SAID[k]) return SAID[k];
  const s = k.toLowerCase().split('_').filter(Boolean).map((w) => (CAPITALS.has(w) ? w.toUpperCase() : w)).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Whether a code has its own words (not just its parts said one by one). @param {string} code */
export const hasOwnWords = (code) => Object.prototype.hasOwnProperty.call(SAID, String(code));
