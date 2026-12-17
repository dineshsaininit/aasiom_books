import { postWorkspace } from '../../ledger/workspace-posting.js';
import { conflict, notFound } from '../../utils/httpError.js';
import crypto from 'node:crypto';
import { withTx } from './pool.js';

/** All SQL for accounts, workspaces, records and files. Works with a pool or a single transaction client. */
function build(pool, q) {
  const wsRow = (r) => r && ({ id: r.id, revision: Number(r.revision), companyId: r.company_id, userId: r.user_id, name: r.name, currency: r.currency, kind: r.kind, color: r.color,
    settings: r.settings || {}, timer: r.timer || null, created: r.created_at });
  const fileRow = (r) => r && ({ id: r.id, name: r.name, mime: r.mime, size: r.size, ownerType: r.owner_type, ownerId: r.owner_id, created: r.created_at });

  return {
    users: {
      byEmail: async (e) => (await q.query('SELECT * FROM users WHERE email = $1', [e])).rows[0] || null,
      byId: async (id) => (await q.query('SELECT * FROM users WHERE id = $1', [id])).rows[0] || null,
      count: async () => (await q.query('SELECT COUNT(*) AS n FROM users')).rows[0].n,
      create: async ({ email, name, passwordHash }) => {
        const id = crypto.randomUUID();
        return (await q.query('INSERT INTO users (id, email, name, password_hash, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING *',
          [id, email, name, passwordHash, Date.now()])).rows[0];
      },
      update: async (id, name, passwordHash, version) => q.query(
        `UPDATE users SET name=$1, password_hash=$2,
         session_version=session_version + CASE WHEN password_hash=$2 THEN 0 ELSE 1 END
         WHERE id=$3 AND session_version=$4`, [name,passwordHash,id,version]),
    },
    workspaces: {
      listByUser: async (uid) => (await q.query('SELECT * FROM workspaces WHERE user_id = $1 ORDER BY created_at', [uid])).rows.map(wsRow),
      all: async () => (await q.query('SELECT * FROM workspaces')).rows.map(wsRow),
      byId: async (id) => wsRow((await q.query('SELECT * FROM workspaces WHERE id = $1', [id])).rows[0]),
      create: async (w) => wsRow((await q.query(
        'INSERT INTO workspaces (id, user_id, name, currency, kind, color, settings, timer, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
        [w.id, w.userId, w.name, w.currency, w.kind, w.color, JSON.stringify(w.settings || {}), w.timer ? JSON.stringify(w.timer) : null, w.created || Date.now()])).rows[0]),
      update: async (w) => wsRow((await q.query(
        'UPDATE workspaces SET name=$1, currency=$2, kind=$3, color=$4, settings=$5, timer=$6 WHERE id=$7 RETURNING *',
        [w.name, w.currency, w.kind, w.color, JSON.stringify(w.settings || {}), w.timer ? JSON.stringify(w.timer) : null, w.id])).rows[0]),
      delete: async (id) => q.query('DELETE FROM workspaces WHERE id = $1', [id]),
    },
    records: {
      /** every collection of a workspace as { collection: [record, ...] } */
      loadAll: async (wsId) => {
        const out = {};
        for (const r of (await q.query('SELECT collection, data FROM records WHERE workspace_id = $1 ORDER BY updated_at, id', [wsId])).rows)
          (out[r.collection] ||= []).push(r.data);
        return out;
      },
      list: async (wsId, col) => (await q.query('SELECT data FROM records WHERE workspace_id = $1 AND collection = $2 ORDER BY updated_at, id', [wsId, col])).rows.map((r) => r.data),
      get: async (wsId, col, id) => (await q.query('SELECT data FROM records WHERE workspace_id = $1 AND collection = $2 AND id = $3', [wsId, col, id])).rows[0]?.data ?? null,
      upsert: async (wsId, col, rec) => q.query(
        `INSERT INTO records (workspace_id, collection, id, data, updated_at) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (workspace_id, collection, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
        [wsId, col, rec.id, JSON.stringify(rec), Date.now()]),
      delete: async (wsId, col, id) => (await q.query('DELETE FROM records WHERE workspace_id = $1 AND collection = $2 AND id = $3', [wsId, col, id])).rowCount,
    },
    files: {
      list: async (wsId, ownerId) => (await q.query(
        `SELECT id, name, mime, size, owner_type, owner_id, created_at FROM files WHERE workspace_id = $1 ${ownerId ? 'AND owner_id = $2' : ''} ORDER BY created_at`,
        ownerId ? [wsId, ownerId] : [wsId])).rows.map(fileRow),
      countForOwner: async (wsId, type, id) => (await q.query('SELECT COUNT(*) AS n FROM files WHERE workspace_id = $1 AND (owner_type = $2 OR length($2)=0) AND owner_id = $3', [wsId, type, id])).rows[0].n,
      usage: async (wsId) => (await q.query('SELECT COALESCE(SUM(size),0) AS bytes FROM files WHERE workspace_id = $1', [wsId])).rows[0].bytes,
      create: async (f) => fileRow((await q.query(
        'INSERT INTO files (id, workspace_id, name, mime, size, owner_type, owner_id, data, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, name, mime, size, owner_type, owner_id, created_at',
        [f.id, f.workspaceId, f.name, f.mime, f.size, f.ownerType, f.ownerId, f.data, Date.now()])).rows[0]),
      get: async (wsId, id) => {
        const r = (await q.query('SELECT * FROM files WHERE workspace_id = $1 AND id = $2', [wsId, id])).rows[0];
        return r ? { ...fileRow(r), data: r.data } : null;
      },
      delete: async (wsId, id) => (await q.query('DELETE FROM files WHERE workspace_id = $1 AND id = $2', [wsId, id])).rowCount,
    },
    createIndiaWorkspace: w => withTx(pool, async client => {
      const tr = build(pool,client);
      const company = (await client.query(
        "INSERT INTO companies(owner_id,name,currency) VALUES ($1,$2,'INR') RETURNING id",[w.userId,w.name])).rows[0];
      await client.query(`INSERT INTO fiscal_periods(company_id,period_start,period_end)
        SELECT $1, make_date(y,4,1), make_date(y+1,3,31)
        FROM (SELECT extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata') - interval '3 months')::int AS y) fy`, [company.id]);
      await tr.workspaces.create(w);
      await client.query('UPDATE workspaces SET company_id=$1 WHERE id=$2',[company.id,w.id]);
      return tr.workspaces.byId(w.id);
    }),
    fileTx: (wsId,userId,fn) => withTx(pool, async client=>{
      const lock=await client.query('SELECT id FROM workspaces WHERE id=$1 AND user_id=$2 FOR UPDATE',[wsId,userId]);
      if (!lock.rowCount) throw notFound('Workspace not found');
      return fn(build(pool,client));
    }),
    claimRun: async (ws,id,date,record) => (await q.query(
      'INSERT INTO schedule_runs(workspace_id,profile_id,due_date,record_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [ws,id,date,record])).rowCount === 1,
    workspaceTx: (id, userId, fn, command) => withTx(pool, async client => {
      const tr = build(pool,client);
      const row = (await client.query('SELECT * FROM workspaces WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,userId])).rows[0];
      if (!row) throw notFound('Workspace not found');
      const ws = wsRow(row);
      if (process.env.NODE_ENV === 'production' && !ws.companyId)
        throw conflict('This workspace is read-only pending ledger migration');
      const key = command?.commandId;
      const digest = key && crypto.createHash('sha256').update(JSON.stringify(command)).digest('hex');
      if (key) {
        const prev=(await client.query('SELECT * FROM sync_commands WHERE workspace_id=$1 AND command_id=$2',[id,key])).rows[0];
        if (prev) {
          if (prev.digest!==digest) throw conflict('Command ID reused with different data');
          return {ok:true,ops:prev.operations,revision:Number(prev.revision),replayed:true};
        }
      }
      if (command && command.expectedRevision !== undefined && command.expectedRevision!==ws.revision)
        throw conflict('Workspace changed on another device. Review your unsaved changes before refreshing.');
      const ledgerCollections=new Set(['invoices','bills','creditnotes','vendorcredits','payments','expenses','txns','journals','adjustments','banks','items','coa']);
      const touchesLedger=!command || [...Object.keys(command.upserts||{}),...Object.keys(command.deletes||{})].some(k=>ledgerCollections.has(k));
      const before = ws.companyId && touchesLedger ? await tr.records.loadAll(id) : null;
      const result = await fn(tr, ws);
      if (ws.companyId) {
        const current = await tr.workspaces.byId(id);
        if (!current || current.currency !== ws.currency) throw conflict('Linked workspace currency cannot change');
        if (before) await postWorkspace(client,tr,current,before);
      }
      const revision = ws.revision+1;
      await client.query('UPDATE workspaces SET revision=$2 WHERE id=$1',[id,revision]);
      if (key) await client.query(
        'INSERT INTO sync_commands(workspace_id,command_id,digest,revision,operations) VALUES ($1,$2,$3,$4,$5)',
        [id,key,digest,revision,result.ops]);
      return command ? {...result,revision} : result;
    }),
    /** Runs fn with repositories bound to one transaction. */
    transaction: (fn) => withTx(pool, (client) => fn(build(pool, client))),
  };
}

export function createRepositories(pool) {
  return build(pool, pool);
}
