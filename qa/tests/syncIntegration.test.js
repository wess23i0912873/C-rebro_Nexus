import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSheetData, writeSheetData } from '../../src/lib/googleSheetsApi.js';
import { mergePendingChanges } from '../../src/lib/syncMerge.js';

const emptyState = () => ({
  accounts: [],
  cards: [],
  transactions: [],
  subscriptions: [],
  categories: [],
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createMockAppsScriptServer(initialState = emptyState()) {
  let state = clone(initialState);
  let lock = Promise.resolve();

  const fetchMock = vi.fn((_url, options) => {
    const request = JSON.parse(options.body);
    const execute = async () => {
      if (request.action === 'read') {
        return { success: true, data: clone(state) };
      }
      if (request.action !== 'sync') {
        return { success: false, error: 'Unsupported mock action' };
      }

      state = mergePendingChanges(request.base, request.data, state);
      return { success: true, data: clone(state) };
    };

    const responsePromise = lock.then(execute);
    lock = responsePromise.then(() => undefined, () => undefined);
    return responsePromise.then(body => ({
      ok: true,
      json: async () => body,
    }));
  });

  return {
    fetchMock,
    getState: () => clone(state),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('Apps Script mock sync integration', () => {
  it('merges two clients editing different fields of the same record under the mock lock', async () => {
    const base = {
      ...emptyState(),
      transactions: [{ id: 'tx-1', value: 100, description: 'Original' }],
    };
    const server = createMockAppsScriptServer(base);
    vi.stubGlobal('fetch', server.fetchMock);

    const [clientABase, clientBBase] = await Promise.all([
      readSheetData('https://mock.test/script', 'fake-session-a'),
      readSheetData('https://mock.test/script', 'fake-session-b'),
    ]);
    const clientA = clone(clientABase);
    const clientB = clone(clientBBase);
    clientA.transactions[0].value = 125;
    clientB.transactions[0].description = 'Edited on device B';

    await Promise.all([
      writeSheetData('https://mock.test/script', 'fake-session-a', clientA, clientABase),
      writeSheetData('https://mock.test/script', 'fake-session-b', clientB, clientBBase),
    ]);

    expect(server.getState().transactions).toEqual([
      { id: 'tx-1', value: 125, description: 'Edited on device B' },
    ]);
    expect(new Set(server.getState().transactions.map(item => item.id)).size).toBe(1);
  });

  it('retains independent records written concurrently by two clients', async () => {
    const base = emptyState();
    const server = createMockAppsScriptServer(base);
    vi.stubGlobal('fetch', server.fetchMock);
    const clientA = await readSheetData('https://mock.test/script', 'fake-session-a');
    const clientB = await readSheetData('https://mock.test/script', 'fake-session-b');
    const localA = { ...clone(clientA), transactions: [{ id: 'tx-a', value: 10 }] };
    const localB = { ...clone(clientB), transactions: [{ id: 'tx-b', value: 20 }] };

    await Promise.all([
      writeSheetData('https://mock.test/script', 'fake-session-a', localA, clientA),
      writeSheetData('https://mock.test/script', 'fake-session-b', localB, clientB),
    ]);

    expect(server.getState().transactions.map(item => item.id).sort()).toEqual(['tx-a', 'tx-b']);
  });
});
