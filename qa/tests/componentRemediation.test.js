import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assignStatementAccount,
  canSimulatePurchase,
  canConfirmStatementImport,
  isValidClosingDay,
  validatePaymentAmount,
  getAllocationStatus,
  getAvailableCardLimit,
  exceedsAvailableCardLimit,
  getCardInvoiceTotals,
  getCardTransactionsTotalInRange,
  getCategoryIdentity,
  getFinancialPeriodTotals,
  getMonthlyFinancialData,
  isPaidTransaction
} from '../../src/components/remediationRules.js';
import { isCivilDateInRange } from '../../src/lib/dateUtils.js';

const component = relativePath => readFileSync(
  new URL(`../../src/components/${relativePath}`, import.meta.url),
  'utf8'
);

describe('component remediation regression probes', () => {
  it('blocks card purchases above the real available limit, including when it is zero', () => {
    const card = { id: 'fake-card', limitTotal: 500, limitUsed: 400 };
    expect(getAvailableCardLimit(card)).toBe(100);
    expect(exceedsAvailableCardLimit(100, card)).toBe(false);
    expect(exceedsAvailableCardLimit(100.01, card)).toBe(true);
    expect(exceedsAvailableCardLimit(0.01, { ...card, limitUsed: 500 })).toBe(true);
    expect(exceedsAvailableCardLimit(1, { id: 'legacy-card', limitTotal: 0 })).toBe(false);
    expect(component('CreditCardForm.jsx')).toContain('exceedsAvailableCardLimit(numVal, selectedCard)');
  });

  it('calculates card invoices from the selected civil month and applies date-range totals', () => {
    const cards = [{ id: 'fake-card' }];
    const transactions = [
      { cardId: 'fake-card', date: '2025-03-01', value: 10, status: 'paid' },
      { cardId: 'fake-card', date: '2025-03-31', value: 20, status: 'pending' },
      { cardId: 'fake-card', date: '2025-04-01', value: 30, status: 'pending' },
      { cardId: 'other-card', date: '2025-03-15', value: 900, status: 'pending' },
    ];

    expect(getCardInvoiceTotals(transactions, cards, '2025-03-15')).toEqual({ current: 30, next: 30 });
    expect(getCardTransactionsTotalInRange(transactions, cards, {
      start: '2025-03-31', end: '2025-04-01'
    })).toBe(50);
    expect(getCardTransactionsTotalInRange(transactions, cards)).toBe(60);
    expect(component('CardsModule.jsx')).toContain('getCardTransactionsTotalInRange');
  });

  it('does not present a purchase simulation as safe when monthly income is missing', () => {
    expect(canSimulatePurchase(1200, 12, 0)).toBe(false);
    expect(canSimulatePurchase(1200, 12, null)).toBe(false);
    expect(canSimulatePurchase(1200, 12, 3000)).toBe(true);
    expect(canSimulatePurchase(0, 12, 3000)).toBe(false);
  });

  it('requires an actual bank account for statement import and forwards that account', () => {
    const flow = component('ImportStatementFlow.jsx');
    const parent = component('PreenchimentoModule.jsx');
    const auditModal = component('ImportAuditModal.jsx');

    expect(flow).toContain('canConfirmStatementImport');
    expect(flow).toContain('selectedAccountId');
    expect(flow).toContain('onImportSuccess(');
    expect(flow).toContain('selectedBank,');
    expect(flow).toContain('selectedAccount');
    expect(parent).toContain('bankAccounts={bankAccounts}');
    expect(parent).toContain('onAddBatchTransactions(newTransactions, bankAccount.id, options)');
    expect(canConfirmStatementImport([{ id: 'fake-checking' }], 'fake-checking')).toBe(true);
    expect(canConfirmStatementImport([{ id: 'fake-checking' }], 'missing')).toBe(false);
    expect(assignStatementAccount([{ id: 'fake-tx', accountId: 'old' }], 'fake-checking')).toEqual([
      { id: 'fake-tx', accountId: 'fake-checking' }
    ]);
    expect(flow).toContain('handleConfirmImport = async (reviewedTransactions)');
    expect(flow).toContain('reviewedTransactions || parsedData.transactions');
    expect(auditModal).toContain('onConfirm(updatedTransactions)');
  });

  it('lets users decide whether to retry statement duplicates with the callback option', () => {
    const flow = component('ImportStatementFlow.jsx');
    const parent = component('PreenchimentoModule.jsx');

    expect(flow).toContain('includeDuplicates: true');
    expect(flow).toContain('onImportSuccess(');
    expect(flow).toContain('duplicates');
    expect(parent).toContain('onAddBatchTransactions(newTransactions, bankAccount.id, options)');
    expect(parent).toContain('return callbackResult');
  });

  it('collects a valid closing day and warns when legacy cards have none', () => {
    const cardManager = component('ControlCenterModule.jsx');
    const cardsModule = component('CardsModule.jsx');
    const cardPurchaseForm = component('CreditCardForm.jsx');

    expect(cardManager).toContain('closingDay');
    expect(cardManager).toContain('type="number"');
    expect(cardManager).toContain('isValidClosingDay');
    expect(cardsModule).toContain('Fechamento não informado');
    expect(cardPurchaseForm).toContain('Este cartão legado não tem dia de fechamento cadastrado');
    expect(isValidClosingDay(1)).toBe(true);
    expect(isValidClosingDay('31')).toBe(true);
    expect(isValidClosingDay(0)).toBe(false);
    expect(isValidClosingDay(32)).toBe(false);
    expect(isValidClosingDay(1.5)).toBe(false);
  });

  it('rejects zero and overpayment with inline amount feedback', () => {
    const paymentModal = component('ConfirmPaymentModal.jsx');

    expect(paymentModal).toContain('validatePaymentAmount');
    expect(paymentModal).toContain('aria-live="polite"');
    expect(validatePaymentAmount(0, 100).valid).toBe(false);
    expect(validatePaymentAmount(100.01, 100).valid).toBe(false);
    expect(validatePaymentAmount(100, 100).valid).toBe(true);
    expect(validatePaymentAmount(25, 100).valid).toBe(true);
  });

  it('guards reconciliation until allocations exactly equal the difference and shows the remainder', () => {
    const reconciliation = component('ReconciliationModal.jsx');

    expect(reconciliation).toContain('getAllocationStatus');
    expect(reconciliation).toContain('if (!allocationStatus.canExecute) return;');
    expect(reconciliation).toContain('disabled={!allocationStatus.canExecute}');
    expect(getAllocationStatus(10, { a: 4, b: 5.99 }).canExecute).toBe(false);
    expect(getAllocationStatus(10, { a: 4, b: 6 }).canExecute).toBe(true);
    expect(getAllocationStatus(-10, { a: -1, b: 11 }).canExecute).toBe(false);
    expect(getAllocationStatus(10, { a: 12 }).remaining).toBe(-2);
  });

  it('keeps navigation usable at 390px and lets touched dialogs scroll within the viewport', () => {
    const sidebar = component('Sidebar.jsx');
    const importFlow = component('ImportStatementFlow.jsx');
    const paymentModal = component('ConfirmPaymentModal.jsx');
    const creditCardForm = component('CreditCardForm.jsx');
    const reconciliation = component('ReconciliationModal.jsx');
    const auditModal = component('ImportAuditModal.jsx');

    expect(sidebar).toContain('sm:hidden');
    expect(sidebar).toContain('padding-left: 0');
    expect(importFlow).toContain('overflow-y-auto');
    expect(paymentModal).toContain('max-h-[90vh]');
    expect(creditCardForm).toContain('max-h-[90vh]');
    expect(reconciliation).toContain('overflow-y-auto');
    expect(auditModal).toContain('overflow-y-auto');
  });

  it('uses category ID and type and keeps deletion blocked when a callback reports linked records', () => {
    const controlCenter = component('ControlCenterModule.jsx');

    expect(controlCenter).toContain('result?.ok === false');
    expect(controlCenter).toContain('onDelete(deleteTarget.id, deleteTarget.type)');
    expect(controlCenter).toContain('role="alert"');
    expect(controlCenter).toContain('onEdit({ ...modal, ...payload }, { id: modal.id, type: modal.type })');
    expect(getCategoryIdentity({ id: 'fake-cat-income', type: 'income', name: 'Other' }))
      .not.toBe(getCategoryIdentity({ id: 'fake-cat-expense', type: 'expense', name: 'Other' }));
  });

  it('uses civil-date helpers for manual form defaults and card period filters', () => {
    const transactionForm = component('TransactionForm.jsx');
    const editModal = component('EditTransactionModal.jsx');
    const cardsModule = component('CardsModule.jsx');

    expect(transactionForm).toContain('toCivilISODate(new Date())');
    expect(editModal).toContain('toCivilISODate(new Date())');
    expect(cardsModule).toContain('isCivilDateInRange(t.date, range.start, range.end)');
    expect(isCivilDateInRange('2025-03-01', '2025-03-01', '2025-03-31')).toBe(true);
    expect(isCivilDateInRange('2025-03-31', '2025-03-01', '2025-03-31')).toBe(true);
  });

  it('limits summaries to paid period totals and uses year-qualified monthly chart keys', () => {
    const summary = component('SummaryCards.jsx');
    const dashboard = component('Dashline.jsx');
    const chart = component('DashlineCharts.jsx');

    expect(summary).toContain('getFinancialPeriodTotals');
    expect(dashboard).toContain('getFinancialPeriodTotals');
    expect(dashboard).toContain('isPaidTransaction');
    expect(chart).toContain('<XAxis dataKey="monthKey"');
    expect(dashboard).toContain('getMonthlyFinancialData');
    const transactions = [
      { type: 'income', status: 'paid', value: 100, date: '2025-01-08' },
      { type: 'income', status: 'pending', value: 25, date: '2025-01-09' },
      { type: 'expense', status: 'paid', value: 40, date: '2025-01-10' },
      { type: 'expense', status: 'paid', value: 500, date: '2025-02-01' },
      { type: 'transfer', status: 'paid', value: 70, date: '2025-01-11' },
      { type: 'income', status: 'paid', value: 30, date: '2024-01-08' }
    ];
    expect(getFinancialPeriodTotals(transactions, {}, '2025-01')).toEqual({
      income: 100, expense: 40, pendingIncome: 25, pendingExpense: 0
    });
    expect(isPaidTransaction({ status: 'paid' })).toBe(true);
    expect(isPaidTransaction({ status: 'pending' })).toBe(false);
    expect(getFinancialPeriodTotals(transactions, {
      start: '2025-01-01', end: '2025-01-31'
    })).toEqual({ income: 100, expense: 40, pendingIncome: 25, pendingExpense: 0 });
    expect(getMonthlyFinancialData(transactions).map(month => month.monthKey)).toEqual([
      '2024-01', '2025-01', '2025-02'
    ]);
    expect(getMonthlyFinancialData(transactions).find(month => month.monthKey === '2025-01'))
      .toMatchObject({ entradas: 100, saidas: 40 });
  });

  it('loads the monthly Recharts bundle lazily without removing the chart', () => {
    const dashboard = component('Dashline.jsx');

    expect(dashboard).toContain("lazy(() => import('./DashlineCharts.jsx'))");
    expect(dashboard).toContain('<Suspense');
    expect(component('DashlineCharts.jsx')).toContain('<XAxis dataKey="monthKey"');
  });
});
