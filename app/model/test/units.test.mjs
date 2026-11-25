import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEng, formatEng, SI_PREFIXES } from '../units.js';

describe('units.js — parseEng', () => {
  it('parses numbers and plain numeric strings', () => {
    assert.equal(parseEng(4700), 4700);
    assert.equal(parseEng(0), 0);
    assert.equal(parseEng(-3.3), -3.3);
    assert.equal(parseEng('42'), 42);
    assert.equal(parseEng(' 3.1415 '), 3.1415);
    assert.equal(parseEng('.5'), 0.5);
    assert.equal(parseEng('1e-3'), 1e-3);
    assert.equal(parseEng('2.5E6'), 2.5e6);
    assert.equal(parseEng('\u22125.1V'), -5.1);
  });

  it('parses every SI prefix from CONTRACT §2', () => {
    assert.ok(Math.abs(parseEng('1f') - 1e-15) < 1e-28);
    assert.ok(Math.abs(parseEng('10p') - 10e-12) < 1e-24);
    assert.ok(Math.abs(parseEng('2.2n') - 2.2e-9) < 1e-21);
    assert.ok(Math.abs(parseEng('4.7u') - 4.7e-6) < 1e-18);
    assert.ok(Math.abs(parseEng('4.7µ') - 4.7e-6) < 1e-18);
    assert.ok(Math.abs(parseEng('4.7μ') - 4.7e-6) < 1e-18);
    assert.ok(Math.abs(parseEng('100m') - 0.1) < 1e-12);
    assert.equal(parseEng('4.7k'), 4700);
    assert.equal(parseEng('4.7K'), 4700);
    assert.equal(parseEng('1meg'), 1e6);
    assert.equal(parseEng('1MEG'), 1e6);
    assert.equal(parseEng('2.2M'), 2.2e6);
    assert.equal(parseEng('1.5G'), 1.5e9);
    assert.equal(parseEng('3T'), 3e12);
  });

  it('distinguishes BARQ m (milli) vs M/meg (mega) and f (femto) vs F (Farad)', () => {
    assert.equal(parseEng('10m'), 0.01);
    assert.equal(parseEng('10M'), 10e6);
    assert.equal(parseEng('10meg'), 10e6);
    assert.equal(parseEng('10F'), 10);
    assert.equal(parseEng('10uF'), 1e-5);
    assert.equal(parseEng('10µF'), 1e-5);
    assert.equal(parseEng('100n'), 1e-7);
    assert.ok(Math.abs(parseEng('10f') - 10e-15) < 1e-27);
    assert.ok(Math.abs(parseEng('10fF') - 10e-15) < 1e-27);
  });

  it('parses strings with units and spaces', () => {
    assert.equal(parseEng('4.7 kΩ'), 4700);
    assert.equal(parseEng('100 ohm'), 100);
    assert.equal(parseEng('100 Ω'), 100);
    assert.ok(Math.abs(parseEng('10 µF') - 1e-5) < 1e-18);
    assert.equal(parseEng('1 MHz'), 1e6);
    assert.equal(parseEng('5.1 V'), 5.1);
    assert.equal(parseEng('500 ms'), 0.5);
    assert.equal(parseEng('10 H'), 10);
    assert.equal(parseEng('250 mA'), 0.25);
  });

  it('parses shorthand notation like 4k7 and 4R7', () => {
    assert.equal(parseEng('4k7'), 4700);
    assert.equal(parseEng('2M2'), 2.2e6);
    assert.ok(Math.abs(parseEng('1u5') - 1.5e-6) < 1e-18);
    assert.equal(parseEng('4k7Ω'), 4700);
    assert.equal(parseEng('4R7'), 4.7);
    assert.equal(parseEng('0R5Ω'), 0.5);
  });

  it('returns NaN for invalid inputs', () => {
    assert.ok(Number.isNaN(parseEng('')));
    assert.ok(Number.isNaN(parseEng('   ')));
    assert.ok(Number.isNaN(parseEng('abc')));
    assert.ok(Number.isNaN(parseEng('10xyz')));
    assert.ok(Number.isNaN(parseEng(NaN)));
    assert.ok(Number.isNaN(parseEng(Infinity)));
    assert.ok(Number.isNaN(parseEng(null)));
    assert.ok(Number.isNaN(parseEng(undefined)));
  });

  it('exports SI_PREFIXES table', () => {
    assert.equal(SI_PREFIXES.k, 1e3);
    assert.equal(SI_PREFIXES.m, 1e-3);
    assert.equal(SI_PREFIXES.M, 1e6);
    assert.equal(SI_PREFIXES.meg, 1e6);
  });
});

describe('units.js — formatEng', () => {
  it('formats standard values with 3 sig figs per CONTRACT §2', () => {
    assert.equal(formatEng(4700, 'Ω'), '4.7 kΩ');
    assert.equal(formatEng(4700, ''), '4.7k');
    assert.equal(formatEng(1000, 'Ω'), '1 kΩ');
    assert.equal(formatEng(1234, 'Ω'), '1.23 kΩ');
    assert.equal(formatEng(1236, 'Ω'), '1.24 kΩ');
    assert.equal(formatEng(0, 'V'), '0 V');
    assert.equal(formatEng(0), '0');
    assert.equal(formatEng(-0.0047, 'A'), '-4.7 mA');
    assert.equal(formatEng(1e-6, 'F'), '1 µF');
    assert.equal(formatEng(1e-6, 'F', { ascii: true }), '1 uF');
    assert.equal(formatEng(1e6, 'Ω'), '1 MΩ');
    assert.equal(formatEng(10e-12, 'F'), '10 pF');
    assert.equal(formatEng(15e-15, 'F'), '15 fF');
    assert.equal(formatEng(2.4e9, 'Hz'), '2.4 GHz');
    assert.equal(formatEng(1.2e12, 'Ω'), '1.2 TΩ');
  });

  it('handles rounding across scale boundaries', () => {
    assert.equal(formatEng(999.9, 'Ω'), '1 kΩ');
    assert.equal(formatEng(0.9999, 'V'), '1 V');
  });

  it('handles non-finite and extreme values cleanly', () => {
    assert.equal(formatEng(NaN, 'V'), 'NaN V');
    assert.equal(formatEng(Infinity, 'Ω'), '∞ Ω');
    assert.equal(formatEng(-Infinity, 'V'), '-∞ V');
    assert.equal(formatEng(1e-18, 'A'), '1e-18 A');
    assert.equal(formatEng(1e16, 'Ω'), '1e+16 Ω');
  });

  it('round-trips formatted values through parseEng', () => {
    const samples = [1e-15, 22e-12, 4.7e-9, 100e-6, 3.3e-3, 47, 4700, 1.5e6, 2.4e9, -12.5];
    for (const v of samples) {
      const formatted = formatEng(v, 'Ω', 4);
      const parsed = parseEng(formatted);
      assert.ok(Math.abs(parsed - v) / Math.abs(v) < 1e-3, `round-trip failed for ${v} -> "${formatted}" -> ${parsed}`);
    }
  });
});
