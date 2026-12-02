import { describe, expect, it } from 'vitest';
import {
  mergePendingChanges,
  pendingChangesConfirmed,
} from '../../src/lib/syncMerge.js';

const emptySnapshot = () => ({
  accounts: [],
  cards: [],
  transactions: [],
  subscriptions: [],
  categories: [],
});

describe('three-way sync merge', () => {
  it('keeps spreadsheet data when the local cache starts empty', () => {
    const remote = { ...emptySnapshot(), transactions: [{ id: 'remote-1', value: 10 }] };

    expect(mergePendingChanges(null, emptySnapshot(), remote)).toEqual(remote);
  });

  it('keeps local records when the spreadsheet starts empty', () => {
    const local = { ...emptySnapshot(), transactions: [{ id: 'local-1', value: 20 }] };

    expect(mergePendingChanges(null, local, emptySnapshot())).toEqual(local);
  });

  it('does not drop the only local copy when a previously populated remote entity is now empty', () => {
    const record = { id: 'local-1', value: 20 };
    const base = { ...emptySnapshot(), transactions: [record] };
    const local = { ...emptySnapshot(), transactions: [record] };

    expect(mergePendingChanges(base, local, emptySnapshot()).transactions).toEqual([record]);
  });

  it('retains independent additions made on both devices without duplicates', () => {
    const base = emptySnapshot();
    const local = { ...emptySnapshot(), transactions: [{ id: 'local-1', value: 10 }] };
    const remote = { ...emptySnapshot(), transactions: [{ id: 'remote-1', value: 20 }] };

    expect(mergePendingChanges(base, local, remote).transactions).toEqual([
      { id: 'remote-1', value: 20 },
      { id: 'local-1', value: 10 },
    ]);
  });

  it('combines non-conflicting fields edited on both devices', () => {
    const base = { ...emptySnapshot(), transactions: [{ id: 'tx-1', value: 10, description: 'base' }] };
    const local = { ...emptySnapshot(), transactions: [{ id: 'tx-1', value: 15, description: 'base' }] };
    const remote = { ...emptySnapshot(), transactions: [{ id: 'tx-1', value: 10, description: 'remote edit' }] };

    expect(mergePendingChanges(base, local, remote).transactions).toEqual([
      { id: 'tx-1', value: 15, description: 'remote edit' },
    ]);
  });

  it('preserves a remote edit when the local device deleted the unchanged base record', () => {
    const base = { ...emptySnapshot(), transactions: [{ id: 'tx-1', value: 10, description: 'base' }] };
    const local = emptySnapshot();
    const remote = { ...emptySnapshot(), transactions: [{ id: 'tx-1', value: 10, description: 'remote edit' }] };

    expect(mergePendingChanges(base, local, remote).transactions).toEqual(remote.transactions);
    expect(pendingChangesConfirmed(base, local, remote)).toBe(true);
  });

  it('does not confirm a local edit that the server has not stored yet', () => {
    const original = { id: 'tx-1', value: 10 };
    const base = { ...emptySnapshot(), transactions: [original] };
    const local = { ...emptySnapshot(), transactions: [{ ...original, value: 15 }] };
    const remote = { ...emptySnapshot(), transactions: [original] };

    expect(pendingChangesConfirmed(base, local, remote)).toBe(false);
  });
});
