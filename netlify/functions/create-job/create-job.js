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
    if (ticketRef.length > 128 || ticketRef.includes('/')) return json(400,{error:'Invalid ticket reference.'},event);
    const ticketSnap = ticketRef ? await staff.db.collection('tickets').doc(ticketRef).get() : null;
    const ticket = ticketSnap?.exists ? ticketSnap.data() : null;
    if(ticketRef && !ticket) return json(404,{error:'Ticket not found.'},event);
    if (ticketRef) {
      const linked = await staff.db.collection('jobs').where('ticketRef', '==', ticketRef).limit(1).get();
      if (!linked.empty) {
        const existingJob = linked.docs[0];
        if (!ticket.jobCardId) {
          await staff.db.collection('tickets').doc(ticketRef).update({
            jobCardId: existingJob.id,
            jobCardNumber: existingJob.data().jobNumber || existingJob.id,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return json(200, { success: true, created: false, jobNumber: existingJob.data().jobNumber || existingJob.id, jobId: existingJob.id }, event);
      }
    }

    const counter = staff.db.collection('meta').doc('counters');
    const jobId = ticketRef ? `ticket-${ticketRef}` : null;
    const job = jobId ? staff.db.collection('jobs').doc(jobId) : staff.db.collection('jobs').doc();
    let number;
    let created = false;
    await staff.db.runTransaction(async tx => {
      const existing = await tx.get(job);
      if (existing.exists) {
        number = existing.data().jobNumber || existing.id;
        return;
      }
      const snap = await tx.get(counter);
      const ticketDocRef = ticketRef ? staff.db.collection('tickets').doc(ticketRef) : null;
      const ticketState = ticketDocRef ? await tx.get(ticketDocRef) : null;
      const current = snap.exists && Number.isInteger(snap.data().jobSequence) ? snap.data().jobSequence : 0;
      const next = current + 1;
      number = `JOB-${String(next).padStart(7,'0')}`;
      if(snap.exists) tx.update(counter,{jobSequence:next,updatedAt:FieldValue.serverTimestamp()});
      else tx.set(counter,{jobSequence:next,updatedAt:FieldValue.serverTimestamp()},{merge:true});
      tx.set(job,{
        jobNumber:number,ticketRef:ticketRef||null,ticketId:ticketRef||null,
        customerId:ticket?.customerId || ticket?.requesterUid || null,
        customerName:String(body.customerName || ticket?.company || ticket?.clientName || ticket?.name || ''),
        company:String(ticket?.company || body.company || ''),
        customerEmail:String(ticket?.email || body.customerEmail || ''),
        customerPhone:String(ticket?.phone || body.customerPhone || ''),
        contactName:String(ticket?.clientName || ticket?.name || ''),
        siteAddress:String(ticket?.address || body.siteAddress || ''),
        issueTitle:String(ticket?.issueTitle || body.issueTitle || ''),
        problemDescription:String(ticket?.problemDescription || ticket?.issueDetail || body.scope || '').slice(0,12000),
        deviceType:String(ticket?.deviceType || body.deviceType || ''),
        manufacturer:String(ticket?.manufacturer || body.manufacturer || ''),
        modelNumber:String(ticket?.modelNumber || body.modelNumber || ''),
        serialNumber:String(ticket?.serialNumber || body.serialNumber || ''),
        jobType:String(body.jobType||'Onsite'),assignedEngineer:String(body.assignedEngineer||ticket?.assignedEngineer||'Unassigned'),
        scheduledDate:String(body.scheduledDate||''),scheduledTime:String(body.scheduledTime||''),priority:String(body.priority||ticket?.priority||'medium'),
        scope:String(body.scope||ticket?.problemDescription||ticket?.issueDetail||'').slice(0,12000),
        status:String(body.status||'scheduled'),createdBy:staff.decoded.uid,createdByEmail:staff.decoded.email||null,
        createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()
      });
      if (ticketDocRef && ticketState?.exists) tx.update(ticketDocRef, {
        jobCardId: job.id, jobCardNumber: number, updatedAt: FieldValue.serverTimestamp()
      });
      created = true;
    });
    if (created) await staff.db.collection('auditLogs').add({action:'job.created',jobNumber:number,ticketRef:ticketRef||null,actor:staff.decoded.email||staff.decoded.uid,actorUid:staff.decoded.uid,createdAt:FieldValue.serverTimestamp()});
    return json(200,{success:true,created,jobNumber:number,jobId:job.id},event);
  } catch(e){ console.error('create-job error',e); return json(e.statusCode||500,{error:e.message||'Internal server error.'},event); }
};
