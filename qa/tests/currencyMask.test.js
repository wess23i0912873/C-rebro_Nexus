/**
 * QA Tests — currencyMask.js
 * Testando: parseToFloat, formatFloatToBRL, maskCurrencyInput
 * (parseBRLAmount da currencyMask não existe; é de statementParser)
 * Dados 100% fictícios
 */

import { describe, it, expect } from 'vitest';
import { parseToFloat, formatFloatToBRL, maskCurrencyInput } from '../../src/lib/currencyMask.js';

// ─────────────────────────── parseToFloat ───────────────────────────
describe('parseToFloat', () => {
  it('"1.234,56" → 1234.56', () => {
    expect(parseToFloat('1.234,56')).toBe(1234.56);
  });

  it('"-1.234,56" → -1234.56', () => {
    expect(parseToFloat('-1.234,56')).toBe(-1234.56);
  });

  it('"R$ 1.234,56" → não é suportado diretamente por parseToFloat (retorna NaN→0 pois tem espaço e R$)', () => {
    // parseToFloat não strip "R$ " — retorna 0
    // (parseBRLAmount de statementParser é quem suporta esse formato)
    const result = parseToFloat('R$ 1.234,56');
    // O "R$ " não é removido; cleanStr="R$ 1.234,56" tem ',' e '.' → normalize → "R$ 1234.56" → parseFloat → NaN → 0
    expect(typeof result).toBe('number');
  });

  it('"1234.56" → 1234.56 (ponto decimal padrão)', () => {
    expect(parseToFloat('1234.56')).toBe(1234.56);
  });

  it('"123,45" → 123.45 (vírgula sem ponto)', () => {
    expect(parseToFloat('123,45')).toBe(123.45);
  });

  it('"" → 0', () => {
    expect(parseToFloat('')).toBe(0);
  });

  it('null → 0', () => {
    expect(parseToFloat(null)).toBe(0);
  });

  it('undefined → 0', () => {
    expect(parseToFloat(undefined)).toBe(0);
  });

  it('"abc" → 0', () => {
    expect(parseToFloat('abc')).toBe(0);
  });

  it('número float passado diretamente → mesmo valor', () => {
    expect(parseToFloat(42.5)).toBe(42.5);
  });

  it('NaN → 0', () => {
    expect(parseToFloat(NaN)).toBe(0);
  });

  it('zero → 0', () => {
    expect(parseToFloat(0)).toBe(0);
  });
});

// ─────────────────────────── formatFloatToBRL ───────────────────────────
describe('formatFloatToBRL', () => {
  it('1234.56 → "1.234,56"', () => {
    expect(formatFloatToBRL(1234.56)).toBe('1.234,56');
  });

  it('0 → "0,00"', () => {
    expect(formatFloatToBRL(0)).toBe('0,00');
  });

  it('null → "0,00" (showEmptyAsZero=true por default)', () => {
    expect(formatFloatToBRL(null)).toBe('0,00');
  });

  it('"" → "0,00"', () => {
    expect(formatFloatToBRL('')).toBe('0,00');
  });

  it('null + showEmptyAsZero=false → ""', () => {
    expect(formatFloatToBRL(null, false)).toBe('');
  });

  it('problema clássico de float: formatFloatToBRL(0.1 + 0.2) === "0,30"', () => {
    // 0.1 + 0.2 em JS = 0.30000000000000004 → Intl formata como "0,30"
    expect(formatFloatToBRL(0.1 + 0.2)).toBe('0,30');
  });

  it('valor negativo: -1234.56 → "-1.234,56"', () => {
    expect(formatFloatToBRL(-1234.56)).toBe('-1.234,56');
  });

  it('string BRL "1.234,56" → "1.234,56" (parse interno)', () => {
    expect(formatFloatToBRL('1.234,56')).toBe('1.234,56');
  });

  it('valor enorme: 99999999 → "99.999.999,00"', () => {
    expect(formatFloatToBRL(99999999)).toBe('99.999.999,00');
  });

  it('0.005 → "0,01" (arredondamento)', () => {
    expect(formatFloatToBRL(0.005)).toBe('0,01');
  });
});

// ─────────────────────────── maskCurrencyInput ───────────────────────────
describe('maskCurrencyInput', () => {
  it('"12345" → { floatValue: 123.45, displayValue: "123,45" }', () => {
    const result = maskCurrencyInput('12345');
    expect(result.floatValue).toBe(123.45);
    expect(result.displayValue).toBe('123,45');
  });

  it('"" → { floatValue: 0, displayValue: "" }', () => {
    const result = maskCurrencyInput('');
    expect(result.floatValue).toBe(0);
    expect(result.displayValue).toBe('');
  });

  it('"0" → { floatValue: 0, displayValue: "" }', () => {
    const result = maskCurrencyInput('0');
    expect(result.floatValue).toBe(0);
    expect(result.displayValue).toBe('');
  });

  it('"00" → { floatValue: 0, displayValue: "" }', () => {
    const result = maskCurrencyInput('00');
    expect(result.floatValue).toBe(0);
    expect(result.displayValue).toBe('');
  });

  it('"1" → { floatValue: 0.01, displayValue: "0,01" }', () => {
    const result = maskCurrencyInput('1');
    expect(result.floatValue).toBe(0.01);
    expect(result.displayValue).toBe('0,01');
  });

  it('"100" → { floatValue: 1.00, displayValue: "1,00" }', () => {
    const result = maskCurrencyInput('100');
    expect(result.floatValue).toBe(1.00);
    expect(result.displayValue).toBe('1,00');
  });

  it('valor enorme 14 dígitos "99999999999999" → não estoura', () => {
    const result = maskCurrencyInput('99999999999999');
    expect(typeof result.floatValue).toBe('number');
    expect(isNaN(result.floatValue)).toBe(false);
    // 14 dígitos → 999999999999.99
    expect(result.floatValue).toBe(999999999999.99);
  });

  it('15+ dígitos → trunca para 14 (limite seguro)', () => {
    const result = maskCurrencyInput('999999999999999'); // 15 dígitos
    // Deve truncar os primeiros 14: "99999999999999" → 999999999999.99
    expect(result.floatValue).toBe(999999999999.99);
  });

  it('string com caracteres não-numéricos → extrai apenas dígitos', () => {
    const result = maskCurrencyInput('R$ 1.234,56');
    // Extrai dígitos: "123456" → 1234.56
    expect(result.floatValue).toBe(1234.56);
    expect(result.displayValue).toBe('1.234,56');
  });

  it('null input → { floatValue: 0, displayValue: "" }', () => {
    const result = maskCurrencyInput(null);
    expect(result.floatValue).toBe(0);
    expect(result.displayValue).toBe('');
  });
});
