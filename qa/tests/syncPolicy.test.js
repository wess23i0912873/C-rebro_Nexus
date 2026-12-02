import { describe, expect, it } from 'vitest';
import {
  getSyncRetryDelay,
  hasUnsavedSyncChanges,
} from '../../src/lib/syncPolicy.js';

describe('sync retry policy', () => {
  it('uses the configured exponential backoff and caps later retries', () => {
    expect([0, 1, 2, 3, 4, 20].map(getSyncRetryDelay))
      .toEqual([2000, 5000, 15000, 30000, 30000, 30000]);
  });

  it('normalizes invalid retry counters to the first delay', () => {
    expect(getSyncRetryDelay(-1)).toBe(2000);
    expect(getSyncRetryDelay(Number.NaN)).toBe(2000);
  });

  it('warns before unload when local records are not yet compared with the server', () => {
    const snapshot = { transactions: [{ id: 'fake-tx' }] };
    expect(hasUnsavedSyncChanges(snapshot, null, {
      authenticated: true,
      remoteLoaded: false,
      writing: false,
    })).toBe(true);
  });

  it('warns for pending writes and changed snapshots, but not confirmed data', () => {
    const snapshot = { transactions: [{ id: 'fake-tx', value: 10 }] };
    expect(hasUnsavedSyncChanges(snapshot, snapshot, {
      authenticated: true,
      remoteLoaded: true,
      writing: false,
    })).toBe(false);
    expect(hasUnsavedSyncChanges({ transactions: [] }, snapshot, {
      authenticated: true,
      remoteLoaded: true,
      writing: false,
    })).toBe(true);
    expect(hasUnsavedSyncChanges(snapshot, snapshot, {
      authenticated: true,
      remoteLoaded: true,
      writing: true,
    })).toBe(true);
  });
});
