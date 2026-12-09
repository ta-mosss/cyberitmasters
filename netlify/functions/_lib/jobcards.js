// netlify/functions/_lib/jobcards.js
// Shared helper for automatic job card generation and revisioning.
const { FieldValue } = require('firebase-admin/firestore');

const STATUS_LABEL = {
  'open':'Open','new':'Open','assigned':'Assigned','in-progress':'In Progress',
  'on-hold':'On Hold','awaiting-customer':'Awaiting Customer','awaiting-parts':'Awaiting Parts',
  'scheduled':'Scheduled','en-route':'En Route','onsite':'Onsite','pending':'Pending',
  'awaiting-authorisation':'Awaiting Authorisation','awaiting-payment':'Awaiting Payment',
  'quoted':'Quoted','resolved':'Resolved','awaiting-signoff':'Awaiting Sign-Off','closed':'Closed',
};

function isoOf(v) {
  if (!v) return null;
  try {
    const d = typeof v.toDate === 'function' ? v.toDate() : new Date(v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  } catch { return null; }
}

function buildSnapshot(ticket, docId, opts = {}) {
  return {
    ticketRef: ticket.ref || ticket.ticketNumber || docId,
    ticketDocId: docId,
    completionDate: isoOf(ticket.resolvedAt) || isoOf(ticket.closedAt) || new Date().toISOString(),

    customer: {
      name:    ticket.clientName || ticket.name || '',
      company: ticket.company || '',
      phone:   ticket.phone || '',
      email:   ticket.email || ticket.requesterEmail || '',
      address: ticket.address || '',
    },
    asset: {
      deviceType:         ticket.deviceType || '',
      manufacturer:       ticket.manufacturer || '',
      modelNumber:        ticket.modelNumber || '',
      serialNumber:       ticket.serialNumber || '',
      operatingSystem:    ticket.operatingSystem || '',
      warrantyStatus:     ticket.warrantyStatus || '',
      conditionOnArrival: ticket.conditionOnArrival || '',
      accessories:        ticket.accessories || '',
    },
    ticketInfo: {
      service:      ticket.serviceSubCategoryLabel || ticket.serviceCategoryLabel || ticket.serviceType || '',
      priority:     ticket.priority || '',
      issueTitle:   ticket.issueTitle || ticket.problemDescription || '',
      issueDetail:  ticket.issueDetail || '',
      status:       ticket.status || '',
      statusLabel:  STATUS_LABEL[ticket.status] || ticket.status || '',
      createdAt:    isoOf(ticket.createdAt),
      quotationRef: ticket.quotationRef || '',
    },
    engineer: {
      name:  ticket.assignedEngineer || opts.engineerName || 'Unassigned',
      email: opts.engineerEmail || ticket.assignedEngineerEmail || '',
      uid:   ticket.assignedEngineerId || ticket.assignedUid || opts.engineerUid || '',
    },

    diagnosis:         opts.diagnosis         ?? ticket.diagnosis         ?? '',
    workPerformed:     opts.workPerformed     ?? ticket.workPerformed     ?? '',
    recommendations:   opts.recommendations   ?? ticket.recommendations   ?? '',
    outstandingIssues: opts.outstandingIssues ?? ticket.outstandingIssues ?? '',

    actions:     Array.isArray(ticket.timeline)    ? ticket.timeline.slice(-200) : [],
    parts:       Array.isArray(ticket.parts)       ? ticket.parts               : [],
    timeEntries: Array.isArray(ticket.timeEntries) ? ticket.timeEntries         : [],
    documents:   Array.isArray(ticket.attachments) ? ticket.attachments         : [],
    totalMinutes: Number(ticket.timeTrackedMinutes || ticket.timeSpentMinutes || 0),
    customerSignoff: ticket.clientSignoff || null,
  };
}

function diff(prev, next) {
  const changed = [];
  for (const k of ['diagnosis','workPerformed','recommendations','outstandingIssues']) {
    if ((prev[k] || '') !== (next[k] || '')) changed.push(k);
  }
  for (const k of ['actions','parts','timeEntries','documents']) {
    if (JSON.stringify(prev[k] || []) !== JSON.stringify(next[k] || [])) changed.push(k);
  }
  if (JSON.stringify(prev.customerSignoff || null) !== JSON.stringify(next.customerSignoff || null)) {
    changed.push('customerSignoff');
  }
  if ((prev.engineer?.name || '') !== (next.engineer?.name || '')) changed.push('engineer');
  return changed;
}

async function nextJobCardNumber(db) {
  const ref = db.collection('meta').doc('jobcardCounter');
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const current = snap.exists && Number.isInteger(snap.data().val) ? snap.data().val : 0;
    const next = current + 1;
    tx.set(ref, { val: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return next;
  });
}

function makeJobCardRef(n) {
  return `JC-${new Date().getFullYear()}-${String(n).padStart(4, '0')}`;
}

async function upsertJobCard(db, ticket, docId, opts = {}, actor = {}) {
  const jcDocId = `jc_${docId}`;
  const jcRef   = db.collection('jobcards').doc(jcDocId);
  const snapshot = buildSnapshot(ticket, docId, opts);
  const nowIso = new Date().toISOString();

  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(jcRef);
    if (!snap.exists) {
      tx.set(jcRef, {
        ref: null, docId: jcDocId,
        ...snapshot, revision: 1, status: 'final',
        createdAt: FieldValue.serverTimestamp(),
        createdByUid: actor.uid || null, createdByEmail: actor.email || null,
      });
      return { created: true, revision: 1, ref: null };
    }
    const prev = snap.data();
    const next = { ...snapshot };
    const changes = diff(prev, next);
    if (changes.length === 0) return { created: false, revision: prev.revision || 1, ref: prev.ref, unchanged: true };

    const newRev = (prev.revision || 1) + 1;
    tx.update(jcRef, {
      ...snapshot, revision: newRev,
      updatedAt: FieldValue.serverTimestamp(),
      updatedByUid: actor.uid || null, updatedByEmail: actor.email || null,
    });
    tx.set(jcRef.collection('revisions').doc(`rev_${newRev}`), {
      revision: newRev, at: nowIso, changes,
      byUid: actor.uid || null, byEmail: actor.email || null,
      snapshot: { ...snapshot, revision: newRev },
    });
    return { created: false, revision: newRev, ref: prev.ref };
  });

  if (result.created) {
    const num = await nextJobCardNumber(db);
    const ref = makeJobCardRef(num);
    await jcRef.update({ ref });
    await jcRef.collection('revisions').doc('rev_1').set({
      revision: 1, at: nowIso, changes: ['Initial generation'],
      byUid: actor.uid || null, byEmail: actor.email || null,
      snapshot: { ...snapshot, ref },
    });
    result.ref = ref;
  }
  return result;
}

module.exports = { upsertJobCard, buildSnapshot, nextJobCardNumber, makeJobCardRef, STATUS_LABEL };