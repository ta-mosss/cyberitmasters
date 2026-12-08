import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, assertFirebase } from '../../services/firebase/app';
import { Card, Empty, Badge, Toolbar, Modal, Field } from './ManagementShared';

const blankAsset = { name: '', assetTag: '', customerName: '', customerId: '', company: '', customerEmail: '', customerPhone: '', type: 'Laptop', manufacturer: '', modelNumber: '', serialNumber: '', location: '', ticketRef: '', installationDate: '', warrantyMonths: '12', warrantyExpiry: '', warrantyProvider: 'Cyber I.T Masters', workmanshipWarranty: true, status: 'active', notes: '' };
const datePlusMonths = (date, months) => { if (!date || !months) return ''; const d = new Date(`${date}T12:00:00`); d.setMonth(d.getMonth() + Number(months)); return d.toISOString().slice(0, 10); };

export default function ManagementAssetsPage() {
  const { data, auth, canWrite } = useOutletContext();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState(blankAsset);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const isSuperAdmin = auth?.role === 'super_admin';
  const rows = useMemo(() => data.assets.filter((asset) => JSON.stringify(asset).toLowerCase().includes(search.toLowerCase())), [data.assets, search]);
  const expiring = rows.filter((asset) => asset.warrantyExpiry && new Date(`${asset.warrantyExpiry}T23:59:59`) < new Date());
  const set = (key, value) => setForm((current) => {
    const next = { ...current, [key]: value };
    if (key === 'installationDate' || key === 'warrantyMonths') next.warrantyExpiry = datePlusMonths(next.installationDate, next.warrantyMonths);
    return next;
  });

  function edit(asset) {
    setSelected(asset); setEditorOpen(true);
    setForm({ ...blankAsset, ...asset, warrantyMonths: String(asset.warrantyMonths || 12), workmanshipWarranty: asset.workmanshipWarranty !== false });
  }

  async function save(event) {
    event.preventDefault(); if (!canWrite) return;
    setBusy(true); setMessage('');
    try {
      assertFirebase();
      const payload = { ...form, warrantyMonths: Number(form.warrantyMonths || 0), updatedAt: serverTimestamp() };
      delete payload.id;
      if (selected) await updateDoc(doc(db, 'assets', selected.id), payload);
      else await addDoc(collection(db, 'assets'), { ...payload, createdAt: serverTimestamp(), createdBy: auth?.user?.uid || null });
      setSelected(null); setEditorOpen(false); setForm(blankAsset); setMessage('Asset register updated.');
    } catch (error) { setMessage(error.message || 'Could not save asset.'); }
    finally { setBusy(false); }
  }

  async function remove(asset) {
    if (!isSuperAdmin || !window.confirm(`Permanently delete asset ${asset.assetTag || asset.serialNumber || asset.name || asset.id}?`)) return;
    try { await deleteDoc(doc(db, 'assets', asset.id)); setMessage('Asset deleted.'); setSelected(null); }
    catch (error) { setMessage(error.message || 'Could not delete asset.'); }
  }

  return <div className="management-page"><Card title="Asset & Warranty Register" eyebrow="CUSTOMER EQUIPMENT / CMDB" actions={<button className="management-btn management-btn-primary" type="button" disabled={!canWrite} onClick={() => { setSelected(null); setForm(blankAsset); setEditorOpen(true); }}>+ Register asset</button>}>
    <Toolbar><input className="management-input" placeholder="Search asset tag, serial, customer, device…" value={search} onChange={(event) => setSearch(event.target.value)} /><span className="management-chip">{rows.length} assets</span><span className="management-chip">{expiring.length} expired warranties</span></Toolbar>
    {message && <div className="management-inline-message">{message}</div>}
    {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Asset</th><th>Customer</th><th>Type / Model</th><th>Serial</th><th>Warranty expiry</th><th>Status</th><th>Location</th><th>Client notice</th></tr></thead><tbody>{rows.map((asset) => {
      const expired = asset.warrantyExpiry && new Date(`${asset.warrantyExpiry}T23:59:59`) < new Date();
      return <tr key={asset.id} className="management-click-row" onClick={() => edit(asset)}><td><strong>{asset.name || asset.assetTag || asset.id}</strong><small>{asset.assetTag || 'No tag'} · {asset.ticketRef || 'No ticket ref'}</small></td><td>{asset.company || asset.customerName || '—'}</td><td>{asset.deviceType || asset.type || '—'} {[asset.manufacturer, asset.modelNumber].filter(Boolean).join(' ')}</td><td>{asset.serialNumber || '—'}</td><td><Badge value={expired ? 'warranty expired' : asset.warrantyExpiry || 'not recorded'} /></td><td><Badge value={asset.status || 'active'} /></td><td>{asset.location || asset.address || '—'}</td><td>{expired && asset.customerPhone ? <a className="management-btn management-btn-ghost" href={`https://wa.me/${String(asset.customerPhone).replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${asset.customerName || asset.company || 'there'}, the recorded workmanship warranty for ${asset.name || asset.assetTag || 'your device'} expired on ${asset.warrantyExpiry}. Please contact Cyber I.T Masters if you need assistance.`)}`} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>WhatsApp reminder</a> : asset.warrantyNotifiedAt ? 'Email sent' : '—'}</td></tr>;
    })}</tbody></table></div> : <Empty>No assets found. Register a device to start tracking its service and workmanship warranty.</Empty>}
  </Card>
  {editorOpen && <Modal title={selected ? `Asset ${selected.assetTag || selected.id}` : 'Register customer asset'} close={() => { setSelected(null); setEditorOpen(false); setForm(blankAsset); }}>
    <form onSubmit={save}><div className="management-form-grid">
      <Field label="Asset name"><input className="management-input" value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Asset tag"><input className="management-input" value={form.assetTag} onChange={(e) => set('assetTag', e.target.value)} /></Field>
      <Field label="Customer / company"><input className="management-input" required value={form.customerName} onChange={(e) => set('customerName', e.target.value)} /></Field>
      <Field label="Customer ID / UID"><input className="management-input" value={form.customerId} onChange={(e) => set('customerId', e.target.value)} /></Field>
      <Field label="Customer email (warranty notices)"><input className="management-input" type="email" value={form.customerEmail} onChange={(e) => set('customerEmail', e.target.value)} /></Field>
      <Field label="Customer mobile"><input className="management-input" value={form.customerPhone} onChange={(e) => set('customerPhone', e.target.value)} /></Field>
      <Field label="Device type"><select className="management-input" value={form.type} onChange={(e) => set('type', e.target.value)}>{['Laptop','Desktop','Server','Printer','Network device','Firewall','CCTV','Access control','UPS','Other'].map((v) => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Manufacturer"><input className="management-input" value={form.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} /></Field>
      <Field label="Model"><input className="management-input" value={form.modelNumber} onChange={(e) => set('modelNumber', e.target.value)} /></Field>
      <Field label="Serial number"><input className="management-input" value={form.serialNumber} onChange={(e) => set('serialNumber', e.target.value)} /></Field>
      <Field label="Related ticket / job"><input className="management-input" value={form.ticketRef} onChange={(e) => set('ticketRef', e.target.value)} /></Field>
      <Field label="Site / location"><input className="management-input" value={form.location} onChange={(e) => set('location', e.target.value)} /></Field>
      <Field label="Service / installation date"><input className="management-input" type="date" value={form.installationDate} onChange={(e) => set('installationDate', e.target.value)} /></Field>
      <Field label="Warranty duration (months)"><input className="management-input" type="number" min="0" value={form.warrantyMonths} onChange={(e) => set('warrantyMonths', e.target.value)} /></Field>
      <Field label="Warranty expiry"><input className="management-input" type="date" value={form.warrantyExpiry} onChange={(e) => set('warrantyExpiry', e.target.value)} /></Field>
      <Field label="Warranty provider"><input className="management-input" value={form.warrantyProvider} onChange={(e) => set('warrantyProvider', e.target.value)} /></Field>
      <Field label="Workmanship warranty"><select className="management-input" value={form.workmanshipWarranty ? 'yes' : 'no'} onChange={(e) => set('workmanshipWarranty', e.target.value === 'yes')}><option value="yes">Yes</option><option value="no">No</option></select></Field>
      <Field label="Status"><select className="management-input" value={form.status} onChange={(e) => set('status', e.target.value)}>{['active','under-repair','retired','disposed'].map((v) => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Notes" full><textarea className="management-input" rows="3" value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
    </div><div className="management-button-row"><button className="management-btn management-btn-primary" disabled={!canWrite || busy}>{busy ? 'Saving…' : 'Save asset'}</button>{selected && isSuperAdmin && <button className="management-btn management-btn-danger" type="button" onClick={() => remove(selected)}>Delete asset</button>}<button className="management-btn management-btn-ghost" type="button" onClick={() => { setSelected(null); setForm(blankAsset); setEditorOpen(false); }}>Close</button></div></form>
  </Modal>}
  </div>;
}
