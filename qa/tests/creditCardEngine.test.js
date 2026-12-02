/**
 * QA Tests — creditCardEngine.js
 * Testando: generateCreditCardInstallments, calculateCardTotals
 * Dados 100% fictícios
 */

import { describe, it, expect } from 'vitest';
import {
  generateCreditCardInstallments,
  calculateCardTotals,
  deriveCardLimits,
} from '../../src/lib/creditCardEngine.js';

// ─────────────────────────── Helpers ───────────────────────────
const CARD_STD = { id: 'card-001', closingDay: 10, dueDay: 20 };       // fecha dia 10, vence dia 20
const CARD_FLIP = { id: 'card-002', closingDay: 28, dueDay: 5 };        // fecha dia 28, vence dia 5 (dueDay < closingDay → avança mês extra)
const CARD_NO_CLOSING = { id: 'card-003', dueDay: 15 };                  // sem closingDay → usa default=1

function purchase(overrides = {}) {
  return {
    date: '2025-06-05',
    payee: 'Loja Fictícia',
    product: 'Produto Teste',
    category: 'Outros',
    totalValue: 100,
    installmentsCount: 1,
    cardId: CARD_STD.id,
    ...overrides,
  };
}

function sumInstallments(installments) {
  return Math.round(installments.reduce((acc, t) => acc + t.value, 0) * 100) / 100;
}

