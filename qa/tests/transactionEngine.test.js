import { describe, expect, it } from 'vitest';
import {
  applyTransactionToAccounts,
  splitPartialPayment,
} from '../../src/lib/transactionEngine.js';

const accounts = [
  { id: 'checking', balance: 100 },
  { id: 'savings', balance: 20 },
];

describe('applyTransactionToAccounts', () => {
  it('applies paid income and expenses in cents without floating-point drift', () => {
    const transactions = [
      { type: 'income', status: 'paid', value: 0.1, accountId: 'checking' },
      { type: 'income', status: 'paid', value: 0.2, accountId: 'checking' },
      { type: 'expense', status: 'paid', value: 0.3, accountId: 'checking' },
    ];

    const result = transactions.reduce(
      (current, transaction) => applyTransactionToAccounts(current, transaction),
      accounts
    );

    expect(result.find(account => account.id === 'checking').balance).toBe(100);
  });

  it('moves a paid transfer between both accounts and reverses it exactly', () => {
    const transfer = {
      type: 'transfer',
      status: 'paid',
      value: 12.35,
      accountId: 'checking',
      destinationAccountId: 'savings',
    };
    const applied = applyTransactionToAccounts(accounts, transfer);
    const reversed = applyTransactionToAccounts(applied, transfer, -1);

    expect(applied).toEqual([
      { id: 'checking', balance: 87.65 },
      { id: 'savings', balance: 32.35 },
    ]);
    expect(reversed).toEqual(accounts);
  });

  it('does not apply pending or credit-card transactions to bank balances', () => {
    const pending = { type: 'expense', status: 'pending', value: 25, accountId: 'checking' };
    const card = { type: 'expense', status: 'paid', value: 25, accountId: 'checking', paymentMethod: 'credit' };

    expect(applyTransactionToAccounts(accounts, pending)).toEqual(accounts);
    expect(applyTransactionToAccounts(accounts, card)).toEqual(accounts);
  });

  it('supports legacy Portuguese type values and leaves unrelated accounts unchanged', () => {
    const result = applyTransactionToAccounts(accounts, {
      type: 'receita',
      status: 'paid',
      value: 33.33,
      accountId: 'checking',
    });

    expect(result).toEqual([
      { id: 'checking', balance: 133.33 },
      { id: 'savings', balance: 20 },
    ]);
  });

  it('keeps long randomized add, edit, status, and delete sequences equal to a fresh replay', () => {
    const initialAccounts = [
      { id: 'checking', balance: 1000 },
      { id: 'savings', balance: 250 },
    ];
    let currentAccounts = initialAccounts;
    let transactions = [];
    let seed = 90731;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    for (let step = 0; step < 180; step++) {
      const operation = random();
      if (transactions.length === 0 || operation < 0.5) {
        const accountId = random() < 0.5 ? 'checking' : 'savings';
        const type = ['income', 'expense', 'transfer'][Math.floor(random() * 3)];
        const transaction = {
          id: `random-${step}`,
          type,
          status: random() < 0.7 ? 'paid' : 'pending',
          value: Math.floor(random() * 250000 + 1) / 100,
          accountId,
          ...(type === 'transfer'
            ? { destinationAccountId: accountId === 'checking' ? 'savings' : 'checking' }
            : {}),
          ...(random() < 0.1 ? { paymentMethod: 'credit', cardId: 'fake-card' } : {}),
        };
        transactions = [transaction, ...transactions];
        currentAccounts = applyTransactionToAccounts(currentAccounts, transaction);
      } else {
        const index = Math.floor(random() * transactions.length);
        const oldTransaction = transactions[index];
        const action = random();

        if (action < 0.34) {
          const updated = {
            ...oldTransaction,
            status: oldTransaction.status === 'paid' ? 'pending' : 'paid',
          };
          if (oldTransaction.status === 'paid') {
            currentAccounts = applyTransactionToAccounts(currentAccounts, oldTransaction, -1);
          }
          currentAccounts = applyTransactionToAccounts(currentAccounts, updated);
          transactions = transactions.map(item => item.id === oldTransaction.id ? updated : item);
        } else if (action < 0.67) {
          const updated = {
            ...oldTransaction,
            value: Math.floor(random() * 250000 + 1) / 100,
            type: ['income', 'expense', 'transfer'][Math.floor(random() * 3)],
            accountId: random() < 0.5 ? 'checking' : 'savings',
          };
          if (updated.type === 'transfer') {
            updated.destinationAccountId = updated.accountId === 'checking' ? 'savings' : 'checking';
          }
          if (oldTransaction.status === 'paid') {
            currentAccounts = applyTransactionToAccounts(currentAccounts, oldTransaction, -1);
          }
          currentAccounts = applyTransactionToAccounts(currentAccounts, updated);
          transactions = transactions.map(item => item.id === oldTransaction.id ? updated : item);
        } else {
          if (oldTransaction.status === 'paid') {
            currentAccounts = applyTransactionToAccounts(currentAccounts, oldTransaction, -1);
          }
          transactions = transactions.filter(item => item.id !== oldTransaction.id);
        }
      }
    }

    const recalculated = transactions.reduce(
      (current, transaction) => applyTransactionToAccounts(current, transaction),
      initialAccounts
    );
    expect(currentAccounts).toEqual(recalculated);
  });
});

describe('splitPartialPayment', () => {
  const obligation = {
    id: 'obligation-1',
    type: 'transfer',
    status: 'pending',
    value: 100,
    accountId: 'checking',
    destinationAccountId: 'savings',
  };

  it('preserves the original obligation amount and transfer destination', () => {
    const result = splitPartialPayment(obligation, 35, {
      paymentDate: '2025-03-10',
      accountId: 'checking',
      paymentId: 'payment-1',
    });

    expect(result.pending.value).toBe(65);
    expect(result.pending.originalValue).toBe(100);
    expect(result.paid.value).toBe(35);
    expect(result.paid.destinationAccountId).toBe('savings');
    expect(result.paid.parentTransactionId).toBe('obligation-1');

    expect(applyTransactionToAccounts(accounts, result.paid)).toEqual([
      { id: 'checking', balance: 65 },
      { id: 'savings', balance: 55 },
    ]);
  });

  it.each([0, -1, 100, 101])('rejects invalid partial value %s', value => {
    expect(() => splitPartialPayment(obligation, value, {
      paymentDate: '2025-03-10',
      accountId: 'checking',
      paymentId: 'payment-1',
    })).toThrow();
  });
});
