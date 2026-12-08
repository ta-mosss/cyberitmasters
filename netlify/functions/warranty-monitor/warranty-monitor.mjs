import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { Resend } from 'resend';

export const config = { schedule: '0 5 * * *' }; // 07:00 South Africa Standard Time (UTC+2)

export default async function warrantyMonitor() {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
  if (!getApps().length) initializeApp({
    credential: cert(serviceAccount),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
  const db = getFirestore();
  const today = new Date().toISOString().slice(0, 10);
  const snapshot = await db.collection('assets').where('warrantyExpiry', '<=', today).limit(250).get();
  const resend = new Resend(process.env.RESEND_API_KEY);
  const from = process.env.TICKETS_FROM_EMAIL;
  let sent = 0, skipped = 0, failed = 0;

  for (const assetDoc of snapshot.docs) {
    const asset = assetDoc.data();
    if (asset.workmanshipWarranty === false || asset.warrantyNotifiedAt || !asset.customerEmail) {
      skipped += 1;
      continue;
    }
    const customerName = asset.customerName || asset.company || 'Customer';
    const device = [asset.manufacturer, asset.modelNumber, asset.type || asset.deviceType].filter(Boolean).join(' ');
    const subject = `Workmanship warranty expired - ${asset.assetTag || asset.name || assetDoc.id}`;
    const html = `<p>Dear ${String(customerName).replace(/[&<>"]/g, '')},</p>
      <p>This is a courtesy notification from Cyber I.T Masters that the recorded workmanship warranty for the following device has expired.</p>
      <ul><li><b>Asset:</b> ${String(asset.name || asset.assetTag || assetDoc.id).replace(/[&<>"]/g, '')}</li>
      <li><b>Device:</b> ${String(device || 'Technology asset').replace(/[&<>"]/g, '')}</li>
      <li><b>Serial number:</b> ${String(asset.serialNumber || 'Not recorded').replace(/[&<>"]/g, '')}</li>
      <li><b>Warranty expiry:</b> ${asset.warrantyExpiry}</li></ul>
      <p>If you require further assistance, please contact Cyber I.T Masters.</p><p>Regards,<br/>Cyber I.T Masters</p>`;
    try {
      const { data, error } = await resend.emails.send({ from, to: asset.customerEmail, subject, html });
      if (error) throw new Error(error.message);
      await assetDoc.ref.update({
        warrantyNotifiedAt: FieldValue.serverTimestamp(),
        warrantyNotificationStatus: 'sent',
        warrantyNotificationMessageId: data?.id || null,
        warrantyNotificationError: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await db.collection('auditLogs').add({
        action: 'asset.warranty_expiry_notified', assetId: assetDoc.id,
        customerEmail: asset.customerEmail, actor: 'warranty-monitor',
        createdAt: FieldValue.serverTimestamp(),
      });
      sent += 1;
    } catch (error) {
      console.error(`Warranty email failed for asset ${assetDoc.id}:`, error);
      await assetDoc.ref.update({
        warrantyNotificationStatus: 'failed',
        warrantyNotificationError: String(error.message || error).slice(0, 500),
        warrantyNotificationCheckedAt: FieldValue.serverTimestamp(),
      });
      failed += 1;
    }
  }
  console.log(`Warranty monitor ${today}: ${sent} sent, ${skipped} skipped, ${failed} failed.`);
}