// ─────────────────────────── generateCreditCardInstallments ───────────────────────────
describe('generateCreditCardInstallments', () => {

  // ── Compra ANTES do fechamento ──────────────────────────────────
  describe('compra ANTES do fechamento (pDay < closingDay)', () => {
    it('1x: fatura vence no mesmo mês (data 2025-06-05, fecha dia 10, vence dia 20)', () => {
      const result = generateCreditCardInstallments(
        purchase({ date: '2025-06-05', installmentsCount: 1, totalValue: 100 }),
        CARD_STD
      );
      expect(result).toHaveLength(1);
      // pDay=5 < closingDay=10 → fatura do mês de junho, vence dia 20/junho/2025
      // dueDay(20) >= closingDay(10) → NÃO avança mês extra
      expect(result[0].date).toBe('2025-06-20');
      expect(result[0].value).toBe(100);
    });

    it('12x: 12 parcelas, vencimento mensal correto', () => {
      const result = generateCreditCardInstallments(
        purchase({ date: '2025-06-05', installmentsCount: 12, totalValue: 1200 }),
        CARD_STD
      );
      expect(result).toHaveLength(12);
      expect(result[0].date).toBe('2025-06-20');
      expect(result[11].date).toBe('2026-05-20');
      expect(result.every(t => t.value === 100)).toBe(true);
    });

    it('24x: 24 parcelas, todas com valor correto', () => {
      const result = generateCreditCardInstallments(
        purchase({ date: '2025-01-05', installmentsCount: 24, totalValue: 2400 }),
        CARD_STD
      );
      expect(result).toHaveLength(24);
      expect(result[0].date).toBe('2025-01-20');
      expect(result[23].date).toBe('2026-12-20');
      expect(result.every(t => t.value === 100)).toBe(true);
    });
  });

  // ── Compra NO dia do fechamento ───────────────────────────────
  it('compra NO dia do fechamento: parcelas vão para mês seguinte', () => {
    // date=2025-06-10, closingDay=10 → pDay >= closingDay → avança para julho
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-06-10', installmentsCount: 1 }),
      CARD_STD
    );
    expect(result).toHaveLength(1);
    // dueDay=20 >= closingDay=10 → não avança mês extra
    expect(result[0].date).toBe('2025-07-20');
  });

  // ── Compra DEPOIS do fechamento ───────────────────────────────
  it('compra DEPOIS do fechamento: parcelas vão para mês seguinte', () => {
    // date=2025-06-15, closingDay=10 → pDay >= closingDay → próxima fatura julho
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-06-15', installmentsCount: 1 }),
      CARD_STD
    );
    expect(result).toHaveLength(1);
    expect(result[0].date).toBe('2025-07-20');
  });

  // ── Fechamento 28, vencimento 05 (dueDay < closingDay — avança mês extra) ─────
  describe('fechamento dia 28, vencimento dia 05 (dueDay < closingDay)', () => {
    it('compra ANTES do fechamento (dia 15/jan): avança dois meses (fevereiro + mês extra = março/05)', () => {
      // pDay=15 < closingDay=28 → fatura fecha em janeiro
      // dueDay=5 < closingDay=28 → avança +1 mês extra → vence dia 05/fevereiro/2025
      const result = generateCreditCardInstallments(
        purchase({ date: '2025-01-15', installmentsCount: 1, cardId: CARD_FLIP.id }),
        CARD_FLIP
      );
      expect(result).toHaveLength(1);
      // Mês 0 (janeiro) + dueDay<closingDay → invoiceMonth = 1 (fevereiro), vence dia 05
      expect(result[0].date).toBe('2025-02-05');
    });

    it('compra DEPOIS do fechamento (dia 29/jan): avança meses corretamente', () => {
      // pDay=29 >= closingDay=28 → avança +1 → fatura fevereiro
      // dueDay=5 < closingDay=28 → avança mais +1 → vence dia 05/março
      const result = generateCreditCardInstallments(
        purchase({ date: '2025-01-29', installmentsCount: 1, cardId: CARD_FLIP.id }),
        CARD_FLIP
      );
      expect(result).toHaveLength(1);
      expect(result[0].date).toBe('2025-03-05');
    });
  });

  // ── Virada de ano ────────────────────────────────────────────
  it('virada de ano: compra em dezembro vai para janeiro do próximo ano', () => {
    // date=2025-12-15, closingDay=10 → pDay=15 >= 10 → fatura janeiro 2026
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-12-15', installmentsCount: 1 }),
      CARD_STD
    );
    expect(result).toHaveLength(1);
    expect(result[0].date).toBe('2026-01-20');
  });

  it('parcelas cruzando virada de ano: 3x a partir de novembro', () => {
    // date=2025-11-05, closingDay=10 → pDay=5 < 10 → 1ª fatura novembro 2025
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-11-05', installmentsCount: 3, totalValue: 300 }),
      CARD_STD
    );
    expect(result).toHaveLength(3);
    expect(result[0].date).toBe('2025-11-20');
    expect(result[1].date).toBe('2025-12-20');
    expect(result[2].date).toBe('2026-01-20');
  });

  // ── Fevereiro / ano bissexto ──────────────────────────────────
  it('fevereiro em ano não-bissexto: dueDay=31 vira dia 28', () => {
    const card = { id: 'card-feb', closingDay: 5, dueDay: 31 };
    // date=2025-01-02, pDay=2 < closingDay=5 → 1ª fatura janeiro, dueDay=31
    // fevereiro 2025 tem 28 dias → validDueDay=28
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-01-02', installmentsCount: 2, totalValue: 200, cardId: card.id }),
      card
    );
    expect(result).toHaveLength(2);
    expect(result[0].date).toBe('2025-01-31');
    expect(result[1].date).toBe('2025-02-28');
  });

  it('fevereiro em ano bissexto: dueDay=31 vira dia 29', () => {
    const card = { id: 'card-feb-leap', closingDay: 5, dueDay: 31 };
    // 2024 é bissexto, fevereiro tem 29 dias
    const result = generateCreditCardInstallments(
      purchase({ date: '2024-01-02', installmentsCount: 2, totalValue: 200, cardId: card.id }),
      card
    );
    expect(result).toHaveLength(2);
    expect(result[0].date).toBe('2024-01-31');
    expect(result[1].date).toBe('2024-02-29');
  });

  // ── Soma das parcelas SEMPRE igual ao total ───────────────────
  describe('soma das parcelas = total (sem perda de centavos)', () => {
    it('3x de R$100,00 → soma = 300,00', () => {
      const result = generateCreditCardInstallments(
        purchase({ totalValue: 100, installmentsCount: 3 }),
        CARD_STD
      );
      expect(result).toHaveLength(3);
      expect(sumInstallments(result)).toBe(100);
    });

    it('3x de R$100,01 → soma = 100,01 (primeira parcela absorve resto)', () => {
      const result = generateCreditCardInstallments(
        purchase({ totalValue: 100.01, installmentsCount: 3 }),
        CARD_STD
      );
      expect(result).toHaveLength(3);
      expect(sumInstallments(result)).toBe(100.01);
      // Verifica que o resto foi para a primeira parcela
      const base = Math.floor((100.01 / 3) * 100) / 100; // 33.33
      expect(result[1].value).toBe(base);
      expect(result[2].value).toBe(base);
      expect(result[0].value).toBeCloseTo(100.01 - base * 2, 2);
    });

    it('10x de R$33,33 → soma = 333,30 (correto arredondamento de base)', () => {
      const result = generateCreditCardInstallments(
        purchase({ totalValue: 333.3, installmentsCount: 10 }),
        CARD_STD
      );
      expect(result).toHaveLength(10);
      expect(sumInstallments(result)).toBe(333.3);
    });

    it('centavos: primeira parcela absorve o resto (7 / 3)', () => {
      // 7 / 3 = 2.33 base, resto = 0.01; primeira = 2.34
      const result = generateCreditCardInstallments(
        purchase({ totalValue: 7, installmentsCount: 3 }),
        CARD_STD
      );
      expect(result).toHaveLength(3);
      expect(sumInstallments(result)).toBe(7);
      expect(result[0].value).toBeGreaterThan(result[1].value);
    });
  });

  // ── Casos de borda ────────────────────────────────────────────
  it('totalValue=0 → retorna []', () => {
    expect(generateCreditCardInstallments(purchase({ totalValue: 0 }), CARD_STD)).toEqual([]);
  });

  it('totalValue negativo → retorna []', () => {
    expect(generateCreditCardInstallments(purchase({ totalValue: -50 }), CARD_STD)).toEqual([]);
  });

  it('card=null → retorna []', () => {
    expect(generateCreditCardInstallments(purchase(), null)).toEqual([]);
  });

  it('data de compra impossível → retorna [] em vez de gerar uma data inválida', () => {
    expect(generateCreditCardInstallments(
      purchase({ date: '2025-02-31' }),
      CARD_STD
    )).toEqual([]);
  });

  it('card sem closingDay → usa default=1', () => {
    // CARD_NO_CLOSING não tem closingDay → parseInt(undefined,10) → NaN → default=1
    // date=2025-06-05, pDay=5 >= closingDay=1 → avança para julho
    const result = generateCreditCardInstallments(
      purchase({ date: '2025-06-05', installmentsCount: 1 }),
      CARD_NO_CLOSING
    );
    expect(result).toHaveLength(1);
    // dueDay=15 >= closingDay=1 → não avança mês extra
    expect(result[0].date).toBe('2025-07-15');
  });

});

