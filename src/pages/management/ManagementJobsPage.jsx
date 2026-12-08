import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Card, Badge, Empty, Field, Modal, Toolbar } from './ManagementShared';
import { createJobCard, displayCustomer, displayEngineer, MANAGEMENT_JOB_STATUSES, updateManagementJob, sendTicketEmail, getManagementJobActions, getManagementJobRevisions } from '../../services/management/operations';

export default function ManagementJobsPage() {
  const { data, canWrite, auth } = useOutletContext();
  const [showCreate, setShowCreate] = useState(false);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const rows = useMemo(() => data.jobs.filter((job) => (!status || job.status === status) && (!search || JSON.stringify(job).toLowerCase().includes(search.toLowerCase()))), [data.jobs, status, search]);
  return <div className="management-page"><Card title="Job Cards" eyebrow="FIELD WORK ORDERS" actions={<button className="management-btn management-btn-primary" type="button" disabled={!canWrite} onClick={() => setShowCreate(true)}>+ Create Job Card</button>}>
    <Toolbar><input className="management-input" placeholder="Search job card, ticket, customer, engineer…" value={search} onChange={(event) => setSearch(event.target.value)} /><select className="management-input" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All job statuses</option>{MANAGEMENT_JOB_STATUSES.map((value) => <option key={value}>{value}</option>)}</select><span className="management-chip">{rows.length} job cards</span></Toolbar>
    {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Job</th><th>Ticket</th><th>Customer</th><th>Engineer</th><th>Type</th><th>Status</th><th>Schedule</th></tr></thead><tbody>{rows.map((job) => <tr key={job.id} className="management-click-row" onClick={() => setSelected(job)}><td><strong>{job.jobNumber || job.id}</strong><small>{job.scope?.slice(0, 70) || 'Work order'}</small></td><td>{job.ticketRef || '—'}</td><td>{displayCustomer(job)}</td><td>{job.assignedEngineer || 'Unassigned'}</td><td>{job.jobType || 'Service'}</td><td><Badge value={job.status || 'scheduled'} /></td><td>{job.scheduledDate || '—'} {job.scheduledTime || ''}</td></tr>)}</tbody></table></div> : <Empty>No jobs match this status.</Empty>}
  </Card>{showCreate && <CreateJobModal tickets={data.tickets} engineers={data.engineers} close={() => setShowCreate(false)} />}{selected && <JobDetailModal job={selected} engineers={data.engineers} canWrite={canWrite} auth={auth} close={() => setSelected(null)} />}</div>;
}

