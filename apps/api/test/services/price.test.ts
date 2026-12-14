import { describe, it, expect } from 'vitest';
import {
  parseStroops,
  resolvePaperPriceStroops,
  resolvePaperPriceUsdc,
  usdcToStroops,
} from '@paperpay/shared';

describe('price helpers (E2)', () => {
  describe('usdcToStroops', () => {
    it('converts USDC to stroops with 7 decimals', () => {
      expect(usdcToStroops(0.5)).toBe('5000000');
      expect(usdcToStroops(0.05)).toBe('500000');
      expect(usdcToStroops(2)).toBe('20000000');
      expect(usdcToStroops(0.75)).toBe('7500000');
    });
  });

  describe('resolvePaperPriceUsdc', () => {
    it('keeps a price inside the allowed range', () => {
      expect(resolvePaperPriceUsdc(0.5)).toBe(0.5);
      expect(resolvePaperPriceUsdc(0.05)).toBe(0.05);
      expect(resolvePaperPriceUsdc(2)).toBe(2);
    });

    it('clamps a price below the minimum up to 0.05', () => {
      expect(resolvePaperPriceUsdc(0.01)).toBe(0.05);
    });

    it('clamps a price above the maximum down to 2.00', () => {
      expect(resolvePaperPriceUsdc(5)).toBe(2);
      expect(resolvePaperPriceUsdc(39.95)).toBe(2);
    });

    it('falls back to the default (0.50) for missing or invalid values', () => {
      expect(resolvePaperPriceUsdc(undefined)).toBe(0.5);
      expect(resolvePaperPriceUsdc(null)).toBe(0.5);
      expect(resolvePaperPriceUsdc(0)).toBe(0.5);
      expect(resolvePaperPriceUsdc(-1)).toBe(0.5);
      expect(resolvePaperPriceUsdc(NaN)).toBe(0.5);
      expect(resolvePaperPriceUsdc('abc')).toBe(0.5);
    });
  });

  describe('resolvePaperPriceStroops', () => {
    it('resolves and converts in one step, always within the band', () => {
      expect(resolvePaperPriceStroops(0.5)).toBe('5000000');
      expect(resolvePaperPriceStroops(0.75)).toBe('7500000');
      expect(resolvePaperPriceStroops(0.01)).toBe('500000'); // clamped to min
      expect(resolvePaperPriceStroops(5)).toBe('20000000'); // clamped to max
      expect(resolvePaperPriceStroops(undefined)).toBe('5000000'); // default
    });
  });

  describe('parseStroops', () => {
    it('parses a Stellar decimal amount to stroops', () => {
      expect(parseStroops('0.5000000')).toBe(5000000n);
      expect(parseStroops('0.75')).toBe(7500000n);
      expect(parseStroops('2')).toBe(20000000n);
    });

    it('returns null for an invalid amount', () => {
      expect(parseStroops('0.50000001')).toBeNull(); // more than 7 decimals
      expect(parseStroops('abc')).toBeNull();
      expect(parseStroops(undefined)).toBeNull();
    });
  });
});
