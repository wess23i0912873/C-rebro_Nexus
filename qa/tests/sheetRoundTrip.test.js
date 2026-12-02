import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../../Code.gs', import.meta.url), 'utf8');

function createAppsScriptContext({ failTargetWrite = false } = {}) {
  const sheets = {};
  const events = [];
  let shouldFailTargetWrite = failTargetWrite;

  function makeSheet(name) {
    const sheet = {
      name,
      rows: [],
      hidden: false,
      getLastRow() {
        for (let row = this.rows.length - 1; row >= 0; row--) {
          if (this.rows[row].some(value => value !== '')) return row + 1;
        }
        return 0;
      },
      getLastColumn() {
        let lastColumn = 0;
        this.rows.forEach(row => {
          row.forEach((value, column) => {
            if (value !== '') lastColumn = Math.max(lastColumn, column + 1);
          });
        });
        return lastColumn;
      },
      getRange(row, column, rowCount, columnCount) {
        return {
          getValues: () => Array.from({ length: rowCount }, (_, rowOffset) =>
            Array.from({ length: columnCount }, (_, columnOffset) =>
              (sheet.rows[row + rowOffset - 1] || [])[column + columnOffset - 1] ?? ''
            )
          ),
          setValues: values => {
            events.push({ type: 'setValues', sheet: name, values });
            if (name === 'Accounts' && shouldFailTargetWrite) {
              shouldFailTargetWrite = false;
              throw new Error('simulated target write failure');
            }
            values.forEach((valuesRow, rowOffset) => {
              const targetRow = sheet.rows[row + rowOffset - 1] || [];
              valuesRow.forEach((value, columnOffset) => {
                targetRow[column + columnOffset - 1] = value;
              });
              sheet.rows[row + rowOffset - 1] = targetRow;
            });
          },
          clearContent: () => {
            events.push({ type: 'clearContent', sheet: name, row, column, rowCount, columnCount });
            for (let rowOffset = 0; rowOffset < rowCount; rowOffset++) {
              const targetRow = sheet.rows[row + rowOffset - 1] || [];
              for (let columnOffset = 0; columnOffset < columnCount; columnOffset++) {
                targetRow[column + columnOffset - 1] = '';
              }
              sheet.rows[row + rowOffset - 1] = targetRow;
            }
          }
        };
      },
      getDataRange() {
        const rowCount = this.getLastRow();
        const columnCount = this.getLastColumn();
        return {
          getValues: () => rowCount && columnCount
            ? this.getRange(1, 1, rowCount, columnCount).getValues()
            : []
        };
      },
      clearContents() {
        events.push({ type: 'clearContents', sheet: name });
        this.rows = [];
      },
      setFrozenRows() {},
      hideSheet() { this.hidden = true; }
    };
    return sheet;
  }

  const spreadsheet = {
    getSheetByName(name) { return sheets[name] || null; },
    insertSheet(name) {
      const sheet = makeSheet(name);
      sheets[name] = sheet;
      return sheet;
    }
  };
  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      flush: () => { events.push({ type: 'flush' }); }
    }
  };
  vm.createContext(context);
  vm.runInContext(
    `${source}\nglobalThis.qaApi = { SHEETS, writeRecords_, readRecords_, mergeRecords_ };`,
    context
  );
  return { api: context.qaApi, sheets, events, spreadsheet };
}