// ─────────────────────────── calculateCardTotals ───────────────────────────
describe('calculateCardTotals', () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-indexed
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;

  const fmt = (y, m, d) =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const txCurrentPending = {
    id: 't1', cardId: 'card-001', paymentMethod: 'credit', value: 150, status: 'pending',
    date: fmt(year, month, 20)
  };
  const txCurrentPaid = {
    id: 't2', cardId: 'card-001', paymentMethod: 'credit', value: 50, status: 'paid',
    date: fmt(year, month, 20)
  };
  const txNextPending = {
    id: 't3', cardId: 'card-001', paymentMethod: 'credit', value: 200, status: 'pending',
    date: fmt(nextYear, nextMonth, 20)
  };
  const txOtherCard = {
    id: 't4', cardId: 'card-999', paymentMethod: 'credit', value: 999, status: 'pending',
    date: fmt(year, month, 20)
  };
  const txOldPending = {
    id: 't5', cardId: 'card-001', paymentMethod: 'credit', value: 300, status: 'pending',
    date: fmt(year - 1, 1, 20)
  };

  it('card=null retorna zeros', () => {
    expect(calculateCardTotals(null, [])).toEqual({ currentBill: 0, nextBill: 0, totalPending: 0, limitUsed: 0 });
  });

  describe('deriveCardLimits', () => {
    it('derives current and next invoices from installment due dates', () => {
      const card = { id: 'card-invoices', currentBill: 999, nextBill: 999 };
      const derived = deriveCardLimits([card], [
        { id: 'current', cardId: card.id, value: 35, status: 'pending', date: fmt(year, month, 20) },
        { id: 'next', cardId: card.id, value: 15, status: 'pending', date: fmt(nextYear, nextMonth, 20) },
        { id: 'other-card', cardId: 'other', value: 200, status: 'pending', date: fmt(year, month, 20) },
      ])[0];

      expect(derived.currentBill).toBe(35);
      expect(derived.nextBill).toBe(15);
      expect(derived.limitUsed).toBe(50);
    });

    it('derives used limit only from pending installments after payment or deletion', () => {
      const card = { id: 'card-derived', limitUsed: 999 };
      const installments = [
        { id: 'p1', cardId: card.id, paymentMethod: 'credit', value: 30, status: 'pending' },
        { id: 'p2', cardId: card.id, paymentMethod: 'credit', value: 20, status: 'pending' },
      ];

      expect(deriveCardLimits([card], installments)[0].limitUsed).toBe(50);
      expect(deriveCardLimits([card], [{ ...installments[0], status: 'paid' }])[0].limitUsed).toBe(0);
      expect(deriveCardLimits([card], [installments[1]])[0].limitUsed).toBe(20);
    });

    it('counts legacy card installments identified by cardId even when paymentMethod is absent', () => {
      const card = { id: 'card-legacy' };
      expect(deriveCardLimits([card], [
        { id: 'legacy-installment', cardId: card.id, value: 15, status: 'pending' },
      ])[0].limitUsed).toBe(15);
    });
  });

  it('fatura atual inclui paid + pending do mês corrente', () => {
    // currentBill inclui TODAS as transações do mês, independente de status
    const result = calculateCardTotals(CARD_STD, [txCurrentPending, txCurrentPaid]);
    expect(result.currentBill).toBe(200); // 150 + 50
  });

  it('próxima fatura com parcelas pendentes do mês seguinte', () => {
    const result = calculateCardTotals(CARD_STD, [txCurrentPending, txNextPending]);
    expect(result.nextBill).toBe(200);
  });

  it('limitUsed só conta parcelas pendentes (status !== paid)', () => {
    const result = calculateCardTotals(CARD_STD, [txCurrentPending, txCurrentPaid, txNextPending]);
    // totalPending = 150 + 200 = 350 (exclui txCurrentPaid=50)
    expect(result.limitUsed).toBe(350);
    expect(result.totalPending).toBe(350);
  });

  it('transações de outro cartão NÃO entram nos totais', () => {
    const result = calculateCardTotals(CARD_STD, [txCurrentPending, txOtherCard]);
    expect(result.currentBill).toBe(150);
    expect(result.limitUsed).toBe(150);
  });

  it('transações de meses anteriores NÃO entram em currentBill/nextBill mas entram em limitUsed se pendentes', () => {
    const result = calculateCardTotals(CARD_STD, [txOldPending]);
    expect(result.currentBill).toBe(0);
    expect(result.nextBill).toBe(0);
    expect(result.limitUsed).toBe(300); // ainda pending
  });

  it('lista vazia de transações retorna zeros', () => {
    const result = calculateCardTotals(CARD_STD, []);
    expect(result).toEqual({ currentBill: 0, nextBill: 0, totalPending: 0, limitUsed: 0 });
  });
});
