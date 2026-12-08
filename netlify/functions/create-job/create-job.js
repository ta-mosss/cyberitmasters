const { FieldValue } = require('firebase-admin/firestore');
const { verifyStaff } = require('../_lib/auth');

function headers(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  const allowed = String(process.env.ALLOWED_ORIGINS || '').split(',').map(x=>x.trim()).filter(Boolean);
  return {'Access-Control-Allow-Origin': allowed.length && allowed.includes(origin) ? origin : (allowed[0] || origin || '*'),'Vary':'Origin','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
}
const json=(status,body,event)=>({statusCode:status,headers:headers(event),body:JSON.stringify(body)});

exports.handler = async event => {
  if(event.httpMethod==='OPTIONS') return {statusCode:204,headers:headers(event),body:''};
  if(event.httpMethod!=='POST') return json(405,{error:'Method not allowed'},event);
  try {
    const staff = await verifyStaff(event,{managersOnly:true});
    const body = JSON.parse(event.body || '{}');
    const ticketRef = String(body.ticketRef || '').trim();
    const ticketSnap = ticketRef ? await staff.db.collection('tickets').doc(ticketRef).get() : null;
    const ticket = ticketSnap?.exists ? ticketSnap.data() : null;
    if(ticketRef && !ticket) return json(404,{error:'Ticket not found.'},event);

    const counter = staff.db.collection('meta').doc('counters');
    const jobsCollection = staff.db.collection('jobs');
    const job = ticketRef ? jobsCollection.doc(`jobcard_${ticketRef}`) : jobsCollection.doc();
    let number;
    let created = false;
    await staff.db.runTransaction(async tx => {
      const existing = await tx.get(job);
      if (existing.exists) { number = existing.data().jobNumber; return; }
      const snap = await tx.get(counter);
      const year = new Date().getFullYear();
      const yearKey = String(year);
      const sequences = snap.exists && snap.data().jobCardSequenceByYear ? snap.data().jobCardSequenceByYear : {};
      const next = (Number(sequences[yearKey]) || 0) + 1;
      number = `JC-${year}-${String(next).padStart(4,'0')}`;
      created = true;
      tx.set(counter,{jobCardSequenceByYear:{...sequences,[yearKey]:next},updatedAt:FieldValue.serverTimestamp()},{merge:true});
      const record = {
        jobNumber:number,ticketId:ticketRef||null,customerId:ticket?.customerId || ticket?.requesterUid || null,customerEmail:ticket?.email || '',customerPhone:ticket?.phone || '',ticketRef:ticketRef||null,customerName:String(body.customerName || ticket?.company || ticket?.clientName || ticket?.name || ''),
        jobType:String(body.jobType||'Onsite'),assignedEngineer:String(body.assignedEngineer||'Unassigned'),assignedEngineerId:String(body.assignedEngineerId || ticket?.assignedEngineerId || ''),
        scheduledDate:String(body.scheduledDate||''),scheduledTime:String(body.scheduledTime||''),priority:String(body.priority||'medium'),
        scope:String(body.scope||'').slice(0,12000),status:String(body.status||'scheduled'),revision:1,createdBy:staff.decoded.uid,createdByEmail:staff.decoded.email||null,
        createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()
      };
      tx.set(job, record);
      tx.set(job.collection('revisions').doc('0001'), { revision: 1, action: 'created', changedBy: staff.decoded.uid, changedByName: staff.profile.displayName || staff.profile.name || staff.decoded.email || 'Management', changedByRole: staff.role, snapshot: record, createdAt: FieldValue.serverTimestamp() });
    });
    if (created) await staff.db.collection('auditLogs').add({action:'job.created',jobNumber:number,ticketRef:ticketRef||null,actor:staff.decoded.email||staff.decoded.uid,actorUid:staff.decoded.uid,actorRole:staff.role,createdAt:FieldValue.serverTimestamp()});
    return json(200,{success:true,created,jobNumber:number,jobId:job.id},event);
  } catch(e){ console.error('create-job error',e); return json(e.statusCode||500,{error:e.message||'Internal server error.'},event); }
};