function CreateJobModal({ tickets, engineers, close }) {
  const [form, setForm] = useState({ ticketRef: '', customerName: '', jobType: 'Onsite', assignedEngineer: 'Unassigned', assignedEngineerId: '', scheduledDate: '', scheduledTime: '', priority: 'medium', scope: '', status: 'scheduled' });
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const choices = engineers.filter((person) => person.active !== false && person.role === 'engineer');
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  async function save() { setSaving(true); try { const result = await createJobCard(form); setMessage(`Created ${result.jobNumber}.`); setTimeout(close, 500); } catch (error) { setMessage(error.message); } finally { setSaving(false); } }
  return <Modal title="Create Job Card" close={close}><div className="management-form-grid">
    <Field label="Ticket reference"><select className="management-input" value={form.ticketRef} onChange={(event) => { const value = event.target.value; const ticket = tickets.find((item) => (item.ref || item.ticketNumber || item.id) === value); set('ticketRef', value); if (ticket) set('customerName', displayCustomer(ticket)); }}><option value="">Select ticket</option>{tickets.map((ticket) => <option key={ticket.id}>{ticket.ref || ticket.ticketNumber || ticket.id}</option>)}</select></Field>
    <Field label="Customer"><input className="management-input" value={form.customerName} onChange={(event) => set('customerName', event.target.value)} /></Field>
    <Field label="Job type"><select className="management-input" value={form.jobType} onChange={(event) => set('jobType', event.target.value)}>{['Remote','Onsite','Installation','Survey','Repair','Maintenance','Project'].map((value) => <option key={value}>{value}</option>)}</select></Field>
    <Field label="Engineer"><select className="management-input" value={form.assignedEngineer} onChange={(event) => { const person = choices.find((item) => displayEngineer(item) === event.target.value); setForm((old) => ({ ...old, assignedEngineer: event.target.value, assignedEngineerId: person?.id || '' })); }}><option>Unassigned</option>{choices.map((person) => <option key={person.id}>{displayEngineer(person)}</option>)}</select></Field>
    <Field label="Date"><input className="management-input" type="date" value={form.scheduledDate} onChange={(event) => set('scheduledDate', event.target.value)} /></Field>
    <Field label="Time"><input className="management-input" type="time" value={form.scheduledTime} onChange={(event) => set('scheduledTime', event.target.value)} /></Field>
    <Field label="Priority"><select className="management-input" value={form.priority} onChange={(event) => set('priority', event.target.value)}>{['urgent','high','medium','low'].map((value) => <option key={value}>{value}</option>)}</select></Field>
    <Field label="Scope / work order" full><textarea className="management-input" rows="6" value={form.scope} onChange={(event) => set('scope', event.target.value)} /></Field>
  </div>{message && <div className="management-inline-message">{message}</div>}<div className="management-button-row"><button className="management-btn management-btn-primary" type="button" disabled={saving} onClick={save}>{saving ? 'Creating…' : 'Create job'}</button><button className="management-btn management-btn-ghost" type="button" onClick={close}>Cancel</button></div></Modal>;
}

