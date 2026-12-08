import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Card, Empty, Badge, Toolbar, Modal, Field } from './ManagementShared';
import { saveManagementAsset, deleteManagementAsset } from '../../services/management/operations';

const EMPTY = { name: '', assetTag: '', customerId: '', customerName: '', company: '', deviceType: 'Laptop', manufacturer: '', model: '', serialNumber: '', location: '', status: 'active', warrantyProvider: '', warrantyStart: '', warrantyExpiry: '' };

export default function ManagementAssetsPage() {
  const { data, auth, canWrite } = useOutletContext();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const rows = useMemo(() => data.assets.filter((asset) => JSON.stringify(asset).toLowerCase().includes(search.toLowerCase())), [data.assets, search]);
  async function save(form) {
    setSaving(true); setMessage('');
    try { await saveManagementAsset(form, { uid: auth?.user?.uid, role: auth?.role }); setEditing(null); }
    catch (error) { setMessage(error.message || 'Could not save asset.'); }
    finally { setSaving(false); }
  }
  async function remove(asset) {
    if (!window.confirm(`Delete asset ${asset.name || asset.assetTag || asset.id}? This cannot be undone.`)) return;
    try { await deleteManagementAsset(asset.id, { uid: auth?.user?.uid, role: auth?.role }); } catch (error) { setMessage(error.message || 'Could not delete asset.'); }
  }
  return <div className="management-page"><Card title="Asset & CMDB Register" eyebrow="CONFIGURATION MANAGEMENT" actions={<button className="management-btn management-btn-primary" disabled={!canWrite} onClick={() => setEditing({ ...EMPTY })}>+ Add asset</button>}>
    <Toolbar><input className="management-input" placeholder="Search asset tag, serial, customer, device…" value={search} onChange={(event) => setSearch(event.target.value)} /><span className="management-chip">{rows.length} assets</span></Toolbar>
    {message && <div className="management-inline-message">{message}</div>}
    {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Asset</th><th>Customer</th><th>Type / Model</th><th>Serial</th><th>Warranty expiry</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map((asset) => <tr key={asset.id}><td><strong>{asset.name || asset.assetTag || asset.id}</strong><small>{asset.assetTag || 'No tag'}</small></td><td>{asset.company || asset.customerName || '—'}</td><td>{asset.deviceType || asset.type || '—'} {asset.manufacturer} {asset.model}</td><td>{asset.serialNumber || '—'}</td><td>{asset.warrantyExpiry || '—'} {asset.warrantyExpiry && new Date(`${asset.warrantyExpiry}T23:59:59`) < new Date() ? <Badge value="expired" /> : null}</td><td><Badge value={asset.status || 'active'} /></td><td><button className="management-btn management-btn-ghost" onClick={() => setEditing({ ...asset })}>Edit</button> <button className="management-btn management-btn-ghost" disabled={!canWrite} onClick={() => remove(asset)}>Delete</button></td></tr>)}</tbody></table></div> : <Empty>No assets found.</Empty>}
  </Card>{editing && <AssetModal asset={editing} customers={data.customers} close={() => setEditing(null)} save={save} saving={saving} />}</div>;
}

function AssetModal({ asset, customers, close, save, saving }) {
  const [form, setForm] = useState(asset);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return <Modal title={asset.id ? 'Edit asset' : 'Create asset'} close={close} wide><div className="management-form-grid">
    <Field label="Asset name"><input className="management-input" value={form.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
    <Field label="Asset tag"><input className="management-input" value={form.assetTag || ''} onChange={(e) => set('assetTag', e.target.value)} /></Field>
    <Field label="Customer"><select className="management-input" value={form.customerId || ''} onChange={(e) => { const customer = customers.find((c) => c.id === e.target.value); setForm((old) => ({ ...old, customerId: e.target.value, customerName: customer?.name || customer?.company || '', company: customer?.company || '' })); }}><option value="">Select customer</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.company || c.name || c.email || c.id}</option>)}</select></Field>
    <Field label="Device type"><select className="management-input" value={form.deviceType || 'Laptop'} onChange={(e) => set('deviceType', e.target.value)}>{['Laptop','Desktop','Server','Printer','Firewall','Switch','Router','Mobile','Other'].map((v) => <option key={v}>{v}</option>)}</select></Field>
    <Field label="Manufacturer"><input className="management-input" value={form.manufacturer || ''} onChange={(e) => set('manufacturer', e.target.value)} /></Field>
    <Field label="Model"><input className="management-input" value={form.model || ''} onChange={(e) => set('model', e.target.value)} /></Field>
    <Field label="Serial number"><input className="management-input" value={form.serialNumber || ''} onChange={(e) => set('serialNumber', e.target.value)} /></Field>
    <Field label="Location"><input className="management-input" value={form.location || ''} onChange={(e) => set('location', e.target.value)} /></Field>
    <Field label="Warranty provider"><input className="management-input" value={form.warrantyProvider || ''} onChange={(e) => set('warrantyProvider', e.target.value)} /></Field>
    <Field label="Warranty start"><input className="management-input" type="date" value={form.warrantyStart || ''} onChange={(e) => set('warrantyStart', e.target.value)} /></Field>
    <Field label="Warranty expiry"><input className="management-input" type="date" value={form.warrantyExpiry || ''} onChange={(e) => set('warrantyExpiry', e.target.value)} /></Field>
    <Field label="Status"><select className="management-input" value={form.status || 'active'} onChange={(e) => set('status', e.target.value)}>{['active','in-repair','retired','disposed','lost'].map((v) => <option key={v}>{v}</option>)}</select></Field>
  </div><div className="management-button-row"><button className="management-btn management-btn-primary" disabled={saving} onClick={() => save(form)}>{saving ? 'Saving…' : 'Save asset'}</button><button className="management-btn management-btn-ghost" onClick={close}>Cancel</button></div></Modal>;
}
