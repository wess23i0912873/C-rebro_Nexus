import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parseBRLAmount, parseDate } from '../../src/lib/statementParser.js';
import { generateCreditCardInstallments } from '../../src/lib/creditCardEngine.js';

const source = readFileSync(new URL('../../Code.gs', import.meta.url), 'utf8');
const SESSION_SECRET = 'qa-only-fake-session-secret';
const AUTH_ERROR_MESSAGE = 'Autenticação inválida. Faça login novamente.';

function createAppsScriptContext(tokenInfoFor = () => ({ status: 401, body: {} })) {
  const properties = {
    GOOGLE_CLIENT_ID: 'qa-client-id',
    ALLOWED_EMAILS: 'finance-test@example.invalid',
    SESSION_SECRET
  };
  const fetchCalls = [];
  const logs = [];
  const sheets = {};
  const spreadsheet = {
    getSheetByName(name) {
      return sheets[name] || null;
    },
    insertSheet(name) {
      const sheet = {
        rows: [],
        getLastRow() { return this.rows.length; },
        getRange() {
          return {
            setValues: rows => { sheet.rows = rows; }
          };
        },
        getDataRange() { return { getValues: () => sheet.rows }; },
        setFrozenRows() {},
        clearContents() { sheet.rows = []; }
      };
      sheets[name] = sheet;
      return sheet;
    }
  };
  const context = {
    Logger: {
      log: message => { logs.push(String(message)); }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => properties[key] || '',
        setProperty: (key, value) => { properties[key] = value; }
      })
    },
    Utilities: {
      base64Decode: value => Buffer.from(value, 'base64'),
      base64DecodeWebSafe: value => Buffer.from(value, 'base64url'),
      base64EncodeWebSafe: value => Buffer.from(value).toString('base64url'),
      computeHmacSha256Signature: (value, secret) =>
        createHmac('sha256', secret).update(value).digest(),
      newBlob: value => ({
        getDataAsString: encoding => Buffer.from(value).toString(encoding || 'utf8')
      })
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        fetchCalls.push({ url, options });
        const token = new URL(url).searchParams.get('id_token');
        const response = tokenInfoFor(token, url, options);
        return {
          getResponseCode: () => response.status,
          getContentText: () => JSON.stringify(response.body)
        };
      }
    },
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: content => ({
        content,
        setMimeType() { return this; }
      })
    },
    Buffer,
    Date,
    JSON,
    Math,
    Object,
    String,
    Error,
    parseInt,
    isFinite,
    encodeURIComponent
  };
  vm.createContext(context);
  vm.runInContext(
    `${source}\nglobalThis.qaApi = { doGet, doPost, handleLogin_, showLastAuthDiagnostic, testTokenInfoConnectivity, verifySessionToken_, createSessionToken_, mergeRecords_ };`,
    context
  );
  return { api: context.qaApi, properties, fetchCalls, logs };
}

function makeJwt(payload, algorithm = 'RS256', signature = 'fake-signature') {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: algorithm, typ: 'JWT' })}.${encode(payload)}.${signature}`;
}

function validTokenInfo(overrides = {}) {
  return {
    aud: 'qa-client-id',
    iss: 'https://accounts.google.com',
    exp: String(Math.floor(Date.now() / 1000) + 3600),
    email_verified: 'true',
    email: 'finance-test@example.invalid',
    name: 'QA Fake User',
    ...overrides
  };
}

function post(api, payload) {
  const response = api.doPost({
    postData: { contents: JSON.stringify(payload) }
  });
  return JSON.parse(response.content);
}

function output(api, response) {
  return JSON.parse(response.content);
}

function makeSessionToken(payload) {
  return signSessionPayload(JSON.stringify(payload));
}

function signSessionPayload(payload) {
  const payloadB64 = Buffer.from(payload).toString('base64url');
  const signatureB64 = createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${signatureB64}`;
}

