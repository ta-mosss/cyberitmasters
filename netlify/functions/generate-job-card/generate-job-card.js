const { FieldValue } = require('firebase-admin/firestore');
const { verifyStaff } = require('../_lib/auth');

function headers(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  const allowed = String(process.env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  return {
    'Access-Control-Allow-Origin': allowed.length && allowed.includes(origin) ? origin : (allowed[0] || origin || '*'),
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
  };
}
const json = (status, body, event) => ({ statusCode: status, headers: headers(event), body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: headers(event), body: '' };
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed.' }, event);

  try {
    const staff = await verifyStaff(event);
    if (!['engineer', 'super_admin', 'operations_manager', 'service_manager', 'dispatcher'].includes(staff.role)) {
      return json(403, { error: 'You are not authorised to generate job cards.' }, event);
    }

    const body = JSON.parse(event.body || '{}');
    const ticketId = String(body.ticketId || '').trim();
    if (!ticketId) return json(400, { error: 'Ticket ID is required.' }, event);

    const ticketRef = staff.db.collection('tickets').doc(ticketId);
    const ticketSnap = await ticketRef.get();
    if (!ticketSnap.exists) return json(404, { error: 'Ticket not found.' }, event);
    const ticket = ticketSnap.data();

    if (staff.role === 'engineer' &&
      ticket.assignedEngineerId !== staff.decoded.uid &&
      ticket.assignedUid !== staff.decoded.uid) {
      return json(403, { error: 'This ticket is not assigned to you.' }, event);
    }

    const jobId = `jobcard_${ticketId}`;
    const jobRef = staff.db.collection('jobs').doc(jobId);
    const counterRef = staff.db.collection('meta').doc('counters');
    let jobNumber = null;
    let created = false;
    let revision = 1;

    await staff.db.runTransaction(async (tx) => {
      const currentTicketSnap = await tx.get(ticketRef);
      if (!currentTicketSnap.exists) throw Object.assign(new Error('Ticket no longer exists.'), { statusCode: 404 });
      const currentTicket = currentTicketSnap.data();
      if (staff.role === 'engineer' && currentTicket.assignedEngineerId !== staff.decoded.uid && currentTicket.assignedUid !== staff.decoded.uid) {
        throw Object.assign(new Error('This ticket is no longer assigned to you.'), { statusCode: 403 });
      }
      const existing = await tx.get(jobRef);
      const counterSnap = existing.exists ? null : await tx.get(counterRef);
      const currentYear = new Date().getFullYear();
      if (existing.exists) {
        const old = existing.data();
        jobNumber = old.jobNumber;
        revision = Number(old.revision || 1) + 1;
        const patch = {
          ...buildJobCard(currentTicket, ticketId, staff, body),
          jobNumber,
          revision,
          updatedAt: FieldValue.serverTimestamp(),
          lastUpdatedBy: staff.decoded.uid,
        };
        tx.set(jobRef, patch, { merge: true });
        tx.update(ticketRef, { jobCardId: jobId, jobCardNumber: jobNumber, jobCardRevision: revision, jobCardUpdatedAt: FieldValue.serverTimestamp() });
        tx.set(jobRef.collection('revisions').doc(String(revision).padStart(4, '0')), {
          revision, action: 'updated', changedBy: staff.decoded.uid,
          changedByName: staff.profile.displayName || staff.profile.name || staff.decoded.email || 'Staff',
          changedByRole: staff.role, snapshot: patch, createdAt: FieldValue.serverTimestamp(),
        });
        writePrivateActions(tx, jobRef, currentTicket, staff);
      } else {
        const yearKey = String(currentYear);
        const sequences = counterSnap.exists && counterSnap.data().jobCardSequenceByYear ? counterSnap.data().jobCardSequenceByYear : {};
        const next = (Number(sequences[yearKey]) || 0) + 1;
        jobNumber = `JC-${currentYear}-${String(next).padStart(4, '0')}`;
        created = true;
        revision = 1;
        tx.set(counterRef, { jobCardSequenceByYear: { ...sequences, [yearKey]: next }, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

        const record = {
          ...buildJobCard(currentTicket, ticketId, staff, body),
          jobNumber, revision, createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(), createdBy: staff.decoded.uid,
        };
        tx.set(jobRef, record);
        tx.update(ticketRef, { jobCardId: jobId, jobCardNumber: jobNumber, jobCardRevision: 1, jobCardUpdatedAt: FieldValue.serverTimestamp() });
        tx.set(jobRef.collection('revisions').doc('0001'), {
          revision: 1, action: 'generated', changedBy: staff.decoded.uid,
          changedByName: staff.profile.displayName || staff.profile.name || staff.decoded.email || 'Staff',
          changedByRole: staff.role, snapshot: record, createdAt: FieldValue.serverTimestamp(),
        });
        writePrivateActions(tx, jobRef, currentTicket, staff);
      }
    });

    await staff.db.collection('auditLogs').add({
      action: created ? 'jobcard.generated' : 'jobcard.updated',
      jobNumber, jobId, ticketId, ticketRef: ticket.ref || ticket.ticketNumber || ticketId,
      actor: staff.decoded.email || staff.decoded.uid, actorUid: staff.decoded.uid,
      actorRole: staff.role, revision, createdAt: FieldValue.serverTimestamp(),
    });

    return json(200, { success: true, created, jobId, jobNumber, revision }, event);
  } catch (error) {
    console.error('generate-job-card error', error);
    return json(error.statusCode || 500, { error: error.message || 'Unable to generate job card.' }, event);
  }
};

function buildJobCard(currentTicket, ticketId, staff, body) {
  const customer = {
    customerId: currentTicket.customerId || currentTicket.requesterUid || null,
    name: currentTicket.clientName || currentTicket.name || currentTicket.company || '',
    company: currentTicket.company || '',
    email: currentTicket.email || '',
    phone: currentTicket.phone || '',
    address: currentTicket.address || '',
  };
  const visibleNotes = [
    ...(Array.isArray(currentTicket.notes) ? currentTicket.notes : []),
    ...(Array.isArray(currentTicket.timeline) ? currentTicket.timeline : []),
  ].filter(note => note && (note.visibility === 'customer' || note.type === 'customer-visible') && note.internal !== true)
    .map(note => ({ ...note }));
  return {
    type: 'job-card', ticketId, ticketRef: currentTicket.ref || currentTicket.ticketNumber || ticketId,
    customer, customerId: customer.customerId, customerName: customer.company || customer.name,
    customerEmail: customer.email, customerPhone: customer.phone, assignedEngineerId: currentTicket.assignedEngineerId || currentTicket.assignedUid || staff.decoded.uid,
    ticketInformation: {
      issueTitle: currentTicket.issueTitle || '', issueDetail: currentTicket.issueDetail || currentTicket.problemDescription || '',
      serviceCategory: currentTicket.serviceCategoryLabel || currentTicket.serviceCategory || '',
      serviceSubCategory: currentTicket.serviceSubCategoryLabel || currentTicket.serviceSubCategory || '',
      priority: currentTicket.priority || '', status: currentTicket.status || '',
      device: [currentTicket.deviceType, currentTicket.manufacturer, currentTicket.modelNumber || currentTicket.model, currentTicket.serialNumber].filter(Boolean).join(' · '),
      siteAddress: currentTicket.address || '',
    },
    workOrder: body.workOrder || currentTicket.workOrder || null,
    diagnosis: body.diagnosis || currentTicket.engineerDiagnosis || '',
    workPerformed: body.workPerformed || currentTicket.workPerformed || '',
    actions: visibleNotes,
    partsUsed: Array.isArray(currentTicket.parts) ? currentTicket.parts : [],
    timeSpentMinutes: Number(currentTicket.timeSpentMinutes || currentTicket.timeTrackedMinutes || 0),
    attachments: Array.isArray(currentTicket.attachments) ? currentTicket.attachments : [],
    recommendations: body.recommendations || currentTicket.recommendations || '',
    outstandingIssues: body.outstandingIssues || currentTicket.outstandingIssues || '',
    completionDate: currentTicket.resolvedAt || currentTicket.completedAt || new Date().toISOString(),
    engineer: {
      uid: currentTicket.engineerId || staff.decoded.uid,
      name: currentTicket.engineerName || staff.profile.displayName || staff.profile.name || staff.decoded.email || '',
    },
    customerSignoff: currentTicket.clientSignoff || null,
    status: 'completed',
    source: 'ticket-completion',
  };
}


function writePrivateActions(tx, jobRef, currentTicket, staff) {
  const rows = [
    ...(Array.isArray(currentTicket.notes) ? currentTicket.notes : []),
    ...(Array.isArray(currentTicket.timeline) ? currentTicket.timeline : []),
  ].slice(-300);
  rows.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const rawId = String(entry.id || `${entry.source || entry.authorId || 'activity'}-${index}`);
    const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    tx.set(jobRef.collection('privateActions').doc(id), {
      ...entry, actionId: id, ticketRef: currentTicket.ref || currentTicket.ticketNumber || currentTicket.id,
      recordedAt: entry.at || entry.createdAt || null, capturedAt: FieldValue.serverTimestamp(),
      visibility: entry.visibility || (entry.type === 'internal-only' ? 'internal' : 'unspecified'),
    }, { merge: true });
  });
}
