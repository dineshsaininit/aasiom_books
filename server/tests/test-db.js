// These integration tests reset the schema. Require an explicitly disposable local database.
const raw = process.env.TEST_DATABASE_URL;
if (!raw || process.env.NODE_ENV === 'production') throw new Error('Use a disposable local TEST_DATABASE_URL in test mode');
const url = new URL(raw);
if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.search || !/^\/[a-z0-9_]+_test$/.test(url.pathname))
  throw new Error('Expected a loopback PostgreSQL URL ending in _test without connection overrides');
export const testUrl = raw;