describe('Apps Script spreadsheet round-trip', () => {
  it('preserves typed values and backs up the old sheet before a normal rewrite', () => {
    const { api, sheets, events, spreadsheet } = createAppsScriptContext();
    const target = spreadsheet.insertSheet('Accounts');
    target.rows = [
      ['id', 'name', 'obsolete', 'oldExtra', 'old5', 'old6', 'old7', 'old8', 'old9'],
      ['old-id', 'old-name', 'remove me', 'old value', '', '', '', 'old column', 'old column'],
      ['', '', '', 'trailing row', '', '', '', 'old column', 'old column']
    ];
    const oldContents = target.getDataRange().getValues();
    const longNumericString = '001234567890123456789012345678901234567890';
    const record = {
      id: '000123456789',
      name: '[text that looks like JSON]',
      type: '{plain text, not an object}',
      icon: '',
      image: null,
      balance: undefined,
      initialBalance: {
        accented: 'ação 😀',
        stringId: '00000042',
        longNumericString,
        nested: [undefined, null, '', { text: '{still text}' }]
      }
    };

    api.writeRecords_('accounts', [record], spreadsheet);

    const backup = sheets._backup_accounts;
    expect(backup).toBeDefined();
    expect(backup.hidden).toBe(true);
    expect(backup.getDataRange().getValues()).toEqual(oldContents);
    expect(target.getLastRow()).toBe(2);
    expect(target.getLastColumn()).toBe(7);
    const targetWriteIndex = events.findIndex(
      event => event.type === 'setValues' && event.sheet === 'Accounts'
    );
    const backupWriteIndex = events.findIndex(
      event => event.type === 'setValues' && event.sheet === '_backup_accounts'
    );
    expect(backupWriteIndex).toBeGreaterThanOrEqual(0);
    expect(backupWriteIndex).toBeLessThan(targetWriteIndex);
    const flushIndex = events.findIndex(event => event.type === 'flush');
    expect(flushIndex).toBeGreaterThan(targetWriteIndex);
    const trailingClearIndices = events
      .map((event, index) => ({ event, index }))
      .filter(item => item.event.type === 'clearContent' && item.event.sheet === 'Accounts')
      .map(item => item.index);
    expect(trailingClearIndices.length).toBeGreaterThan(0);
    expect(trailingClearIndices.every(index => index > flushIndex)).toBe(true);

    const [result] = api.readRecords_('accounts', spreadsheet);
    expect(result.id).toBe(record.id);
    expect(result.name).toBe(record.name);
    expect(result.type).toBe(record.type);
    expect(result.icon).toBe('');
    expect(result.image).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(result, 'balance')).toBe(true);
    expect(result.balance).toBeUndefined();
    expect(result.initialBalance).toEqual(record.initialBalance);
    expect(result.initialBalance.longNumericString).toBe(longNumericString);
  });

  it('retains a complete hidden backup and never pre-clears the target after a write failure', () => {
    const { api, sheets, events, spreadsheet } = createAppsScriptContext({
      failTargetWrite: true
    });
    const target = spreadsheet.insertSheet('Accounts');
    target.rows = [
      ['id', 'name', 'balance'],
      ['old-id', 'before', '100'],
      ['other-id', 'also before', '200']
    ];
    const oldContents = target.getDataRange().getValues();

    expect(() => api.writeRecords_('accounts', [
      { id: 'new-id', name: 'after' }
    ], spreadsheet)).toThrow('simulated target write failure');

    expect(target.getDataRange().getValues()).toEqual(oldContents);
    expect(sheets._backup_accounts.hidden).toBe(true);
    expect(sheets._backup_accounts.getDataRange().getValues()).toEqual(oldContents);
    expect(events.some(event =>
      event.sheet === 'Accounts' &&
      (event.type === 'clearContent' || event.type === 'clearContents')
    )).toBe(false);
  });

  it('rejects cells beyond the Sheets limit before touching the target or backup', () => {
    const { api, sheets, events, spreadsheet } = createAppsScriptContext();
    const target = spreadsheet.insertSheet('Accounts');
    target.rows = [['id', 'name'], ['old-id', 'untouched']];
    const oldContents = target.getDataRange().getValues();

    expect(() => api.writeRecords_('accounts', [
      { id: 'new-id', name: 'x'.repeat(50001) }
    ], spreadsheet)).toThrow(/50000/);

    expect(target.getDataRange().getValues()).toEqual(oldContents);
    expect(sheets._backup_accounts).toBeUndefined();
    expect(events).toEqual([]);
  });

  it('continues reading legacy raw JSON-encoded array and object cells', () => {
    const { api, spreadsheet } = createAppsScriptContext();
    const target = spreadsheet.insertSheet('Accounts');
    target.rows = [
      ['id', 'name', 'type', 'icon', 'image', 'balance', 'initialBalance'],
      ['legacy-id', '{"label":"legacy"}', '[1,{"n":2}]', '', '', '', '']
    ];

    const [result] = api.readRecords_('accounts', spreadsheet);
    expect(result.name).toEqual({ label: 'legacy' });
    expect(result.type).toEqual([1, { n: 2 }]);
  });

  it('includes closingDay in the Cards headers without requiring it on legacy records', () => {
    const { api, spreadsheet } = createAppsScriptContext();
    expect(api.SHEETS.cards.headers).toContain('closingDay');

    const cards = spreadsheet.insertSheet('Cards');
    cards.rows = [['id', 'name', 'dueDay'], ['legacy-card', 'Legacy Visa', '10']];
    expect(api.readRecords_('cards', spreadsheet)).toEqual([
      { id: 'legacy-card', name: 'Legacy Visa', dueDay: '10' },
    ]);
  });

  it('preserves a remote edit when the local device deleted the unchanged base record', () => {
    const { api } = createAppsScriptContext();
    const base = [{ id: 'tx-1', value: 100, description: 'base' }];
    const remote = [{ id: 'tx-1', value: 100, description: 'remote edit' }];

    expect(api.mergeRecords_(remote, base, [])).toEqual(remote);
  });

  it('restores a local snapshot rather than clearing it when the remote sheet is now empty', () => {
    const { api } = createAppsScriptContext();
    const base = [{ id: 'tx-1', value: 100 }];

    expect(api.mergeRecords_([], base, base)).toEqual(base);
  });

  it('merges non-conflicting fields changed on two devices for the same record', () => {
    const { api } = createAppsScriptContext();
    const base = [{ id: 'tx-1', value: 100, description: 'base' }];
    const remote = [{ id: 'tx-1', value: 100, description: 'remote edit' }];
    const local = [{ id: 'tx-1', value: 250, description: 'base' }];

    expect(api.mergeRecords_(remote, base, local)).toEqual([
      { id: 'tx-1', value: 250, description: 'remote edit' }
    ]);
  });
});
