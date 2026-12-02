function amountToCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new TypeError('Transaction value must be a non-negative finite number');
  }
  return Math.round(amount * 100);
}

function isIncome(type) {
  return type === 'income' || type === 'receita';
}

function isTransfer(type) {
  return type === 'transfer' || type === 'transferencia';
}

export function applyTransactionToAccounts(accounts, transaction, direction = 1) {
  if (direction !== 1 && direction !== -1) {
    throw new TypeError('Transaction direction must be 1 or -1');
  }
  if (!Array.isArray(accounts)) {
    throw new TypeError('Accounts must be an array');
  }
  if (!transaction || transaction.status !== 'paid' || transaction.paymentMethod === 'credit') {
    return accounts;
  }

  const cents = amountToCents(transaction.value);
  if (cents === 0) return accounts;

  return accounts.map(account => {
    let delta = 0;
    if (isTransfer(transaction.type)) {
      if (account.id === transaction.accountId) delta -= cents;
      if (account.id === transaction.destinationAccountId) delta += cents;
    } else if (account.id === transaction.accountId) {
      delta += (isIncome(transaction.type) ? cents : -cents) * direction;
    }

    if (isTransfer(transaction.type)) delta *= direction;
    if (delta === 0) return account;

    const balanceCents = amountToCents(Math.abs(Number(account.balance) || 0))
      * (Number(account.balance) < 0 ? -1 : 1);
    return { ...account, balance: (balanceCents + delta) / 100 };
  });
}

export function splitPartialPayment(transaction, paidValue, {
  paymentDate,
  accountId,
  paymentId,
} = {}) {
  if (!transaction || typeof transaction !== 'object') {
    throw new TypeError('Transaction is required');
  }
  if (!paymentDate || !paymentId) {
    throw new TypeError('Payment date and payment ID are required');
  }

  const dueCents = amountToCents(transaction.value);
  const paidCents = amountToCents(paidValue);
  if (paidCents <= 0 || paidCents >= dueCents) {
    throw new RangeError('Partial payment must be greater than zero and less than the amount due');
  }

  const pending = {
    ...transaction,
    value: (dueCents - paidCents) / 100,
    originalValue: transaction.originalValue ?? dueCents / 100,
  };
  const paid = {
    ...transaction,
    id: paymentId,
    parentTransactionId: transaction.id,
    date: paymentDate,
    value: paidCents / 100,
    accountId: accountId || transaction.accountId,
    status: 'paid',
  };

  return { pending, paid };
}
