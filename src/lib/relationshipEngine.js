function transactionMatchesCategoryType(transactionType, categoryType) {
  return transactionType === categoryType
    || (categoryType === 'expense' && transactionType === 'despesa')
    || (categoryType === 'income' && transactionType === 'receita');
}

export function countTransactionReferences(id, transactions, kind = 'account') {
  if (kind === 'account') {
    return transactions.filter(transaction =>
      transaction.accountId === id || transaction.destinationAccountId === id
    ).length;
  }
  if (kind === 'card') {
    return transactions.filter(transaction => transaction.cardId === id).length;
  }
  throw new TypeError(`Unsupported reference kind: ${kind}`);
}

export function countCategoryTransactionReferences(category, transactions) {
  const name = category.name || category.value;
  return transactions.filter(transaction =>
    transaction.categoryId === category.id
    || (!transaction.categoryId
      && transaction.category === name
      && transactionMatchesCategoryType(transaction.type, category.type))
  ).length;
}

export function remapAccountReferences(transactions, oldId, newId) {
  return transactions.map(transaction => ({
    ...transaction,
    ...(transaction.accountId === oldId ? { accountId: newId } : {}),
    ...(transaction.destinationAccountId === oldId ? { destinationAccountId: newId } : {}),
  }));
}

export function renameCategoryReferences(categories, transactions, updated) {
  const existing = categories.find(category => category.id === updated.id);
  if (!existing) return { categories, transactions, changed: false };

  const oldName = existing.name || existing.value;
  const newName = updated.name || updated.value;
  const nextCategories = categories.map(category => category.id === existing.id
    ? { ...updated, id: existing.id, type: existing.type }
    : category);
  const nextTransactions = oldName && newName && oldName !== newName
    ? transactions.map(transaction => {
      const linkedById = transaction.categoryId === existing.id;
      const linkedLegacy = !transaction.categoryId
        && transaction.category === oldName
        && transactionMatchesCategoryType(transaction.type, existing.type);
      return linkedById || linkedLegacy
        ? { ...transaction, categoryId: existing.id, category: newName }
        : transaction;
    })
    : transactions;

  return { categories: nextCategories, transactions: nextTransactions, changed: true };
}
