// netlify/functions/jobcard-upsert.js
const { verifyStaff } = require('./_lib/auth');
const { upsertJobCard } = require('./_lib/jobcards');
const { FieldValue } = require('firebase-admin/firestore');

function cors(event) {
  const origin  = event.headers?.origin || event.headers?.Origin || '';
  const allowed = String(process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : (origin || '*'),
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };
}
const json = (s, b, e) => ({ statusCode: s, headers: cors(e), body: JSON.stringify(b) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors(event), body: '' };
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' }, event);

  try {
    const staff = await verifyStaff(event);
    const body  = JSON.parse(event.body || '{}');
    const ticketDocId = String(body.ticketDocId || '').trim();
    if (!ticketDocId) return json(400, { error: 'ticketDocId is required.' }, event);

    const tRef  = staff.db.collection('tickets').doc(ticketDocId);
    const tSnap = await tRef.get();
    if (!tSnap.exists) return json(404, { error: 'Ticket not found.' }, event);
    const ticket = tSnap.data();

    if (staff.role === 'engineer') {
      const assigned = ticket.assignedEngineerId || ticket.assignedUid;
      if (assigned && assigned !== staff.decoded.uid) {
        return json(403, { error: 'Engineer is not assigned to this ticket.' }, event);
      }
    }

    const result = await upsertJobCard(
      staff.db, ticket, ticketDocId,
      {
        diagnosis:         body.diagnosis,
        workPerformed:     body.workPerformed,
        recommendations:   body.recommendations,
        outstandingIssues: body.outstandingIssues,
        engineerName:      ticket.assignedEngineer,
        engineerEmail:     staff.decoded.email || '',
        engineerUid:       staff.decoded.uid,
      },
      { uid: staff.decoded.uid, email: staff.decoded.email || '' }
    );

    await staff.db.collection('auditLogs').add({
      action: result.created ? 'jobcard.created' : 'jobcard.revised',
      ticketRef: ticket.ref || ticketDocId,
      jobCardRef: result.ref,
      revision: result.revision,
      actorUid: staff.decoded.uid,
      actorEmail: staff.decoded.email || null,
      actorRole: staff.role,
      source: body.source || 'staff-portal',
      createdAt: FieldValue.serverTimestamp(),
    });

    return json(200, {
      success: true,
      jobCardRef: result.ref,
      jobCardDocId: `jc_${ticketDocId}`,
      revision: result.revision,
      created: result.created,
      unchanged: !!result.unchanged,
    }, event);
  } catch (e) {
    console.error('jobcard-upsert error', e);
    return json(e.statusCode || 500, { error: e.message || 'Internal error' }, event);
  }
};