describe('backend authentication regression probes', () => {
  it.each([
    ['token without signature', makeJwt({}, 'RS256', '' )],
    ['alg none token', makeJwt({}, 'none', '')]
  ])('rejects %s when Google tokeninfo rejects it', (label, token) => {
    const { api, fetchCalls } = createAppsScriptContext(() => ({ status: 400, body: {} }));
    const result = post(api, { action: 'login', idToken: token });

    expect(result).toEqual({ success: false, error: AUTH_ERROR_MESSAGE });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].options.muteHttpExceptions).toBe(true);
  });

  it.each([
    ['wrong audience', validTokenInfo({ aud: 'another-client-id' })],
    ['wrong issuer', validTokenInfo({ iss: 'https://attacker.invalid' })],
    ['missing expiration', (() => { const info = validTokenInfo(); delete info.exp; return info; })()],
    ['nonnumeric expiration', validTokenInfo({ exp: 'not-a-timestamp' })],
    ['expired token', validTokenInfo({ exp: String(Math.floor(Date.now() / 1000) - 10) })],
    ['unverified email', validTokenInfo({ email_verified: 'false' })],
    ['email not allowlisted', validTokenInfo({ email: 'other@example.invalid' })]
  ])('rejects tokeninfo claims with %s', (label, tokenInfo) => {
    const { api } = createAppsScriptContext(() => ({ status: 200, body: tokenInfo }));
    const result = post(api, { action: 'login', idToken: 'opaque-fake-id-token' });

    expect(result).toEqual({ success: false, error: AUTH_ERROR_MESSAGE });
  });

  it('rejects an empty Google ID token without calling tokeninfo', () => {
    const { api, fetchCalls } = createAppsScriptContext(() => ({
      status: 200,
      body: validTokenInfo()
    }));

    expect(post(api, { action: 'login', idToken: '' })).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
    expect(fetchCalls).toHaveLength(0);
  });

  it('accepts a token only when tokeninfo returns valid claims', () => {
    const token = 'qa token +/=?';
    const { api, fetchCalls, properties } = createAppsScriptContext(() => ({
      status: 200,
      body: validTokenInfo({ email: ' FINANCE-TEST@EXAMPLE.INVALID ' })
    }));
    properties.ALLOWED_EMAILS = ' Finance-Test@Example.Invalid ';
    const result = post(api, { action: 'login', idToken: token });

    expect(result.success).toBe(true);
    expect(result.email).toBe('finance-test@example.invalid');
    expect(result.sessionToken).toBeTruthy();
    expect(fetchCalls[0].url).toBe(
      'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token)
    );
    expect(fetchCalls[0].options.muteHttpExceptions).toBe(true);
  });

  it('trims the configured client ID before comparing the token audience', () => {
    const { api, properties } = createAppsScriptContext(() => ({
      status: 200,
      body: validTokenInfo()
    }));
    properties.GOOGLE_CLIENT_ID = ' qa-client-id ';

    expect(post(api, { action: 'login', idToken: 'opaque-fake-id-token' }).success).toBe(true);
  });

  it('logs a safe rejection category while keeping the response generic', () => {
    const fakeToken = 'qa-fake-token-must-not-be-logged';
    const { api, logs, properties } = createAppsScriptContext(() => ({ status: 401, body: {} }));

    expect(post(api, { action: 'login', idToken: fakeToken })).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
    expect(logs).toEqual(['AUTH_LOGIN_REJECTED: tokeninfo_http_401']);
    expect(properties.NEXUS_LAST_AUTH_LOGIN_FAILURE).toBe('tokeninfo_http_401');
    expect(api.showLastAuthDiagnostic()).toBe('tokeninfo_http_401');
    expect(logs[1]).toBe('LAST_AUTH_LOGIN_FAILURE: tokeninfo_http_401');
    expect(logs.join(' ')).not.toContain(fakeToken);
    expect(logs.join(' ')).not.toContain('finance-test@example.invalid');
  });

  it('classifies tokeninfo transport failures without logging the token or exception', () => {
    const fakeToken = 'qa-fake-token-must-not-be-logged';
    const { api, logs, properties } = createAppsScriptContext(token => {
      throw new Error('No permission to use UrlFetchApp. Token: ' + token);
    });

    expect(post(api, { action: 'login', idToken: fakeToken })).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
    expect(properties.NEXUS_LAST_AUTH_LOGIN_FAILURE).toBe('tokeninfo_permission_denied');
    expect(logs).toEqual(['AUTH_LOGIN_REJECTED: tokeninfo_permission_denied']);
    expect(logs.join(' ')).not.toContain(fakeToken);
    expect(logs.join(' ')).not.toContain('No permission');
  });

  it('provides a fake-token connectivity check for the Apps Script editor', () => {
    const { api, fetchCalls, logs } = createAppsScriptContext(() => ({
      status: 400,
      body: {}
    }));

    expect(api.testTokenInfoConnectivity()).toBe('http_400');
    expect(fetchCalls[0].url).toBe(
      'https://oauth2.googleapis.com/tokeninfo?id_token=invalid-diagnostic-token'
    );
    expect(logs).toEqual(['TOKENINFO_CONNECTIVITY: http_400']);
  });

  it('lets the editor surface permission errors from the fake-token connectivity check', () => {
    const { api } = createAppsScriptContext(() => {
      throw new Error('You do not have permission to call UrlFetchApp.fetch.');
    });

    expect(() => api.testTokenInfoConnectivity()).toThrow(
      'You do not have permission to call UrlFetchApp.fetch.'
    );
  });

  it.each([
    ['empty', ''],
    ['missing separator', 'not-a-session-token'],
    ['extra segment', 'a.b.c'],
    ['invalid base64url', '%%%%.%%%%']
  ])('rejects %s session tokens with a generic error', (label, sessionToken) => {
    const { api } = createAppsScriptContext();
    const result = output(api, api.doGet({ parameter: { sessionToken } }));

    expect(result).toEqual({ success: false, error: AUTH_ERROR_MESSAGE });
  });

  it('rejects an altered session signature', () => {
    const { api } = createAppsScriptContext();
    const sessionToken = api.createSessionToken_('finance-test@example.invalid');
    const [payload, signature] = sessionToken.split('.');
    const altered = `${payload}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;

    expect(output(api, api.doGet({ parameter: { sessionToken: altered } }))).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
  });

  it('rejects an expired, correctly signed session', () => {
    const { api } = createAppsScriptContext();
    const expiredToken = makeSessionToken({
      email: 'finance-test@example.invalid',
      exp: Date.now() - 1,
      iat: Date.now() - 1000
    });

    expect(output(api, api.doGet({ parameter: { sessionToken: expiredToken } }))).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
  });

  it('rejects a correctly signed malformed session payload', () => {
    const { api } = createAppsScriptContext();
    const malformedToken = signSessionPayload('{not-json');

    expect(output(api, api.doGet({ parameter: { sessionToken: malformedToken } }))).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
  });

  it('rechecks the allowlist on every request after session creation', () => {
    const { api, properties } = createAppsScriptContext();
    const sessionToken = api.createSessionToken_('finance-test@example.invalid');
    properties.ALLOWED_EMAILS = 'other@example.invalid';

    expect(output(api, api.doGet({ parameter: { sessionToken } }))).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
  });

  it('requires a session for GET and every non-login POST action', () => {
    const { api } = createAppsScriptContext();

    expect(output(api, api.doGet({ parameter: {} }))).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
    expect(post(api, { action: 'read' })).toEqual({
      success: false,
      error: AUTH_ERROR_MESSAGE
    });
  });

  it('allows authenticated read and rejects removed legacy POST actions', () => {
    const { api } = createAppsScriptContext();
    const sessionToken = api.createSessionToken_('finance-test@example.invalid');
    const readResult = post(api, { action: 'read', sessionToken });
    const getResult = output(api, api.doGet({ parameter: { sessionToken } }));

    expect(readResult.success).toBe(true);
    expect(getResult.success).toBe(true);
    ['save', 'edit', 'delete'].forEach(action => {
      expect(post(api, { action, sessionToken })).toEqual({
        success: false,
        error: 'Ação não permitida.'
      });
    });
  });

  it('documents how duplicate ids are resolved during server merge', () => {
    const { api } = createAppsScriptContext();
    const duplicateCurrent = [
      { id: 'same-id', value: 10 },
      { id: 'same-id', value: 20 }
    ];

    const merged = api.mergeRecords_(duplicateCurrent, [], duplicateCurrent);
    expect(merged).toHaveLength(1);
    expect(merged[0].value).toBe(20);
  });

  it('rejects impossible calendar dates instead of normalizing into another month', () => {
    expect(parseDate('31/02/2025')).toBeNull();
  });

  it('parses accounting-style negative BRL values in parentheses', () => {
    expect(parseBRLAmount('(123,45)')).toBe(-123.45);
  });

});

describe.each([
  {
    round: 'A',
    date: '2024-02-28',
    total: 101.03,
    count: 3,
    closingDay: 28,
    dueDay: 5
  },
  {
    round: 'B',
    date: '2025-12-31',
    total: 18.77,
    count: 24,
    closingDay: 31,
    dueDay: 5
  }
])('independent fictional dataset round $round', ({ date, total, count, closingDay, dueDay }) => {
  it('keeps the installment sum equal to the purchase total', () => {
    const installments = generateCreditCardInstallments(
      { date, totalValue: total, installmentsCount: count, cardId: 'qa-card' },
      { id: 'qa-card', closingDay, dueDay }
    );

    const sum = Math.round(installments.reduce((acc, item) => acc + item.value, 0) * 100) / 100;
    expect(installments).toHaveLength(count);
    expect(sum).toBe(total);
  });
});
