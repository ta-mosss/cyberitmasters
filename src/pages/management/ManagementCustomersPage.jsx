import { useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Card, Empty, Badge, Toolbar, Modal, Field } from './ManagementShared';
import { customerAdminRequest } from '../../services/management/operations';

const EMPTY_CUSTOMER = { name: '', company: '', email: '', phone: '', address: '' };

export default function ManagementCustomersPage() {
  const { data, auth } = useOutletContext();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const isSuperAdmin = auth?.role === 'super_admin';
  const rows = useMemo(() => data.customers.filter((customer) => JSON.stringify(customer).toLowerCase().includes(search.toLowerCase())), [data.customers, search]);
  const relatedTickets = (customer) => data.tickets.filter((ticket) => ticket.customerId === customer.uid || ticket.requesterUid === customer.uid || ticket.customerId === customer.id || ticket.email === customer.email || (customer.company && ticket.company === customer.company));
  const relatedAssets = (customer) => data.assets.filter((asset) => asset.customerId === customer.uid || asset.customerId === customer.id || (customer.company && asset.company === customer.company));
  const relatedJobs = (customer) => data.jobs.filter((job) => job.customerId === customer.uid || job.customerId === customer.id || relatedTickets(customer).some((ticket) => ticket.id === job.ticketId || (ticket.ref || ticket.ticketNumber) === job.ticketRef));

  async function deleteCustomer(customer) {
    const uid = customer.uid || customer.customerId || customer.id;
    if (!window.confirm(`Permanently delete ${customer.company || customer.name || customer.email}? This removes the customer's login and profile. Historical tickets and job cards are retained.`)) return;
    try { await customerAdminRequest('delete', { uid }); setSelected(null); setMessage('Customer account deleted. Historical service records retained.'); }
    catch (error) { setMessage(error.message || 'Could not delete customer.'); }
  }

  return <div className="management-page"><Card title="Customer 360 Directory" eyebrow="CUSTOMER BASE" actions={isSuperAdmin ? <button className="management-btn management-btn-primary" onClick={() => setEditing({ ...EMPTY_CUSTOMER, isNew: true })}>+ Onboard customer</button> : null}>
    <Toolbar><input className="management-input" placeholder="Search customer, company, email…" value={search} onChange={(event) => setSearch(event.target.value)} /><span className="management-chip">{rows.length} customers</span></Toolbar>
    {message && <div className="management-inline-message">{message}</div>}
    {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Customer</th><th>Company</th><th>Email</th><th>Phone</th><th>Tickets</th><th>Assets</th><th>Job cards</th><th>Status</th></tr></thead><tbody>{rows.map((customer) => <tr key={customer.id} className="management-click-row" onClick={() => setSelected(customer)}><td><strong>{customer.name || customer.fullName || '—'}</strong><small>{customer.customerNumber || customer.id}</small></td><td>{customer.company || customer.businessName || '—'}</td><td>{customer.email || '—'}</td><td>{customer.phone || '—'}</td><td>{relatedTickets(customer).length}</td><td>{relatedAssets(customer).length}</td><td>{relatedJobs(customer).length}</td><td><Badge value={customer.active === false ? 'inactive' : customer.status || 'active'} /></td></tr>)}</tbody></table></div> : <Empty>No customers found.</Empty>}
  </Card>
  {selected && <Modal title={`${selected.company || selected.name || 'Customer'} · Customer 360`} close={() => setSelected(null)} wide>
    <div className="management-detail-facts"><p><b>Contact</b>{selected.email || '—'} · {selected.phone || '—'}</p><p><b>Address</b>{selected.address || '—'}</p></div>
    {isSuperAdmin && <div className="management-button-row"><button className="management-btn management-btn-primary" onClick={() => { setEditing({ ...selected, isNew: false }); setSelected(null); }}>Edit customer</button><button className="management-btn management-btn-ghost" onClick={() => deleteCustomer(selected)}>Delete customer</button></div>}
    <h3>Service tickets</h3>{relatedTickets(selected).length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Ticket</th><th>Issue</th><th>Status</th><th>Updated</th></tr></thead><tbody>{relatedTickets(selected).map((ticket) => <tr key={ticket.id}><td>{ticket.ref || ticket.ticketNumber || ticket.id}</td><td>{ticket.issueTitle || '—'}</td><td><Badge value={ticket.status || 'open'} /></td><td>{ticket.updatedAt?.seconds ? new Date(ticket.updatedAt.seconds * 1000).toLocaleDateString('en-ZA') : '—'}</td></tr>)}</tbody></table></div> : <Empty>No tickets linked.</Empty>}
    <h3>Registered assets / CMDB</h3>{relatedAssets(selected).length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Asset</th><th>Serial</th><th>Warranty expiry</th><th>Status</th></tr></thead><tbody>{relatedAssets(selected).map((asset) => <tr key={asset.id}><td>{asset.name || asset.assetTag || asset.id}</td><td>{asset.serialNumber || '—'}</td><td>{asset.warrantyExpiry || '—'}</td><td><Badge value={asset.status || 'active'} /></td></tr>)}</tbody></table></div> : <Empty>No registered assets linked.</Empty>}
    <h3>Historical job cards</h3>{relatedJobs(selected).length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Job card</th><th>Ticket</th><th>Engineer</th><th>Completed</th><th>Revision</th></tr></thead><tbody>{relatedJobs(selected).map((job) => <tr key={job.id}><td>{job.jobNumber || job.id}</td><td>{job.ticketRef || '—'}</td><td>{job.engineer?.name || job.assignedEngineer || '—'}</td><td>{job.completionDate ? new Date(job.completionDate).toLocaleDateString('en-ZA') : '—'}</td><td>{job.revision || 1}</td></tr>)}</tbody></table></div> : <Empty>No job cards linked.</Empty>}
  </Modal>}
  {editing && <CustomerModal customer={editing} close={() => setEditing(null)} onSaved={() => setEditing(null)} />}
  </div>;
}

