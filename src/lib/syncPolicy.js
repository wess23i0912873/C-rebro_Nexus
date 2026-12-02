import { stableStringify } from './syncMerge';

export const SYNC_RETRY_DELAYS = [2000, 5000, 15000, 30000];

export function getSyncRetryDelay(retryCount) {
  const count = Number.isFinite(Number(retryCount))
    ? Math.max(0, Math.floor(Number(retryCount)))
    : 0;
  return SYNC_RETRY_DELAYS[Math.min(count, SYNC_RETRY_DELAYS.length - 1)];
}

export function hasUnsavedSyncChanges(snapshot, baseline, {
  authenticated = false,
  remoteLoaded = false,
  writing = false,
} = {}) {
  if (writing) return true;
  if (baseline) return stableStringify(snapshot) !== stableStringify(baseline);
  const hasLocalData = Object.values(snapshot || {}).some(
    records => Array.isArray(records) && records.length > 0
  );
  return authenticated && !remoteLoaded && hasLocalData;
}
