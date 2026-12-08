import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Card, Empty, Badge, Toolbar, Modal, Field, ConfirmButton } from './ManagementShared';
import { customerAdminRequest } from '../../services/management/operations';

const emptyForm = { name: '', company: '', email: '', phone: '', address: '', contactPerson: '', active: true };

export default function ManagementCustomersPage() {
  const { data, auth } = useOutletContext();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [setupLink, setSetupLink] = useState('');
  const isSuperAdmin = auth?.role === 'super_admin';
  const rows = useMemo(() => data.customers.filter((customer) => JSON.stringify(customer).toLowerCase().includes(search.toLowerCase())), [data.customers, search]);
  const ticketCount = (customer) => { const uid = customer.uid || customer.customerId || customer.id; return data.tickets.filter((ticket) => ticket.uid === uid || ticket.customerUid === uid || ticket.customerId === uid || ticket.email === customer.email || ticket.company === customer.company).length; };
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  async function onboard(event) {
    event.preventDefault(); setBusy(true); setMessage(''); setSetupLink('');
    try {
      const result = await customerAdminRequest('onboard', form);
      setMessage(`Customer account created for ${result.email}.`);
      setSetupLink(result.passwordSetupLink || '');
      setForm(emptyForm);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function saveCustomer(event) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setMessage('');
    try {
      await customerAdminRequest('update', { uid: selected.uid || selected.id, ...form });
      setMessage('Customer 360 profile updated.');
      setSelected(null);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function deleteCustomer(customer) {
    if (!window.confirm(`Delete the customer portal account for ${customer.name || customer.email}? Historical tickets will be retained.`)) return;
    try {
      await customerAdminRequest('delete', { uid: customer.uid || customer.id });
      setMessage('Customer portal account deleted. Historical ticket and job records were retained.');
      setSelected(null);
    } catch (error) { setMessage(error.message); }
  }

  function openEdit(customer) {
    setSelected(customer);
    setForm({ name: customer.name || customer.fullName || '', company: customer.company || customer.businessName || '', email: customer.email || '', phone: customer.phone || '', address: customer.address || '', contactPerson: customer.contactPerson || '', active: customer.active !== false });
    setMessage('');
  }

  return <div className="management-page">
    <Card title="Customer 360" eyebrow="CUSTOMER BASE" actions={isSuperAdmin && <button className="management-btn management-btn-primary" type="button" onClick={() => { setForm(emptyForm); setMessage(''); setSetupLink(''); setOnboardOpen(true); }}>+ Onboard customer</button>}>
      <Toolbar><input className="management-input" placeholder="Search customer, company, email…" value={search} onChange={(event) => setSearch(event.target.value)} /><span className="management-chip">{rows.length} customers</span></Toolbar>
      {message && !selected && !onboardOpen && <div className="management-inline-message">{message}</div>}
      {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Customer</th><th>Company</th><th>Email</th><th>Phone</th><th>Tickets</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map((customer) => <tr key={customer.id}><td><strong>{customer.name || customer.fullName || '—'}</strong><small>{customer.customerNumber || customer.uid || customer.id}</small></td><td>{customer.company || customer.businessName || '—'}</td><td>{customer.email || '—'}</td><td>{customer.phone || '—'}</td><td>{ticketCount(customer)}</td><td><Badge value={customer.active === false ? 'inactive' : customer.status || 'active'} /></td><td><button className="management-btn management-btn-ghost" type="button" disabled={!isSuperAdmin} onClick={() => openEdit(customer)}>Manage 360</button></td></tr>)}</tbody></table></div> : <Empty>No customers found.</Empty>}
    </Card>
    {onboardOpen && <Modal title="Customer onboarding" close={() => setOnboardOpen(false)}>
      <form onSubmit={onboard}><div className="management-form-grid">
        <Field label="Customer / contact name"><input className="management-input" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Company"><input className="management-input" value={form.company} onChange={(e) => set('company', e.target.value)} /></Field>
        <Field label="Email (portal login)"><input className="management-input" type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Mobile"><input className="management-input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Contact person"><input className="management-input" value={form.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></Field>
        <Field label="Address"><input className="management-input" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
      </div>{message && <div className="management-inline-message">{message}</div>}
      {setupLink && <div className="management-description"><strong>Customer password setup link</strong><p>Copy and send this secure Firebase password setup link to the customer.</p><input className="management-input" readOnly value={setupLink} onClick={(e) => e.target.select()} /><button type="button" className="management-btn management-btn-ghost" onClick={() => navigator.clipboard?.writeText(setupLink)}>Copy setup link</button></div>}
      <div className="management-button-row"><button className="management-btn management-btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create customer portal'}</button><button type="button" className="management-btn management-btn-ghost" onClick={() => setOnboardOpen(false)}>Close</button></div></form>
    </Modal>}
    {selected && <Modal title="Edit Customer 360" close={() => setSelected(null)}>
      <form onSubmit={saveCustomer}><div className="management-form-grid">
        <Field label="Customer name"><input className="management-input" required value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Company"><input className="management-input" value={form.company} onChange={(e) => set('company', e.target.value)} /></Field>
        <Field label="Email"><input className="management-input" type="email" required value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Mobile"><input className="management-input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Contact person"><input className="management-input" value={form.contactPerson} onChange={(e) => set('contactPerson', e.target.value)} /></Field>
        <Field label="Address"><input className="management-input" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Portal access"><select className="management-input" value={form.active ? 'active' : 'inactive'} onChange={(e) => set('active', e.target.value === 'active')}><option value="active">Active</option><option value="inactive">Disabled</option></select></Field>
      </div>{message && <div className="management-inline-message">{message}</div>}
      <div className="management-button-row"><button className="management-btn management-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><ConfirmButton onConfirm={() => deleteCustomer(selected)} disabled={!isSuperAdmin}>Delete portal account</ConfirmButton></div></form>
    </Modal>}
  </div>;
}
