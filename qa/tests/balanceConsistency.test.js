/**
 * QA Tests — balanceConsistency.test.js
 * Simulação de sequência de operações de saldo em conta fictícia
 * Saldo inicial: R$ 1.000,00
 * Dados 100% fictícios
 */

import { describe, it, expect, beforeEach } from 'vitest';

// ─────────────────────────── Engine de Saldo Local ───────────────────────────
// Lógica simplificada que replica o comportamento esperado do App
// (sem React hooks — apenas funções puras para cálculo de saldo)

/**
 * Calcula o saldo real de uma conta a partir de suas transações pagas.
 * - receita paga → soma
 * - despesa paga → subtrai
 * - transferência paga → subtrai da conta de origem (simulado como despesa neste contexto)
 */
function computeBalance(initialBalance, transactions, accountId) {
  let balance = initialBalance;

  for (const tx of transactions) {
    if (tx.accountId !== accountId) continue;
    if (tx.status !== 'paid') continue;
    if (tx.paymentMethod === 'credit') continue; // crédito não afeta saldo bancário

    if (tx.type === 'receita') {
      balance += tx.value;
    } else if (tx.type === 'despesa') {
      balance -= tx.value;
    } else if (tx.type === 'transferencia') {
      // Para conta de origem: subtrai
      balance -= tx.value;
    }
  }

  return Math.round(balance * 100) / 100;
}

/**
 * Marca uma transação como paga
 */
function markAsPaid(transactions, txId) {
  return transactions.map(tx => tx.id === txId ? { ...tx, status: 'paid' } : tx);
}

/**
 * Remove uma transação
 */
function deleteTransaction(transactions, txId) {
  return transactions.filter(tx => tx.id !== txId);
}

/**
 * Edita o valor de uma transação paga
 */
function editTransactionValue(transactions, txId, newValue) {
  return transactions.map(tx => tx.id === txId ? { ...tx, value: newValue } : tx);
}

// ─────────────────────────── Fixtures ───────────────────────────
const ACCOUNT_ID = 'acc-ficticio-001';
const INITIAL_BALANCE = 1000.00;

