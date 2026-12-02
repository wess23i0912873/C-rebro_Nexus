import { getCivilMonthKey, isCivilDateInRange, parseCivilDate } from '../lib/dateUtils';

export function getSelectedBankAccount(bankAccounts, accountId) {
  if (!accountId || !Array.isArray(bankAccounts)) return null;
  return bankAccounts.find(account => account && account.id === accountId) || null;
}

export function canConfirmStatementImport(bankAccounts, accountId) {
  return Boolean(getSelectedBankAccount(bankAccounts, accountId));
}

export function assignStatementAccount(transactions, accountId) {
  if (!canConfirmStatementImport([{ id: accountId }], accountId)) return [];
  return transactions.map(transaction => ({ ...transaction, accountId }));
}

export function isValidClosingDay(value) {
  const day = Number(value);
  return Number.isInteger(day) && day >= 1 && day <= 31;
}

export function getAvailableCardLimit(card) {
  const limitTotal = Number(card?.limitTotal);
  const limitUsed = Number(card?.limitUsed) || 0;
  if (!Number.isFinite(limitTotal) || limitTotal <= 0) return null;
  return Math.max(0, Math.round((limitTotal - limitUsed) * 100) / 100);
}

export function exceedsAvailableCardLimit(value, card) {
  const purchaseValue = Number(value);
  const available = getAvailableCardLimit(card);
  return available !== null && Number.isFinite(purchaseValue) && purchaseValue > available;
}

export function getCardInvoiceTotals(transactions = [], cards = [], monthDate = new Date()) {
  const date = parseCivilDate(monthDate);
  if (!date) return { current: 0, next: 0 };

  const currentMonth = getCivilMonthKey(date);
  const nextMonth = getCivilMonthKey(new Date(date.getFullYear(), date.getMonth() + 1, 1, 12));
  const cardIds = new Set(cards.map(card => card.id));
  const totals = { current: 0, next: 0 };

  transactions.forEach(transaction => {
    if (!cardIds.has(transaction.cardId)) return;
    const month = getCivilMonthKey(transaction.date);
    const value = Number(transaction.value) || 0;
    if (month === currentMonth) totals.current += value;
    if (month === nextMonth) totals.next += value;
  });

  return {
    current: roundCurrency(totals.current),
    next: roundCurrency(totals.next),
  };
}

export function getCardTransactionsTotalInRange(transactions = [], cards = [], range = {}) {
  const cardIds = new Set(cards.map(card => card.id));
  const hasRange = Boolean(range.start && range.end);
  const total = transactions.reduce((sum, transaction) => {
    if (!cardIds.has(transaction.cardId)) return sum;
    if (hasRange && !isCivilDateInRange(transaction.date, range.start, range.end)) return sum;
    return sum + (Number(transaction.value) || 0);
  }, 0);
  return roundCurrency(total);
}

export function canSimulatePurchase(value, installments, monthlyIncome) {
  return Number.isFinite(Number(value)) &&
    Number(value) > 0 &&
    Number.isInteger(Number(installments)) &&
    Number(installments) > 0 &&
    Number.isFinite(Number(monthlyIncome)) &&
    Number(monthlyIncome) > 0;
}

export function validatePaymentAmount(paidValue, originalValue) {
  const paid = Number(paidValue);
  const original = Number(originalValue);

  if (!Number.isFinite(original) || original <= 0) {
    return { valid: false, message: 'O valor original da conta precisa ser maior que zero.' };
  }
  if (!Number.isFinite(paid) || paid <= 0) {
    return { valid: false, message: 'Informe um valor pago maior que zero.' };
  }
  if (paid > original) {
    return { valid: false, message: 'O valor pago não pode ser maior que o valor original da conta.' };
  }
  return { valid: true, message: '' };
}

export function getAllocationStatus(difference, allocations = {}) {
  const targetCents = Math.round(Math.abs(Number(difference) || 0) * 100);
  const values = Object.values(allocations).map(value => Number(value));
  const valid = values.every(value => Number.isFinite(value) && value >= 0);
  const allocatedCents = values.reduce(
    (sum, value) => sum + (Number.isFinite(value) ? Math.round(value * 100) : 0),
    0
  );
  const remainingCents = targetCents - allocatedCents;
  return {
    valid,
    canExecute: valid && targetCents > 0 && allocatedCents === targetCents,
    allocated: allocatedCents / 100,
    target: targetCents / 100,
    remaining: remainingCents / 100
  };
}

export function getCategoryIdentity(category) {
  const identifier = category?.id || category?.value || category?.name || '';
  return `${category?.type || 'unknown'}:${identifier}`;
}

const isTransferTransaction = transaction =>
  transaction.type === 'transfer' ||
  transaction.type === 'transferencia' ||
  transaction.category === 'Transferência';

const getTransactionFlow = transaction => {
  if (isTransferTransaction(transaction)) return null;
  if (transaction.type === 'income' || transaction.type === 'receita') return 'income';
  if (transaction.type === 'expense' || transaction.type === 'despesa') return 'expense';
  return null;
};

const roundCurrency = value => Math.round(value * 100) / 100;

export function isPaidTransaction(transaction) {
  const status = String(transaction?.status || '').toLowerCase();
  return status === 'paid' || status === 'pago';
}

export function getFinancialPeriodTotals(transactions = [], range = {}, monthKey = getCivilMonthKey(new Date())) {
  const hasRange = Boolean(range.start && range.end);
  const totals = { income: 0, expense: 0, pendingIncome: 0, pendingExpense: 0 };

  transactions.forEach(transaction => {
    const flow = getTransactionFlow(transaction);
    if (!flow) return;
    const inPeriod = hasRange
      ? isCivilDateInRange(transaction.date, range.start, range.end)
      : getCivilMonthKey(transaction.date) === monthKey;
    if (!inPeriod) return;

    const status = String(transaction.status || '').toLowerCase();
    const isPaid = status === 'paid' || status === 'pago';
    const isPending = status === 'pending' || status === 'pendente';
    if (!isPaid && !isPending) return;

    const value = Number.parseFloat(transaction.value) || 0;
    const key = isPaid ? flow : `pending${flow[0].toUpperCase()}${flow.slice(1)}`;
    totals[key] += value;
  });

  Object.keys(totals).forEach(key => { totals[key] = roundCurrency(totals[key]); });
  return totals;
}

export function getMonthlyFinancialData(transactions = [], fallbackDate = new Date()) {
  const months = new Map();
  transactions.forEach(transaction => {
    const monthKey = getCivilMonthKey(transaction.date);
    const flow = getTransactionFlow(transaction);
    if (!monthKey || !flow || !isPaidTransaction(transaction)) return;

    if (!months.has(monthKey)) months.set(monthKey, { monthKey, entradas: 0, saidas: 0, lucro: 0 });
    const month = months.get(monthKey);
    month[flow === 'income' ? 'entradas' : 'saidas'] += Number.parseFloat(transaction.value) || 0;
  });

  if (months.size === 0) {
    const monthKey = getCivilMonthKey(fallbackDate);
    if (monthKey) months.set(monthKey, { monthKey, entradas: 0, saidas: 0, lucro: 0 });
  }

  return [...months.values()]
    .map(month => ({
      ...month,
      entradas: roundCurrency(month.entradas),
      saidas: roundCurrency(month.saidas),
      lucro: roundCurrency(month.entradas - month.saidas)
    }))
    .sort((left, right) => left.monthKey.localeCompare(right.monthKey));
}
