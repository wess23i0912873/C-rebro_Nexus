export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function indexById(records = []) {
  return new Map(records.map(record => [String(record.id), record]));
}

function mergeRecordFields(base, remote, local) {
  const merged = {};
  const keys = new Set([
    ...Object.keys(base),
    ...Object.keys(remote),
    ...Object.keys(local),
  ]);

  keys.forEach(key => {
    if (key === 'id') {
      merged.id = local.id;
      return;
    }

    const hasBase = Object.prototype.hasOwnProperty.call(base, key);
    const hasRemote = Object.prototype.hasOwnProperty.call(remote, key);
    const hasLocal = Object.prototype.hasOwnProperty.call(local, key);
    const remoteChanged = hasRemote !== hasBase
      || stableStringify(remote[key]) !== stableStringify(base[key]);
    const localChanged = hasLocal !== hasBase
      || stableStringify(local[key]) !== stableStringify(base[key]);

    let source;
    if (!localChanged) {
      source = hasRemote ? remote : null;
    } else if (!remoteChanged) {
      source = hasLocal ? local : null;
    } else if (hasRemote && !hasLocal) {
      source = remote;
    } else {
      source = hasLocal ? local : null;
    }
    if (source) merged[key] = source[key];
  });

  return merged;
}

export function mergePendingChanges(base, local, remote) {
  const merged = {};

  Object.keys(remote).forEach(entity => {
    const remoteById = indexById(remote[entity]);
    const localById = indexById(local[entity]);
    const baseById = base ? indexById(base[entity]) : null;

    if (baseById && baseById.size > 0 && remoteById.size === 0 && localById.size > 0) {
      merged[entity] = Array.from(localById.values());
      return;
    }

    if (!baseById) {
      localById.forEach((record, id) => {
        if (!remoteById.has(id)) remoteById.set(id, record);
      });
    } else {
      baseById.forEach((baseRecord, id) => {
        const localRecord = localById.get(id);
        const remoteRecord = remoteById.get(id);

        if (!localRecord) {
          if (remoteRecord && stableStringify(remoteRecord) === stableStringify(baseRecord)) {
            remoteById.delete(id);
          }
        } else if (stableStringify(localRecord) !== stableStringify(baseRecord)) {
          remoteById.set(
            id,
            remoteRecord
              ? mergeRecordFields(baseRecord, remoteRecord, localRecord)
              : localRecord
          );
        }
      });
      localById.forEach((record, id) => {
        if (!baseById.has(id) && !remoteById.has(id)) remoteById.set(id, record);
      });
    }

    merged[entity] = Array.from(remoteById.values());
  });

  return merged;
}

export function pendingChangesConfirmed(base, local, remote) {
  const merged = mergePendingChanges(base, local, remote);
  return stableStringify(merged) === stableStringify(remote);
}