// ─────────────────────────── Testes ───────────────────────────
describe('balanceConsistency — simulação de operações sequenciais', () => {

  let transactions;

  beforeEach(() => {
    // Começa sem transações (saldo inicial = fixo R$1.000,00)
    transactions = [];
  });

  it('1. adicionar 5 receitas pagas → saldo cresce corretamente', () => {
    // 5 receitas pagas: 500, 300, 200, 150, 100 = 1250 total de receitas
    const receitas = [
      { id: 'rx-001', accountId: ACCOUNT_ID, type: 'receita', value: 500, status: 'paid', paymentMethod: 'debit', description: 'Salário Fictício' },
      { id: 'rx-002', accountId: ACCOUNT_ID, type: 'receita', value: 300, status: 'paid', paymentMethod: 'debit', description: 'Freelance Fictício' },
      { id: 'rx-003', accountId: ACCOUNT_ID, type: 'receita', value: 200, status: 'paid', paymentMethod: 'debit', description: 'Dividendos Fictícios' },
      { id: 'rx-004', accountId: ACCOUNT_ID, type: 'receita', value: 150, status: 'paid', paymentMethod: 'debit', description: 'Aluguel Recebido Fictício' },
      { id: 'rx-005', accountId: ACCOUNT_ID, type: 'receita', value: 100, status: 'paid', paymentMethod: 'debit', description: 'Venda Artigo Fictício' },
    ];
    transactions.push(...receitas);

    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    // 1000 + 500 + 300 + 200 + 150 + 100 = 2250
    expect(balance).toBe(2250.00);
  });

  it('2. adicionar 5 receitas + 3 despesas pagas → saldo correto', () => {
    const receitas = [
      { id: 'rx-001', accountId: ACCOUNT_ID, type: 'receita', value: 500, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-002', accountId: ACCOUNT_ID, type: 'receita', value: 300, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-003', accountId: ACCOUNT_ID, type: 'receita', value: 200, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-004', accountId: ACCOUNT_ID, type: 'receita', value: 150, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-005', accountId: ACCOUNT_ID, type: 'receita', value: 100, status: 'paid', paymentMethod: 'debit' },
    ];
    const despesas = [
      { id: 'dx-001', accountId: ACCOUNT_ID, type: 'despesa', value: 350, status: 'paid', paymentMethod: 'debit', description: 'Aluguel Fictício' },
      { id: 'dx-002', accountId: ACCOUNT_ID, type: 'despesa', value: 120, status: 'paid', paymentMethod: 'debit', description: 'Supermercado Fictício' },
      { id: 'dx-003', accountId: ACCOUNT_ID, type: 'despesa', value: 80, status: 'paid', paymentMethod: 'debit', description: 'Conta de Luz Fictícia' },
    ];
    transactions.push(...receitas, ...despesas);

    // 1000 + 1250 receitas - 550 despesas = 1700
    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balance).toBe(1700.00);
  });

  it('3. adicionar transferências pagas → subtraem do saldo', () => {
    const transferencias = [
      { id: 'tr-001', accountId: ACCOUNT_ID, type: 'transferencia', value: 400, status: 'paid', paymentMethod: 'debit', description: 'Transferência para Poupança Fictícia' },
      { id: 'tr-002', accountId: ACCOUNT_ID, type: 'transferencia', value: 200, status: 'paid', paymentMethod: 'debit', description: 'Transferência Emergência Fictícia' },
    ];
    transactions.push(...transferencias);

    // 1000 - 400 - 200 = 400
    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balance).toBe(400.00);
  });

  it('4. despesa pendente não afeta saldo; ao marcar como paga → afeta', () => {
    const despendente = {
      id: 'dp-001', accountId: ACCOUNT_ID, type: 'despesa', value: 200, status: 'pending',
      paymentMethod: 'debit', description: 'Conta Pendente Fictícia'
    };
    transactions.push(despendente);

    const balanceAntes = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceAntes).toBe(1000.00); // pendente não afeta

    // Marca como paga
    transactions = markAsPaid(transactions, 'dp-001');
    const balanceDepois = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceDepois).toBe(800.00); // 1000 - 200
  });

  it('5. excluir receita paga → saldo diminui', () => {
    const receita = {
      id: 'rx-del', accountId: ACCOUNT_ID, type: 'receita', value: 500, status: 'paid',
      paymentMethod: 'debit', description: 'Receita a Excluir Fictícia'
    };
    transactions.push(receita);

    const balanceAntes = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceAntes).toBe(1500.00);

    transactions = deleteTransaction(transactions, 'rx-del');
    const balanceDepois = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceDepois).toBe(1000.00); // volta ao inicial
  });

  it('6. editar valor de despesa paga → saldo ajustado', () => {
    const despesa = {
      id: 'dx-edit', accountId: ACCOUNT_ID, type: 'despesa', value: 100, status: 'paid',
      paymentMethod: 'debit', description: 'Despesa Editada Fictícia'
    };
    transactions.push(despesa);

    const balanceAntes = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceAntes).toBe(900.00); // 1000 - 100

    transactions = editTransactionValue(transactions, 'dx-edit', 250); // foi R$ 250 e não R$ 100
    const balanceDepois = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balanceDepois).toBe(750.00); // 1000 - 250
  });

  it('7. SEQUÊNCIA COMPLETA — saldo calculado manualmente = saldo do motor', () => {
    // Sequência:
    // + 5 receitas pagas: 500, 300, 200, 150, 100   → +1250
    // - 3 despesas pagas: 350, 120, 80               → -550
    // - 2 transferências pagas: 400, 200             → -600
    // → saldo após: 1000 + 1250 - 550 - 600 = 1100
    // Marcar despesa pendente R$ 60 como paga        → -60
    // → saldo: 1040
    // Excluir receita paga R$ 150                    → -150
    // → saldo: 890
    // Editar despesa paga: de R$ 80 para R$ 180      → -100 extra
    // → saldo FINAL esperado: 790

    const receitas = [
      { id: 'rx-001', accountId: ACCOUNT_ID, type: 'receita', value: 500, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-002', accountId: ACCOUNT_ID, type: 'receita', value: 300, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-003', accountId: ACCOUNT_ID, type: 'receita', value: 200, status: 'paid', paymentMethod: 'debit' },
      { id: 'rx-004', accountId: ACCOUNT_ID, type: 'receita', value: 150, status: 'paid', paymentMethod: 'debit' }, // será excluída
      { id: 'rx-005', accountId: ACCOUNT_ID, type: 'receita', value: 100, status: 'paid', paymentMethod: 'debit' },
    ];
    const despesas = [
      { id: 'dx-001', accountId: ACCOUNT_ID, type: 'despesa', value: 350, status: 'paid', paymentMethod: 'debit' },
      { id: 'dx-002', accountId: ACCOUNT_ID, type: 'despesa', value: 120, status: 'paid', paymentMethod: 'debit' },
      { id: 'dx-003', accountId: ACCOUNT_ID, type: 'despesa', value: 80, status: 'paid', paymentMethod: 'debit' }, // será editada para 180
    ];
    const transferencias = [
      { id: 'tr-001', accountId: ACCOUNT_ID, type: 'transferencia', value: 400, status: 'paid', paymentMethod: 'debit' },
      { id: 'tr-002', accountId: ACCOUNT_ID, type: 'transferencia', value: 200, status: 'paid', paymentMethod: 'debit' },
    ];
    const despendente = {
      id: 'dp-pend', accountId: ACCOUNT_ID, type: 'despesa', value: 60, status: 'pending', paymentMethod: 'debit'
    };

    transactions.push(...receitas, ...despesas, ...transferencias, despendente);

    // Passo 1: verificar saldo antes das mutações
    // 1000 + 1250 - 550 - 600 = 1100 (despendente ainda pending)
    expect(computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID)).toBe(1100.00);

    // Passo 2: marcar despendente como paga → 1100 - 60 = 1040
    transactions = markAsPaid(transactions, 'dp-pend');
    expect(computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID)).toBe(1040.00);

    // Passo 3: excluir receita rx-004 (R$ 150) → 1040 - 150 = 890
    transactions = deleteTransaction(transactions, 'rx-004');
    expect(computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID)).toBe(890.00);

    // Passo 4: editar despesa dx-003 de R$ 80 para R$ 180 → efeito: -100 extra → 890 - 100 = 790
    transactions = editTransactionValue(transactions, 'dx-003', 180);
    const finalBalance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);

    // Saldo esperado manualmente: 790.00
    expect(finalBalance).toBe(790.00);
  });

  it('8. transações de crédito NÃO afetam saldo bancário', () => {
    const txCredito = {
      id: 'cc-001', accountId: ACCOUNT_ID, type: 'despesa', value: 999, status: 'paid',
      paymentMethod: 'credit', cardId: 'card-001', description: 'Compra crédito fictícia'
    };
    transactions.push(txCredito);

    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balance).toBe(1000.00); // crédito não afeta saldo bancário
  });

  it('9. transações de outra conta NÃO afetam saldo desta conta', () => {
    const txOutraConta = {
      id: 'oc-001', accountId: 'acc-outra-999', type: 'receita', value: 5000, status: 'paid',
      paymentMethod: 'debit', description: 'Receita de outra conta fictícia'
    };
    transactions.push(txOutraConta);

    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balance).toBe(1000.00); // outra conta não afeta
  });

  it('10. saldo com centavos — precisão de R$ 0,01', () => {
    const txs = [
      { id: 'c-001', accountId: ACCOUNT_ID, type: 'receita', value: 0.01, status: 'paid', paymentMethod: 'debit' },
      { id: 'c-002', accountId: ACCOUNT_ID, type: 'receita', value: 0.02, status: 'paid', paymentMethod: 'debit' },
      { id: 'c-003', accountId: ACCOUNT_ID, type: 'despesa', value: 0.03, status: 'paid', paymentMethod: 'debit' },
    ];
    transactions.push(...txs);

    // 1000 + 0.01 + 0.02 - 0.03 = 1000.00
    const balance = computeBalance(INITIAL_BALANCE, transactions, ACCOUNT_ID);
    expect(balance).toBe(1000.00);
  });
});
