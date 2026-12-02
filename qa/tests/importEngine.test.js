import { describe, expect, it } from 'vitest';
import {
  findImportedDuplicates,
  prepareImportedTransactions,
} from '../../src/lib/importEngine.js';
import { applyTransactionToAccounts } from '../../src/lib/transactionEngine.js';

const accounts = [{ id: 'checking-2' }, { id: 'savings-2' }];

describe('prepareImportedTransactions', () => {
  it('requires an existing account and never substitutes a fixed account', () => {
    const result = prepareImportedTransactions([
      { date: '05/08/2025', description: 'Compra teste', value: 12.5, type: 'despesa' },
    ], { accountId: 'missing', accounts });

    expect(result.transactions).toEqual([]);
    expect(result.errors[0].reason).toBe('invalid_account');
  });

  it('rejects rows without valid dates instead of using a fallback date', () => {
    const result = prepareImportedTransactions([
      { description: 'Sem data', value: 20, type: 'despesa' },
      { date: '31/02/2025', description: 'Data impossível', value: 15, type: 'despesa' },
    ], { accountId: 'checking-2', accounts });

    expect(result.transactions).toEqual([]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.map(error => error.reason)).toEqual(['invalid_date', 'invalid_date']);
  });

  it('normalizes dates and preserves internal transfers outside revenue/expense types', () => {
    const result = prepareImportedTransactions([
      {
        date: '05/08/2025',
        description: 'Transferência entre contas',
        value: 40,
        type: 'despesa',
        isInternalTransfer: true,
        destinationAccountId: 'savings-2',
      },
    ], { accountId: 'checking-2', accounts });

    expect(result.errors).toEqual([]);
    expect(result.transactions[0]).toMatchObject({
      date: '2025-08-05',
      type: 'transfer',
      isInternalTransfer: true,
      accountId: 'checking-2',
      destinationAccountId: 'savings-2',
      value: 40,
      status: 'paid',
    });
  });

  it('detects duplicates by date, amount, description, and account, and requires explicit inclusion', () => {
    const rows = [
      { date: '2025-08-05', description: ' Mercado ', value: 12.34, type: 'despesa' },
      { date: '05/08/2025', description: 'mercado', value: 12.34, type: 'despesa' },
    ];
    const prepared = prepareImportedTransactions(rows, { accountId: 'checking-2', accounts });
    const existing = [{
      date: '2025-08-05',
      description: 'MERCADO',
      value: 12.34,
      accountId: 'checking-2',
    }];

    const duplicates = findImportedDuplicates(prepared.transactions, existing);

    expect(duplicates).toHaveLength(2);
    expect(duplicates.every(duplicate => duplicate.reason === 'already_imported')).toBe(true);
  });

  it('keeps identical entries in different accounts distinct', () => {
    const transactions = prepareImportedTransactions([
      { date: '2025-08-05', description: 'Mercado', value: 12.34, type: 'despesa' },
    ], { accountId: 'checking-2', accounts }).transactions;

    expect(findImportedDuplicates(transactions, [{
      ...transactions[0],
      accountId: 'savings-2',
    }])).toEqual([]);
  });

  it('applies paid import rows once and leaves pending rows out of account balances', () => {
    const prepared = prepareImportedTransactions([
      { date: '2025-08-05', description: 'Conta paga', value: 30, type: 'despesa' },
      { date: '2025-08-06', description: 'Conta pendente', value: 10, type: 'despesa', status: 'pending' },
      {
        date: '2025-08-07',
        description: 'Transferência',
        value: 20,
        type: 'transfer',
        destinationAccountId: 'savings-2',
      },
    ], { accountId: 'checking-2', accounts });
    const startingBalances = [
      { id: 'checking-2', balance: 100 },
      { id: 'savings-2', balance: 5 },
    ];

    const result = prepared.transactions.reduce(
      (current, transaction) => applyTransactionToAccounts(current, transaction),
      startingBalances
    );

    expect(result).toEqual([
      { id: 'checking-2', balance: 50 },
      { id: 'savings-2', balance: 25 },
    ]);
  });
});
