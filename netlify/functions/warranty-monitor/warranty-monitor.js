const { FieldValue } = require('firebase-admin/firestore');
const { initAdmin } = require('../_lib/auth');
const { Resend } = require('resend');

// Runs daily at 09:00 SAST (07:00 UTC). A reminder is sent once at 30, 7,
// and 1 day before expiry, and once on the expiry date.
exports.config = { schedule: '0 7 * * *' };
exports.handler = async () => {
  const { db } = initAdmin();
  const assets = await db.collection('assets').get();
  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const windows = new Set([30, 7, 1, 0]);
  let sent = 0;
  for (const snap of assets.docs) {
    const asset = snap.data();
    if (!asset.warrantyExpiry || asset.status === 'retired' || asset.status === 'disposed') continue;
    const expiry = new Date(`${asset.warrantyExpiry}T00:00:00.000Z`);
    if (Number.isNaN(expiry.getTime())) continue;
    const days = Math.round((expiry - today) / 86400000);
    if (!windows.has(days)) continue;
    const customerId = asset.customerId;
    if (!customerId) continue;
    const [customerSnap, userSnap] = await Promise.all([
      db.collection('customers').doc(customerId).get(),
      db.collection('users').doc(customerId).get(),
    ]);
    const customer = customerSnap.exists ? customerSnap.data() : {};
    const user = userSnap.exists ? userSnap.data() : {};
    const email = customer.email || user.email || '';
    if (!email || !resend) continue;
    const reminderId = `${snap.id}_${asset.warrantyExpiry}_${days}`;
    const reminderRef = db.collection('warrantyReminders').doc(reminderId);
    const existing = await reminderRef.get();
    if (existing.exists) continue;
    const label = days === 0 ? 'expires today' : `expires in ${days} days`;
    const subject = `Warranty reminder: ${asset.name || asset.assetTag || 'Your registered asset'}`;
    const body = `<p>Hello ${customer.name || user.displayName || 'there'},</p><p>The warranty for <strong>${asset.name || asset.assetTag || 'your registered asset'}</strong> (${asset.serialNumber || 'serial number not recorded'}) ${label} on ${asset.warrantyExpiry}.</p><p>Please contact Cyber I.T Masters if you need assistance with renewal or support arrangements.</p>`;
    try {
      const result = await resend.emails.send({ from: process.env.TICKETS_FROM_EMAIL, to: email, subject, html: body });
      if (result.error) throw new Error(result.error.message);
      await reminderRef.set({ assetId: snap.id, customerId, email, daysToExpiry: days, warrantyExpiry: asset.warrantyExpiry, providerMessageId: result.data?.id || null, sentAt: FieldValue.serverTimestamp() });
      sent += 1;
    } catch (error) { console.error('Warranty reminder failed for asset', snap.id, error); }
  }
  return { statusCode: 200, body: JSON.stringify({ success: true, remindersSent: sent }) };
};
