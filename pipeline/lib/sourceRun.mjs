// Runs one data source in isolation and keeps the last good value when it fails.
//
// Every source result is stored as:
//   { ok, fetchedAt, sourceTime, stale, error, lastSuccessAt, data }
// - fetchedAt:     when this pipeline got the data
// - sourceTime:    when the provider produced it (model run, bulletin time, resort report)
// - stale:         true when this run failed and the data is from an earlier run
// - lastSuccessAt: last time the source answered correctly

/**
 * @param {string} name
 * @param {() => Promise<{data:any, sourceTime?:string|null, meta?:object}>} fn
 * @param {object|undefined} previous  the same source's entry from the last published run
 */
export async function runSource(name, fn, previous) {
  const started = Date.now();
  try {
    const { data, sourceTime = null, meta = {} } = await fn();
    const now = new Date().toISOString();
    console.log(`  ✓ ${name} (${Date.now() - started} ms)`);
    return { ok: true, stale: false, fetchedAt: now, lastSuccessAt: now, sourceTime, error: null, meta, data };
  } catch (err) {
    const message = String(err?.message || err).slice(0, 500);
    console.log(`  ✗ ${name}: ${message}`);
    if (previous?.data) {
      return { ...previous, ok: false, stale: true, reused: false, error: message, failedAt: new Date().toISOString() };
    }
    return { ok: false, stale: true, fetchedAt: null, lastSuccessAt: null, sourceTime: null, error: message, failedAt: new Date().toISOString(), meta: {}, data: null };
  }
}

/**
 * Per-item fallback inside a source (e.g. one massif's bulletin failed, others worked):
 * keep the previous item, flagged stale.
 */
export function mergeItems(fresh, previous, key = 'id') {
  const out = new Map();
  for (const item of previous || []) out.set(item[key], { ...item, stale: true });
  for (const item of fresh || []) out.set(item[key], { ...item, stale: false });
  return [...out.values()];
}