function JobDetailModal({ job, engineers, canWrite, auth, close }) {
  const [form, setForm] = useState({ status: job.status || 'scheduled', assignedEngineer: job.assignedEngineer || 'Unassigned', assignedEngineerId: job.assignedEngineerId || '', priority: job.priority || 'medium', scheduledDate: job.scheduledDate || '', scheduledTime: job.scheduledTime || '', lastNote: job.lastNote || '', diagnosis: job.diagnosis || '', workPerformed: job.workPerformed || '', recommendations: job.recommendations || '', outstandingIssues: job.outstandingIssues || '', partsUsed: (job.partsUsed || []).map((part) => typeof part === 'string' ? part : part.name || '').join('\n') });
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [actions, setActions] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [notifyCustomer, setNotifyCustomer] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(false);
  useEffect(() => { let active = true; getManagementJobActions(job.id).then((rows) => { if (active) setActions(rows); }).catch((error) => console.error('Unable to load job-card activity:', error)); getManagementJobRevisions(job.id).then((rows) => { if (active) setRevisions(rows); }).catch((error) => console.error('Unable to load job-card revisions:', error)); return () => { active = false; }; }, [job.id]);
  async function emailJobCard() {
    if (!job.ticketId || !job.customerEmail) { setMessage('Customer email or linked ticket is missing.'); return false; }
    try { await sendTicketEmail({ ticketId: job.ticketId, to: job.customerEmail, subject: `Job card ${job.jobNumber || job.id}`, body: `<p>Your service job card <strong>${job.jobNumber || job.id}</strong> for ticket ${job.ticketRef || ''} is available in your Customer 360 portal.</p><p>— Cyber I.T Masters</p>` }); setMessage('Job-card email sent.'); return true; } catch (error) { setMessage(error.message || 'Email could not be sent.'); return false; }
  }
  async function shareWhatsApp() {
    if (!job.customerPhone) { setMessage('Customer phone number is missing.'); return false; }
    const phone = String(job.customerPhone).replace(/\D/g, '');
    const messageText = `Your job card ${job.jobNumber || job.id} for ticket ${job.ticketRef || ''} is ready. Please view your service history in the Customer Portal.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(messageText)}`, '_blank', 'noopener,noreferrer');
    return true;
  }
  async function shareSelectedChannels() {
    if (!notifyCustomer) return;
    const outcomes = [];
    if (notifyEmail) { if (await emailJobCard()) outcomes.push('email'); }
    if (notifyWhatsApp) { if (await shareWhatsApp()) outcomes.push('WhatsApp'); }
    setMessage(outcomes.length ? `Job-card communication prepared via ${outcomes.join(' and ')}.` : 'No notification channel selected or customer contact details are missing.');
  }
  async function save() { if (!canWrite) return; setSaving(true); try { const changes = { ...form, partsUsed: form.partsUsed.split('\n').map((part) => part.trim()).filter(Boolean) }; await updateManagementJob(job, changes, { uid: auth?.user?.uid, email: auth?.user?.email, role: auth?.role }); setMessage('Job updated and audit logged.'); if (notifyCustomer) await shareSelectedChannels(); } catch (error) { setMessage(error.message); } finally { setSaving(false); } }
  return <Modal title={job.jobNumber || job.id} close={close} wide><div className="management-form-grid">
    <Field label="Ticket"><input className="management-input" readOnly value={job.ticketRef || '—'} /></Field><Field label="Customer"><input className="management-input" readOnly value={displayCustomer(job)} /></Field>
    {job.customerEmail && <Field label="Customer email"><input className="management-input" readOnly value={job.customerEmail} /></Field>}
    {job.customerPhone && <Field label="Customer phone"><input className="management-input" readOnly value={job.customerPhone} /></Field>}
    {job.ticketInformation?.issueTitle && <Field label="Ticket information" full><textarea className="management-input" rows="3" readOnly value={`${job.ticketInformation.issueTitle}\n${job.ticketInformation.issueDetail || ''}`} /></Field>}
    {job.workOrder && <Field label="Work order" full><textarea className="management-input" rows="2" readOnly value={typeof job.workOrder === 'string' ? job.workOrder : JSON.stringify(job.workOrder, null, 2)} /></Field>}
    <Field label="Engineer details"><input className="management-input" readOnly value={job.engineer?.name || job.assignedEngineer || '—'} /></Field>
    <Field label="Time spent"><input className="management-input" readOnly value={`${job.timeSpentMinutes || 0} minutes`} /></Field>
    <Field label="Customer sign-off"><input className="management-input" readOnly value={job.customerSignoff?.signed ? `Signed by ${job.customerSignoff.clientName || 'Customer'}` : 'Not signed'} /></Field>
    {job.diagnosis && <Field label="Diagnosis" full><textarea className="management-input" rows="3" readOnly value={job.diagnosis} /></Field>}
    {job.workPerformed && <Field label="Work performed" full><textarea className="management-input" rows="3" readOnly value={job.workPerformed} /></Field>}
    {job.partsUsed?.length > 0 && <Field label="Parts used" full><textarea className="management-input" rows="3" readOnly value={job.partsUsed.map((part) => typeof part === 'string' ? part : JSON.stringify(part)).join('\n')} /></Field>}
    {job.recommendations && <Field label="Recommendations" full><textarea className="management-input" rows="2" readOnly value={job.recommendations} /></Field>}
    {job.outstandingIssues && <Field label="Outstanding issues" full><textarea className="management-input" rows="2" readOnly value={job.outstandingIssues} /></Field>}
    <Field label="Job card revision"><input className="management-input" readOnly value={job.revision || 1} /></Field>
    <Field label="Completion date"><input className="management-input" readOnly value={job.completionDate ? new Date(job.completionDate).toLocaleString('en-ZA') : '—'} /></Field>
    <Field label="Engineer"><select className="management-input" disabled={!canWrite} value={form.assignedEngineer} onChange={(event) => { const person = engineers.find((item) => item.active !== false && item.role === 'engineer' && displayEngineer(item) === event.target.value); setForm({ ...form, assignedEngineer: event.target.value, assignedEngineerId: person?.id || '' }); }}><option>Unassigned</option>{engineers.filter((person) => person.active !== false && person.role === 'engineer').map((person) => <option key={person.id}>{displayEngineer(person)}</option>)}</select></Field>
    <Field label="Status"><select className="management-input" disabled={!canWrite} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{MANAGEMENT_JOB_STATUSES.map((value) => <option key={value}>{value}</option>)}</select></Field>
    <Field label="Date"><input className="management-input" disabled={!canWrite} type="date" value={form.scheduledDate} onChange={(event) => setForm({ ...form, scheduledDate: event.target.value })} /></Field><Field label="Time"><input className="management-input" disabled={!canWrite} type="time" value={form.scheduledTime} onChange={(event) => setForm({ ...form, scheduledTime: event.target.value })} /></Field>
    <Field label="Priority"><select className="management-input" disabled={!canWrite} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{['urgent','high','medium','low'].map((value) => <option key={value}>{value}</option>)}</select></Field>
    <Field label="Diagnosis" full><textarea className="management-input" disabled={!canWrite} rows="3" value={form.diagnosis} onChange={(event) => setForm({ ...form, diagnosis: event.target.value })} /></Field>
    <Field label="Work performed" full><textarea className="management-input" disabled={!canWrite} rows="4" value={form.workPerformed} onChange={(event) => setForm({ ...form, workPerformed: event.target.value })} /></Field>
    <Field label="Parts used (one per line)" full><textarea className="management-input" disabled={!canWrite} rows="3" value={form.partsUsed} onChange={(event) => setForm({ ...form, partsUsed: event.target.value })} /></Field>
    <Field label="Recommendations" full><textarea className="management-input" disabled={!canWrite} rows="3" value={form.recommendations} onChange={(event) => setForm({ ...form, recommendations: event.target.value })} /></Field>
    <Field label="Outstanding issues" full><textarea className="management-input" disabled={!canWrite} rows="3" value={form.outstandingIssues} onChange={(event) => setForm({ ...form, outstandingIssues: event.target.value })} /></Field>
    <Field label="Work notes" full><textarea className="management-input" disabled={!canWrite} rows="4" value={form.lastNote} onChange={(event) => setForm({ ...form, lastNote: event.target.value })} /></Field>
  </div><section className="management-notify-options"><label className="management-checkbox-row"><input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotifyCustomer(e.target.checked)} /> Notify customer about this job-card action</label>{notifyCustomer && <><label className="management-checkbox-row"><input type="checkbox" checked={notifyEmail} onChange={(e) => setNotifyEmail(e.target.checked)} /> Email notification</label><label className="management-checkbox-row"><input type="checkbox" checked={notifyWhatsApp} onChange={(e) => setNotifyWhatsApp(e.target.checked)} /> WhatsApp notification</label><button type="button" className="management-btn management-btn-secondary" onClick={shareSelectedChannels}>Share job card</button></>}</section>{actions.length > 0 && <section className="management-description"><strong>Engineer, sales & management activity history</strong><div className="management-notes">{actions.map((entry) => <div key={entry.id}><strong>{entry.author || entry.actor || entry.source || 'Activity'} · {entry.visibility || 'internal'}</strong><span>{entry.txt || entry.text || entry.action || entry.description || 'Recorded activity'}</span><small>{entry.recordedAt ? String(entry.recordedAt) : ''}</small></div>)}</div></section>}{job.attachments?.length > 0 && <div className="management-file-list">{job.attachments.map((file, index) => <a key={file.path || index} href={file.url} target="_blank" rel="noreferrer">{file.name || 'Attachment'} ↗</a>)}</div>}{message && <div className="management-inline-message">{message}</div>}<div className="management-button-row"><button className="management-btn management-btn-secondary" type="button" onClick={() => window.print()}>Download / Print PDF</button><button className="management-btn management-btn-primary" type="button" disabled={!canWrite || saving} onClick={save}>{saving ? 'Saving…' : 'Save job'}</button></div></Modal>;
}
