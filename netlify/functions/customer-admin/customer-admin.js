const { FieldValue } = require('firebase-admin/firestore');
const { verifyStaff } = require('../_lib/auth');

function response(statusCode, body, event) {
  const origin = event?.headers?.origin || event?.headers?.Origin || '';
  const allowed = String(process.env.ALLOWED_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean);
  const allowOrigin = allowed.length ? (allowed.includes(origin) ? origin : allowed[0]) : (origin || '*');
  return { statusCode, headers: {
    'Content-Type': 'application/json', 'Access-Control-Allow-Origin': allowOrigin,
    'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  }, body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return response(204, {}, event);
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed.' }, event);
  try {
    const staff = await verifyStaff(event);
    if (staff.role !== 'super_admin') return response(403, { error: 'Super administrator access required.' }, event);
    const body = JSON.parse(event.body || '{}');
    const action = String(body.action || '');
    const uid = String(body.uid || '').trim();

    if (action === 'onboard') {
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      const company = String(body.company || '').trim();
      const phone = String(body.phone || '').trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
        return response(400, { error: 'A valid email address and customer name are required.' }, event);
      }
      let user;
      try {
        user = await staff.auth.createUser({ email, displayName: name, emailVerified: false, disabled: false });
      } catch (error) {
        if (error.code === 'auth/email-already-exists') return response(409, { error: 'An account with this email already exists. Use Edit Customer for an existing account.' }, event);
        throw error;
      }
      const customer = { customerId: user.uid, uid: user.uid, name, company, email, phone, active: true, status: 'active', onboardedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
      await staff.db.collection('customers').doc(user.uid).set(customer);
      await staff.db.collection('users').doc(user.uid).set({ uid: user.uid, name, displayName: name, company, email, phone, role: 'customer', active: true, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      const link = await staff.auth.generatePasswordResetLink(email);
      await staff.db.collection('auditLogs').add({ action: 'customer.onboarded', customerUid: user.uid, customerEmail: email, actorUid: staff.decoded.uid, actorEmail: staff.decoded.email || null, actorRole: staff.role, createdAt: FieldValue.serverTimestamp() });
      return response(200, { success: true, uid: user.uid, email, passwordSetupLink: link, message: 'Customer account created. Share the secure password setup link with the customer.' }, event);
    }

    if (!uid) return response(400, { error: 'Customer uid is required.' }, event);
    const customerRef = staff.db.collection('customers').doc(uid);
    const userRef = staff.db.collection('users').doc(uid);

    if (action === 'update') {
      const allowed = ['name', 'company', 'email', 'phone', 'address', 'status', 'active', 'contactPerson'];
      const updates = {};
      allowed.forEach((key) => { if (body[key] !== undefined) updates[key] = body[key]; });
      const authUpdates = {};
      if (updates.email) authUpdates.email = updates.email;
      if (updates.name) authUpdates.displayName = updates.name;
      if (updates.active !== undefined) authUpdates.disabled = !updates.active;
      if (Object.keys(authUpdates).length) await staff.auth.updateUser(uid, authUpdates);
      updates.updatedAt = FieldValue.serverTimestamp();
      await customerRef.set(updates, { merge: true });
      await userRef.set({ ...updates, ...(updates.name ? { displayName: updates.name } : {}), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      await staff.db.collection('auditLogs').add({ action: 'customer.updated', customerUid: uid, actorUid: staff.decoded.uid, actorEmail: staff.decoded.email || null, actorRole: staff.role, changes: allowed.filter((key) => body[key] !== undefined), createdAt: FieldValue.serverTimestamp() });
      return response(200, { success: true }, event);
    }

    if (action === 'delete') {
      const snap = await customerRef.get();
      const customer = snap.exists ? snap.data() : {};
      try { await staff.auth.deleteUser(uid); } catch (error) { if (error.code !== 'auth/user-not-found') throw error; }
      await customerRef.delete();
      await userRef.delete();
      await staff.db.collection('auditLogs').add({ action: 'customer.deleted', customerUid: uid, customerEmail: customer.email || null, actorUid: staff.decoded.uid, actorEmail: staff.decoded.email || null, actorRole: staff.role, retainedTicketHistory: true, createdAt: FieldValue.serverTimestamp() });
      return response(200, { success: true, message: 'Customer portal account deleted. Historical tickets and job records were retained.' }, event);
    }

    return response(400, { error: 'Unsupported customer administration action.' }, event);
  } catch (error) {
    console.error('customer-admin error:', error);
    return response(error.statusCode || 500, { error: error.message || 'Internal server error.' }, event);
  }
};
