import { describe, expect, it } from 'vitest';
import { createRecordId } from '../../src/lib/idGenerator.js';

describe('createRecordId', () => {
  it('uses the requested prefix and a unique token instead of time alone', () => {
    let counter = 0;
    const makeToken = () => `token-${++counter}`;

    const first = createRecordId('transaction', makeToken);
    const second = createRecordId('transaction', makeToken);

    expect(first).toBe('transaction-token-1');
    expect(second).toBe('transaction-token-2');
    expect(first).not.toBe(second);
  });
});
