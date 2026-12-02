function defaultToken() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createRecordId(prefix = 'record', makeToken = defaultToken) {
  const token = makeToken();
  if (typeof token !== 'string' || !token) {
    throw new TypeError('An ID token must be a non-empty string');
  }
  return `${prefix}-${token}`;
}
