// Private operator command. Read a single JSON object from standard input.
import { config } from './src/config.js';
import { createPgPool } from './src/db/pg/pool.js';
import { createAuthService } from './src/services/auth.service.js';
import { createRepositories } from './src/db/pg/repositories.js';

if (!config.databaseUrl) throw new Error('DATABASE_URL required');
let input = '';
for await (const part of process.stdin) input += part;
const account = JSON.parse(input);
if (typeof account.password !== 'string' || account.password.length < 14)
  throw new Error('Use a password of at least 14 characters');
config.jwtSecret;
const pool = await createPgPool({ connectionString:config.databaseUrl, ssl:config.pgSsl });
try {
  config.allowRegistration = true; // local CLI process only
  await createAuthService(createRepositories(pool)).register(account);
  console.log('Account provisioned');
} finally { await pool.end(); }
