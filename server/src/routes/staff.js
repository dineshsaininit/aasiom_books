import {randomUUID} from 'node:crypto';
import {withTx} from '../db/pg/pool.js';
import {badRequest,conflict,notFound,forbidden} from '../utils/httpError.js';
import {validateRecord} from '../validators/collections.js';
import {isDate} from '../utils/dates.js';

const calendar=s=>isDate(s) && !s.startsWith('0000') && new Date(s).toISOString().slice(0,10)===s;
const person=kind=>kind==='invoices'?'customer':'vendor';
const validText=(s,max)=>typeof s==='string' && s.trim().length && s.length<=max;
const kindFor={sales:'invoices',purchases:'bills'};
const history=`SELECT t.id,t.document_type,t.payload,t.status,t.submitted_at,t.decided_at,t.decision_note,t.draft_id,
  u.email AS author,d.email AS approver FROM team_requests t JOIN users u ON u.id=t.submitted_by
  LEFT JOIN users d ON d.id=t.decided_by WHERE t.workspace_id=$1 AND ($2::boolean OR t.submitted_by=$3)
  ORDER BY (t.status='pending') DESC,t.submitted_at DESC`;

export function staffRoutes(router,pool){
  const route='/companies/:companyId/requests';
  const endpoint=fn=>async(req,res)=>{
    const result=await withTx(pool,async db=>{
      const user=req.user.id;
      const {rows:[ws]}=await db.query(`SELECT w.id,w.user_id,w.settings FROM workspaces w
        JOIN companies c ON c.id=w.company_id AND c.owner_id=w.user_id
        WHERE w.company_id=$1 AND w.currency='INR' FOR UPDATE OF w`,[req.params.companyId]);
      if(!ws)throw notFound('Linked workspace unavailable');
      let role='owner',grant;
      if(ws.user_id!==user){
        const {rows:[member]}=await db.query(`SELECT id,role FROM report_access
          WHERE company_id=$1 AND member_id=$2 AND revoked_at IS NULL FOR SHARE`,[req.params.companyId,user]);
        if(!member || !['administrator','sales','purchases'].includes(member.role))throw notFound('Team workspace unavailable');
        role=member.role;grant=member.id;
      }
      return fn({db,ws,user,grant,role,manager:['owner','administrator'].includes(role),req});
    });
    res.set('Cache-Control','private, no-store').json(result);
  };
  router.get(route,endpoint(async({db,ws,user,role,manager})=>{
    const contacts=manager?[]:(await db.query(`SELECT id,data->>'name' AS name FROM records
      WHERE workspace_id=$1 AND collection='contacts' AND data->>'type'=$2
      AND COALESCE(data->>'currency','INR')='INR' AND COALESCE(data->>'active','true')<>'false' ORDER BY name`,
      [ws.id,person(kindFor[role])])).rows;
    return {role,contacts,requests:(await db.query(history,[ws.id,manager,user])).rows};
  }));
  router.post(route,endpoint(async({db,ws,user,grant,role,req})=>{
    const b=req.body||{},type=kindFor[role];
    if(!type || b.type!==type)throw forbidden('Not permitted for this document type');
    if(!calendar(b.date)||!calendar(b.due)||b.due<b.date||!validText(b.contactId,128)||!validText(b.description,180)||
      !validText(b.reference,60)||typeof b.key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(b.key)||
      !Number.isSafeInteger(b.paise)||b.paise<=0||b.paise>99999999999) throw badRequest('Check reference, dates, description and positive amount');
    if(ws.settings.lockDate>=b.date)throw conflict('Books locked for this date');
    const name=await party(db,ws.id,type,b.contactId);
    const payload={name,contactId:b.contactId,date:b.date,due:b.due,description:b.description.trim(),reference:b.reference.trim(),paise:b.paise};
    const result=await db.query(`INSERT INTO team_requests(workspace_id,grant_id,submitted_by,action_key,document_type,payload)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[ws.id,grant,user,b.key,type,payload]);
    if(!result.rowCount)throw conflict('Already submitted. Refresh the request list.');
    return result.rows[0];
  }));
  router.post(route+'/:id',endpoint(async({db,ws,user,manager,req})=>{
    if(!manager)throw forbidden('Approval role required');
    const {decision,note=''}=req.body||{};
    if(!['approved','rejected'].includes(decision)||typeof note!=='string'||note.length>250||
        (decision==='rejected'&&!note.trim()))throw badRequest('Rejection requires a reason. Use up to 250 characters.');
    const {rows:[item]}=await db.query('SELECT * FROM team_requests WHERE workspace_id=$1 AND id::text=$2 FOR UPDATE',[ws.id,req.params.id]);
    if(!item)throw notFound('Request unavailable');
    if(item.submitted_by===user)throw forbidden('Another person must review this request');
    if(item.status!=='pending')throw conflict('Already reviewed. Refresh the request list.');
    let draft=null;
    if(decision==='approved'){
      const b=item.payload,type=item.document_type;
      const active=await db.query('SELECT id FROM report_access WHERE id=$1 AND revoked_at IS NULL FOR SHARE',[item.grant_id]);
      if(!active.rowCount)throw conflict('Submitter access ended. Reject this request and request a fresh submission.');
      if(ws.settings.lockDate>=b.date)throw conflict('Books locked for this date');
      if(await party(db,ws.id,type,b.contactId)!==b.name)throw conflict('Contact changed. Request a fresh submission.');
      draft=randomUUID();
      const record={id:draft,status:'draft',created:Date.now(),number:'REQ-'+draft.slice(0,12).toUpperCase(),
        ref:b.reference,contactId:b.contactId,date:b.date,due:b.due,rate:1,currency:'INR',
        lines:[{name:b.description,qty:1,rate:b.paise/100,tax:0,disc:0}],tags:{},discount:0,discType:'%',adj:0,
        notes:'',teamRequest:item.id};
      const error=validateRecord(type,record);
      if(error)throw badRequest(error);
      await db.query('INSERT INTO records(workspace_id,collection,id,data,updated_at) VALUES($1,$2,$3,$4,$5)',[ws.id,type,draft,record,record.created]);
      await db.query('UPDATE workspaces SET revision=revision+1 WHERE id=$1',[ws.id]);
    }
    await db.query(`UPDATE team_requests SET status=$1,decided_by=$2,decided_at=now(),decision_note=$3,draft_id=$4 WHERE id=$5`,
      [decision,user,note.trim(),draft,item.id]);
    return {status:decision,draft};
  }));
}
async function party(db,ws,type,id){
  const {rows:[row]}=await db.query("SELECT data FROM records WHERE workspace_id=$1 AND collection='contacts' AND id=$2",[ws,id]);
  const c=row?.data;
  if(!c || c.type!==person(type) || c.active===false || (c.currency||'INR')!=='INR')throw badRequest('Choose an active matching INR contact');
  return c.name;
}