function CustomerModal({ customer, close, onSaved }) {
  const [form, setForm] = useState({ name: customer.name || '', company: customer.company || '', email: customer.email || '', phone: customer.phone || '', address: customer.address || '' });
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState('');
  const set = (key, value) => setForm((old) => ({ ...old, [key]: value }));
  async function save() {
    setSaving(true); setResult('');
    try {
      if (customer.isNew) {
        const created = await customerAdminRequest('create', form);
        setResult(`Customer login created. Share this password-reset link securely: ${created.passwordResetLink}`);
      } else {
        await customerAdminRequest('update', { uid: customer.uid || customer.customerId || customer.id, changes: form });
        onSaved();
      }
    } catch (error) { setResult(error.message || 'Could not save customer.'); }
    finally { setSaving(false); }
  }
  return <Modal title={customer.isNew ? 'Onboard customer' : 'Edit customer'} close={close}>
    <div className="management-form-grid"><Field label="Customer name *"><input className="management-input" value={form.name} onChange={(e) => set('name', e.target.value)} /></Field><Field label="Company"><input className="management-input" value={form.company} onChange={(e) => set('company', e.target.value)} /></Field><Field label="Email *"><input type="email" className="management-input" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field><Field label="Phone"><input className="management-input" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field><Field label="Address" full><textarea className="management-input" rows="3" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field></div>
    {result && <div className="management-inline-message" style={{ overflowWrap: 'anywhere' }}>{result}</div>}
    <div className="management-button-row"><button className="management-btn management-btn-primary" disabled={saving || !form.name || !form.email} onClick={save}>{saving ? 'Saving…' : customer.isNew ? 'Create customer account' : 'Save changes'}</button><button className="management-btn management-btn-ghost" onClick={close}>Close</button></div>
  </Modal>;
}
