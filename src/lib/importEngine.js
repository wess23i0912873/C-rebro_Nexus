import { parseCivilDate, toCivilISODate } from './dateUtils';
import { createRecordId } from './idGenerator';

function importKey(transaction) {
  const description = String(transaction.description || transaction.payee || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase();
  return [
    toCivilISODate(transaction.date) || transaction.date,
    Math.round(Number(transaction.value) * 100),
    description,
    String(transaction.accountId),
  ].join('|');
}

export function prepareImportedTransactions(rows, {
  accountId,
  accounts = [],
  existingTransactions = [],
} = {}) {
  const account = accounts.find(item => String(item.id) === String(accountId));
  if (!account) {
    return {
      transactions: [],
      errors: [{ line: 0, reason: 'invalid_account', message: 'Escolha uma conta válida para importar.' }],
    };
  }

  const errors = [];
  const usedIds = new Set(existingTransactions.map(transaction => String(transaction.id)));
  const transactions = [];

  rows.forEach((item, index) => {
    const date = toCivilISODate(item.date);
    if (!date || !parseCivilDate(date)) {
      errors.push({
        line: index + 1,
        reason: 'invalid_date',
        message: 'Data ausente ou inválida.',
      });
      return;
    }

    const valueCents = Math.round(Number(item.value) * 100);
    if (!Number.isFinite(valueCents) || valueCents <= 0) {
      errors.push({
        line: index + 1,
        reason: 'invalid_value',
        message: 'Valor ausente, inválido ou igual a zero.',
      });
      return;
    }

    const isInternalTransfer = item.isInternalTransfer === true
      || item.type === 'transfer'
      || item.type === 'transferencia';
    const type = isInternalTransfer
      ? 'transfer'
      : item.type === 'receita' || item.type === 'income'
        ? 'income'
        : item.type === 'despesa' || item.type === 'expense'
          ? 'expense'
          : null;
    if (!type) {
      errors.push({
        line: index + 1,
        reason: 'invalid_type',
        message: 'Tipo de lançamento inválido.',
      });
      return;
    }

    let id = item.id ? String(item.id) : '';
    if (!id || usedIds.has(id)) id = createRecordId('t-imp');
    usedIds.add(id);

    transactions.push({
      id,
      date,
      type,
      category: item.category && !['Entrada', 'Saída', 'Transferência Interna'].includes(item.category)
        ? item.category
        : '',
      accountId: account.id,
      ...(item.destinationAccountId ? { destinationAccountId: item.destinationAccountId } : {}),
      payee: item.description || item.payee || 'Movimentação Bancária',
      product: 'Importação Extrato',
      value: valueCents / 100,
      status: item.status === 'pending' ? 'pending' : 'paid',
      paymentMethod: item.paymentMethod || 'debit',
      origin: 'extrato',
      isInternalTransfer,
      ...(item.requiresOwnerReview !== undefined ? { requiresOwnerReview: item.requiresOwnerReview } : {}),
      ...(item.autoPreselectedReal !== undefined ? { autoPreselectedReal: item.autoPreselectedReal } : {}),
    });
  });

  return { transactions, errors };
}

export function findImportedDuplicates(incoming, existing) {
  const existingKeys = new Set(existing.map(importKey));
  const seen = new Set(existingKeys);
  const duplicates = [];

  incoming.forEach((transaction, index) => {
    const key = importKey(transaction);
    if (seen.has(key)) {
      duplicates.push({
        index,
        reason: existingKeys.has(key) ? 'already_imported' : 'duplicate_in_file',
        transaction,
      });
    }
    seen.add(key);
  });

  return duplicates;
}
