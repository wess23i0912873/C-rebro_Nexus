import { describe, expect, it } from 'vitest';
import {
  countCategoryTransactionReferences,
  countTransactionReferences,
  remapAccountReferences,
  renameCategoryReferences,
} from '../../src/lib/relationshipEngine.js';

describe('record relationship helpers', () => {
  it('renames only the selected same-name category and matching transaction type', () => {
    const categories = [
      { id: 'expense-other', name: 'Outros', value: 'Outros', type: 'expense' },
      { id: 'income-other', name: 'Outros', value: 'Outros', type: 'income' },
    ];
    const transactions = [
      { id: 'expense-tx', type: 'expense', category: 'Outros' },
      { id: 'income-tx', type: 'income', category: 'Outros' },
    ];

    const result = renameCategoryReferences(
      categories,
      transactions,
      { id: 'expense-other', name: 'Mercado', value: 'Mercado' }
    );

    expect(result.categories.find(category => category.id === 'expense-other').name).toBe('Mercado');
    expect(result.categories.find(category => category.id === 'income-other').name).toBe('Outros');
    expect(result.transactions.find(transaction => transaction.id === 'expense-tx'))
      .toMatchObject({ categoryId: 'expense-other', category: 'Mercado' });
    expect(result.transactions.find(transaction => transaction.id === 'income-tx').category).toBe('Outros');
  });

  it('counts references by ID or legacy name plus type without crossing category types', () => {
    const category = { id: 'expense-other', name: 'Outros', value: 'Outros', type: 'expense' };
    const transactions = [
      { categoryId: 'expense-other', category: 'Other', type: 'expense' },
      { category: 'Outros', type: 'expense' },
      { category: 'Outros', type: 'income' },
    ];

    expect(countCategoryTransactionReferences(category, transactions)).toBe(2);
  });

  it('counts and remaps both source and destination account references', () => {
    const transactions = [
      { accountId: 'old-account', type: 'expense' },
      { destinationAccountId: 'old-account', type: 'transfer' },
      { accountId: 'other-account', destinationAccountId: 'old-account', type: 'transfer' },
    ];

    expect(countTransactionReferences('old-account', transactions, 'account')).toBe(3);
    expect(remapAccountReferences(transactions, 'old-account', 'new-account')).toEqual([
      { accountId: 'new-account', type: 'expense' },
      { destinationAccountId: 'new-account', type: 'transfer' },
      { accountId: 'other-account', destinationAccountId: 'new-account', type: 'transfer' },
    ]);
  });
});
