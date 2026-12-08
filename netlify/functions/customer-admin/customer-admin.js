const { FieldValue } = require('firebase-admin/firestore');
const { verifyStaff } = require('../_lib/auth');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed.' }) };
  try {
    const staff = await verifyStaff(event, { managersOnly: true });
    if (staff.role !== 'super_admin') return { statusCode: 403, body: JSON.stringify({ error: 'Super Admin access required.' }) };
    const body = JSON.parse(event.body || '{}');
    const action = String(body.action || '');
    if (action === 'create') {
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      if (!email || !name) return { statusCode: 400, body: JSON.stringify({ error: 'Customer name and email are required.' }) };
      const user = await staff.auth.createUser({ email, displayName: name, disabled: false });
      await staff.auth.setCustomUserClaims(user.uid, { role: 'customer', active: true });
      const profile = { customerId: user.uid, uid: user.uid, name, company: String(body.company || ''), email, phone: String(body.phone || ''), address: String(body.address || ''), status: 'active', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdBy: staff.decoded.uid };
      await Promise.all([
        staff.db.collection('users').doc(user.uid).set({ uid: user.uid, role: 'customer', active: true, displayName: name, name, email, phone: profile.phone, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }),
        staff.db.collection('customers').doc(user.uid).set(profile),
      ]);
      const passwordResetLink = await staff.auth.generatePasswordResetLink(email);
      await staff.db.collection('auditLogs').add({ action: 'customer.created', customerId: user.uid, customerEmail: email, actorUid: staff.decoded.uid, actorRole: staff.role, createdAt: FieldValue.serverTimestamp() });
      return { statusCode: 200, body: JSON.stringify({ success: true, uid: user.uid, passwordResetLink }) };
    }

    const uid = String(body.uid || '').trim();
    if (!uid) return { statusCode: 400, body: JSON.stringify({ error: 'Customer UID is required.' }) };
    if (action === 'update') {
      const changes = body.changes || {};
      const allowed = ['name', 'company', 'email', 'phone', 'address'];
      const clean = Object.fromEntries(Object.entries(changes).filter(([key]) => allowed.includes(key)).map(([key, value]) => [key, String(value || '').trim()]));
      const userChanges = {};
      if (clean.name) userChanges.displayName = clean.name;
      if (clean.email) userChanges.email = clean.email;
      if (Object.keys(userChanges).length) await staff.auth.updateUser(uid, userChanges);
      await Promise.all([
        staff.db.collection('customers').doc(uid).set({ ...clean, customerId: uid, uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true }),
        staff.db.collection('users').doc(uid).set({ ...(clean.name ? { name: clean.name, displayName: clean.name } : {}), ...(clean.email ? { email: clean.email } : {}), ...(clean.phone ? { phone: clean.phone } : {}), updatedAt: FieldValue.serverTimestamp() }, { merge: true }),
      ]);
      await staff.db.collection('auditLogs').add({ action: 'customer.updated', customerId: uid, changes: clean, actorUid: staff.decoded.uid, actorRole: staff.role, createdAt: FieldValue.serverTimestamp() });
      return { statusCode: 200, body: JSON.stringify({ success: true }) };
    }
    if (action === 'delete') {
      if (uid === staff.decoded.uid) return { statusCode: 400, body: JSON.stringify({ error: 'Cannot delete your own account.' }) };
      const target = await staff.auth.getUser(uid);
      await staff.db.collection('auditLogs').add({ action: 'customer.deleted', customerId: uid, customerEmail: target.email || null, actorUid: staff.decoded.uid, actorRole: staff.role, createdAt: FieldValue.serverTimestamp() });
      await Promise.all([
        staff.db.collection('customers').doc(uid).delete(),
        staff.db.collection('users').doc(uid).delete(),
        staff.auth.deleteUser(uid),
      ]);
      return { statusCode: 200, body: JSON.stringify({ success: true }) };
    }
    return { statusCode: 400, body: JSON.stringify({ error: 'Unsupported customer action.' }) };
  } catch (error) {
    console.error('customer-admin error', error);
    return { statusCode: error.statusCode || 500, body: JSON.stringify({ error: error.message || 'Customer administration failed.' }) };
  }
};
