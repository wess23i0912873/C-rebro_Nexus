import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSheetData } from '../../src/lib/googleSheetsApi.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('googleSheetsApi failure handling', () => {
  it('reports a network failure instead of accepting an unconfirmed save', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));

    await expect(readSheetData('https://example.test/script', 'fake-session'))
      .rejects.toThrow(/Falha de rede/);
  });

  it('reports HTML or other non-JSON responses clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockRejectedValue(new SyntaxError('unexpected token <')),
    }));

    await expect(readSheetData('https://example.test/script', 'fake-session'))
      .rejects.toThrow(/Resposta inválida/);
  });

  it('surfaces HTTP failures from the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Unavailable',
    }));

    await expect(readSheetData('https://example.test/script', 'fake-session'))
      .rejects.toThrow(/HTTP 503/);
  });

  it('surfaces Apps Script application errors without treating them as success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ success: false, error: 'Mock server rejected sync' }),
    }));

    await expect(readSheetData('https://example.test/script', 'fake-session'))
      .rejects.toThrow('Mock server rejected sync');
  });

  it('aborts a request that does not return before the timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted', 'AbortError'));
      });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const request = readSheetData('https://example.test/script', 'fake-session');
    const rejectionAssertion = expect(request).rejects.toThrow(/tempo limite/i);
    await vi.advanceTimersByTimeAsync(30000);

    await rejectionAssertion;
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps the timeout active while the response body is being parsed', async () => {
    vi.useFakeTimers();
    let responseSignal;
    vi.stubGlobal('fetch', vi.fn((_url, options) => {
      responseSignal = options.signal;
      return Promise.resolve({
        ok: true,
        json: () => new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }),
      });
    }));

    const request = readSheetData('https://example.test/script', 'fake-session');
    request.catch(() => {});
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(30000);

    expect(responseSignal.aborted).toBe(true);
  });
});
