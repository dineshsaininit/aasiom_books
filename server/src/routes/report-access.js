import {staffRoutes} from './staff.js';
import {randomBytes,createHash} from 'node:crypto';
import {withTx} from '../db/pg/pool.js';
import {badRequest,notFound,HttpError} from '../utils/httpError.js';
import {rateLimit} from '../middleware/index.js';

const digest = s=>createHash('sha256').update(s).digest('hex');
const fields = `id,email,role,invited_at,expires_at,accepted_at,revoked_at,
  CASE WHEN revoked_at IS NOT NULL THEN 'Revoked' WHEN accepted_at IS NOT NULL THEN 'Active'
       WHEN expires_at<=now() THEN 'Expired' ELSE 'Pending' END AS status`;

export function reportAccess(r,pool,owned){
  staffRoutes(r,pool);
  const path='/companies/:companyId/access';
  r.get(path,async(req,res)=>{
    const c=await owned(req);
    const data=await pool.query(`SELECT ${fields} FROM report_access WHERE company_id=$1 ORDER BY invited_at DESC`,[c.id]);
    res.json(data.rows);
  });
  r.post(path,async(req,res)=>{
    const c=await owned(req);
    const {email,role}=req.body||{};
    if(typeof email!=='string'||email.length>254||!/^\S+@[^@\s]+\.\S+$/.test(email.trim())||!['accountant','reviewer','administrator','sales','purchases'].includes(role))
      throw badRequest('Enter an email and select a report role');
    const target=email.trim().toLowerCase();
    if(target===req.user.email.toLowerCase())throw badRequest('The owner already has access');
    const code=randomBytes(24).toString('hex');
    const invitation=await withTx(pool,async client=>{
      await client.query(`UPDATE report_access SET revoked_at=now(),code_hash=NULL WHERE company_id=$1 AND email=$2
        AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at<=now()`,[c.id,target]);
      const q=await client.query(`INSERT INTO report_access(company_id,email,role,code_hash) VALUES($1,$2,$3,$4)
        ON CONFLICT DO NOTHING RETURNING ${fields}`,[c.id,target,role,digest(code)]);
      if(!q.rowCount)throw new HttpError(409,'Revoke the existing invitation or membership first');
      return q.rows[0];
    });
    res.set('Cache-Control','no-store').status(201).json({...invitation,code});
  });
  r.delete(path+'/:id',async(req,res)=>{
    const c=await owned(req);
    const q=await pool.query(`UPDATE report_access SET revoked_at=now(),code_hash=NULL
      WHERE company_id=$1 AND id::text=$2 AND revoked_at IS NULL`,[c.id,req.params.id]);
    if(!q.rowCount)throw notFound('Access record not found');
    res.status(204).end();
  });
  r.post('/shared/accept',rateLimit({windowMs:60000,max:12,keyFn:req=>req.user.id}),async(req,res)=>{
    const code=req.body?.code;
    if(typeof code!=='string'||!/^[a-f0-9]{48}$/.test(code))throw badRequest('Enter the 48-character invitation code');
    const q=await pool.query(`UPDATE report_access SET accepted_at=now(),member_id=$1,code_hash=NULL
      WHERE code_hash=$2 AND email=$3 AND expires_at>now() AND revoked_at IS NULL AND accepted_at IS NULL
      RETURNING company_id,role`,[req.user.id,digest(code),req.user.email.toLowerCase()]);
    if(!q.rowCount)throw notFound('Invitation invalid, expired or intended for another sign-in');
    res.json(q.rows[0]);
  });
  r.get('/shared',async(req,res)=>{
    const q=await pool.query(`SELECT c.id,c.name,c.currency,g.role,g.accepted_at FROM report_access g
      JOIN companies c ON c.id=g.company_id WHERE g.member_id=$1 AND g.revoked_at IS NULL ORDER BY c.name`,[req.user.id]);
    res.json(q.rows);
  });
  // Only the explicitly selected GET handlers call this helper. All mutations retain the owner check.
  return async(req,detail=false)=>{
    resNoCache(req);
    const q=await pool.query(`SELECT c.id,c.currency FROM companies c WHERE c.id=$1 AND
      (c.owner_id=$2 OR EXISTS(SELECT 1 FROM report_access g WHERE g.company_id=c.id
       AND g.member_id=$2 AND g.revoked_at IS NULL AND (g.role IN ('accountant','administrator') OR (NOT $3::boolean AND g.role='reviewer'))))`,
      [req.params.companyId,req.user.id,detail]);
    if(!q.rowCount)throw notFound('Company not found');
    return q.rows[0];
  };
}
function resNoCache(req){req.res.set('Cache-Control','private, no-store');}
