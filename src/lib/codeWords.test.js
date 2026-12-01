import { describe, expect, it } from 'vitest';
import { hasOwnWords, sayCode } from './codeWords';
import { sayEnum } from '@/components/ops/OpsBits';
import { words } from '@/components/system/parts';

describe('server codes as words', () => {
  it('a cedi payout is mobile money, never cash (the FIAT rail is mobile money)', () => {
    expect(sayCode('FIAT')).toBe('Mobile money');
    expect(sayCode('WITHDRAWAL_FIAT')).toBe('Cedi withdrawal');
    expect(sayCode('DEPOSIT_FIAT')).toBe('Cedi deposit');
    for (const say of [sayCode, sayEnum, words]) {
      for (const code of ['FIAT', 'WITHDRAWAL_FIAT', 'DEPOSIT_FIAT']) expect(say(code)).not.toMatch(/cash/i);
    }
  });

  it('acronyms stay in capitals, the same in every helper', () => {
    for (const say of [sayCode, sayEnum, words]) {
      expect(say('KYC_PENDING')).toBe('KYC pending');
      expect(say('P2P_TRADE')).toBe('P2P trade');
      expect(say('BINANCE_ID')).toBe('Binance ID');
      expect(say('MTN_MOMO')).toBe('MTN MoMo');
    }
  });

  it('plain codes read as a sentence', () => {
    expect(sayCode('SUPER_ADMIN')).toBe('Super admin');
    expect(sayCode('FROZEN_DISPUTE')).toBe('Frozen in a dispute');
    expect(hasOwnWords('FROZEN_DISPUTE')).toBe(true);
    expect(hasOwnWords('SUPER_ADMIN')).toBe(false);
  });

  it('each helper keeps its own rule for what is not a code', () => {
    expect(sayEnum('Kwame Mensah')).toBe('Kwame Mensah');
    expect(sayEnum('GCB')).toBe('GCB');
    expect(sayEnum('')).toBe('');
    expect(words(null)).toBe('—');
  });
});
