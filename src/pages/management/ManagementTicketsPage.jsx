import { useMemo, useState } from 'react';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { storage } from '../../services/firebase/app';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Card, Badge, Field, Modal, Toolbar, Empty } from './ManagementShared';
import { appendSalesNote, displayCustomer, displayEngineer, formatDate, MANAGEMENT_TICKET_STATUSES, createJobCard, sendTicketEmail, STATUS_EMAIL_TEMPLATES, updateManagementTicket } from '../../services/management/operations';

export default function ManagementTicketsPage() {
  const { data, canWrite, auth } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(() => params.get('search') || '');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [selected, setSelected] = useState(null);
  const rows = useMemo(() => data.tickets.filter((ticket) => {
    const haystack = JSON.stringify(ticket).toLowerCase();
    return (!search || haystack.includes(search.toLowerCase())) && (!status || String(ticket.status || '') === status) && (!priority || String(ticket.priority || '') === priority);
  }).sort((a, b) => String(b.updatedAt?.seconds || b.updatedAt || '').localeCompare(String(a.updatedAt?.seconds || a.updatedAt || ''))), [data.tickets, search, status, priority]);
  const selectedFromUrl = params.get('ticket');
  const active = selected || (selectedFromUrl ? data.tickets.find((ticket) => ticket.id === selectedFromUrl) : null);

  return <div className="management-page">
    <Card title="Service Desk" eyebrow="TICKETS" actions={<span className="management-chip">{rows.length} results</span>}>
      <Toolbar><input className="management-input" placeholder="Search ticket, customer, service, engineer…" value={search} onChange={(event) => setSearch(event.target.value)} /><select className="management-input" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{[...new Set(MANAGEMENT_TICKET_STATUSES)].map((value) => <option key={value} value={value}>{value}</option>)}</select><select className="management-input" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">All priorities</option>{['urgent','high','medium','low'].map((value) => <option key={value}>{value}</option>)}</select></Toolbar>
      {rows.length ? <div className="management-table-wrap"><table className="management-table"><thead><tr><th>Reference</th><th>Customer</th><th>Service</th><th>Engineer</th><th>Priority</th><th>Status</th><th>SLA</th><th>Updated</th></tr></thead><tbody>{rows.map((ticket) => <tr key={ticket.id} className="management-click-row" onClick={() => { setSelected(ticket); setParams({ ticket: ticket.id }); }}><td><strong>{ticket.ref || ticket.ticketNumber || ticket.id}</strong><small>{ticket.issueTitle || '—'}</small></td><td>{displayCustomer(ticket)}</td><td>{ticket.serviceSubCategoryLabel || ticket.serviceCategoryLabel || ticket.serviceType || '—'}</td><td>{ticket.assignedEngineer || 'Unassigned'}</td><td><Badge value={ticket.priority || 'medium'} /></td><td><Badge value={ticket.status || 'open'} /></td><td><Badge value={ticket.slaStatus || 'tracking'} /></td><td>{formatDate(ticket.updatedAt || ticket.createdAt)}</td></tr>)}</tbody></table></div> : <Empty>No tickets match the current filters.</Empty>}
    </Card>
    {active && <TicketModal ticket={active} engineers={data.engineers} jobs={data.jobs} canWrite={canWrite} auth={auth} close={() => { setSelected(null); setParams({}); }} />}
  </div>;
}

function TicketModal({ ticket, engineers, jobs = [], canWrite, auth, close }) {
  const [form, setForm] = useState({ status: ticket.status || 'open', assignedEngineer: ticket.assignedEngineer || 'Unassigned', assignedEngineerId: ticket.assignedEngineerId || '', priority: ticket.priority || 'medium' });
  const [note, setNote] = useState('');
  const [noteClientVisible, setNoteClientVisible] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(false);
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [emailOpen, setEmailOpen] = useState(false);
  const [jobCardOpen, setJobCardOpen] = useState(false);
  const [jobCardBusy, setJobCardBusy] = useState(false);
  const [jobCardNumber, setJobCardNumber] = useState('');
  const linkedJob = jobs.find((job) => job.ticketId === ticket.id || job.ticketRef === ticket.id || job.ticketRef === (ticket.ref || ticket.ticketNumber));
  const [whatsAppUrl, setWhatsAppUrl] = useState('');
  const actor = { uid: auth?.user?.uid, email: auth?.user?.email, role: auth?.role };
  const engineerChoices = engineers.filter((person) => person.active !== false && ['engineer', 'operations_manager', 'service_manager', 'support_agent'].includes(person.role));
  const statusChanged = form.status !== (ticket.status || 'open');
  const isSales = auth?.role === 'sales';

  async function save() {
    if (!canWrite && !isSales) return;
    setSaving(true); setMessage(''); setWhatsAppUrl('');
    try {
      const cleanNote = note.trim();
      if (isSales) {
        if (!cleanNote) throw new Error('Add a sales activity note before saving.');
        await appendSalesNote(ticket, cleanNote, actor, { clientVisible: noteClientVisible });
        setMessage(`Sales activity recorded in the ${noteClientVisible ? 'customer-facing' : 'internal'} ticket history.`);
        setNote(''); setNoteClientVisible(false);
        return;
      }
      const nextNotes = cleanNote ? [...(Array.isArray(ticket.notes) ? ticket.notes : []), {
        id: crypto.randomUUID(), txt: cleanNote.slice(0, 6000),
        author: auth?.profile?.name || auth?.user?.displayName || auth?.user?.email || 'Staff',
        authorId: actor.uid || null, authorRole: actor.role || 'staff',
        source: actor.role === 'engineer' ? 'engineer' : actor.role === 'sales' ? 'sales' : actor.role === 'support_agent' ? 'support' : 'management',
        type: noteClientVisible ? 'client-visible' : 'internal-only',
        at: new Date().toISOString(),
      }] : (ticket.notes || []);
      const changes = { ...form, notes: nextNotes };
      await updateManagementTicket(ticket, changes, actor);

      let notifyResult = '';
      const clientName = ticket.clientName || ticket.name || 'there';
      const ref = ticket.ref || ticket.ticketNumber || ticket.id;
      const actionText = cleanNote || `Ticket status updated to ${form.status}.`;
      const emailTemplate = statusChanged ? STATUS_EMAIL_TEMPLATES[form.status] : null;
      if (notifyEmail && ticket.email) {
        try {
          await sendTicketEmail({
            ticketId: ticket.id, to: ticket.email,
            subject: emailTemplate?.subject(ticket) || `Service update for ticket ${ref}`,
            body: emailTemplate?.body(ticket) || `Hi ${clientName},\n\nThere is an update to your service ticket ${ref} (${ticket.issueTitle || 'Service request'}):\n\n${actionText}\n\n— Cyber I.T Masters`,
          });
          notifyResult += ' Email sent.';
        } catch (error) { notifyResult += ` Email failed: ${error.message}`; }
      }
      if (notifyWhatsApp && ticket.phone) {
        const text = `Hi ${clientName}, an update on your Cyber I.T Masters ticket ${ref} (${ticket.issueTitle || 'Service request'}): ${actionText}. Current status: ${form.status}.`;
        setWhatsAppUrl(`https://wa.me/${String(ticket.phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`);
        notifyResult += ' WhatsApp message prepared; click the WhatsApp link to send it.';
      }
      setMessage(`Ticket updated and audit logged.${notifyResult}`);
      setNote('');
      setNoteClientVisible(false);
    } catch (error) { setMessage(error.message || 'Could not save ticket.'); }
    finally { setSaving(false); }
  }

  async function openJobCard() {
    setJobCardBusy(true); setMessage('');
    try {
      if (linkedJob) setJobCardNumber(linkedJob.jobNumber || linkedJob.id);
      else if (canWrite) {
        const result = await createJobCard({
          ticketRef: ticket.id,
          customerName: displayCustomer(ticket),
          jobType: ticket.address ? 'Onsite' : 'Remote',
          assignedEngineer: ticket.assignedEngineer || 'Unassigned',
          priority: ticket.priority || 'medium',
          scope: ticket.problemDescription || ticket.issueDetail || ticket.issueTitle || '',
        });
        setJobCardNumber(result.jobNumber || result.jobId || ticket.ref || ticket.id);
      } else {
        setJobCardNumber(ticket.ref || ticket.ticketNumber || ticket.id);
      }
      setJobCardOpen(true);
    } catch (error) { setMessage(error.message || 'Could not create the job card.'); }
    finally { setJobCardBusy(false); }
  }

  function selectEngineer(value) {
    const person = engineerChoices.find((item) => displayEngineer(item) === value);
    setForm((current) => ({ ...current, assignedEngineer: value, assignedEngineerId: person?.id || '' }));
  }

  return <Modal title={ticket.ref || ticket.ticketNumber || ticket.id} close={close} wide>
    <div className="management-detail-grid">
      <div>
        <div className="management-detail-header"><div><span>{displayCustomer(ticket)}</span><h3>{ticket.issueTitle || ticket.serviceType || 'Service request'}</h3></div><Badge value={ticket.status || 'open'} /></div>
        <div className="management-detail-facts"><p><b>Contact</b>{ticket.phone || '—'} · {ticket.email || '—'}</p><p><b>Service</b>{ticket.serviceCategoryLabel || ticket.serviceType || '—'} / {ticket.serviceSubCategoryLabel || ticket.serviceSubCategory || '—'}</p><p><b>Site</b>{ticket.address || '—'}</p><p><b>Created</b>{formatDate(ticket.createdAt)}</p><p><b>SLA</b>{ticket.slaStatus || 'tracking'} · due {formatDate(ticket.slaDueAt)}</p></div>
        <div className="management-description"><strong>Customer request</strong><p>{ticket.problemDescription || ticket.issueDetail || ticket.description || 'No description supplied.'}</p></div>
        <div className="management-notes">{(ticket.notes || []).map((item, index) => <div key={item.id || index}><strong>{item.author || 'Note'} · {item.authorRole || item.source || 'Staff'}</strong><span>{item.txt || item.text || ''}</span><small>{item.at ? formatDate(item.at) : ''}</small></div>)}</div>
        <div className="management-button-row"><button className="management-btn management-btn-ghost" type="button" onClick={openJobCard} disabled={jobCardBusy}>{jobCardBusy ? 'Preparing job card…' : linkedJob ? 'View job card' : canWrite ? 'Create / view job card' : 'View job card'}</button></div>
        {emailOpen && <EmailPanel ticket={ticket} onClose={() => setEmailOpen(false)} />}
      </div>
      <div className="management-form-column">
        <Field label="Status"><select className="management-input" disabled={!canWrite} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{[...new Set(MANAGEMENT_TICKET_STATUSES)].map((value) => <option key={value}>{value}</option>)}</select></Field>
        <Field label="Priority"><select className="management-input" disabled={!canWrite} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{['urgent','high','medium','low'].map((value) => <option key={value}>{value}</option>)}</select></Field>
        <Field label="Assigned engineer"><select className="management-input" disabled={!canWrite} value={form.assignedEngineer} onChange={(event) => selectEngineer(event.target.value)}><option>Unassigned</option>{engineerChoices.map((person) => <option key={person.id}>{displayEngineer(person)}</option>)}</select></Field>
        <Field label={isSales ? 'Sales activity note' : 'Work / action note'}><textarea className="management-input" rows="7" disabled={!canWrite && !isSales} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Record diagnosis, action taken, recommendation or internal handover…" /></Field>
        <label className="management-checkbox-row"><input type="checkbox" checked={noteClientVisible} onChange={(event) => setNoteClientVisible(event.target.checked)} /> Include this action in the customer-facing job card and portal timeline</label>
        {!isSales && <div className="management-description"><strong>Customer notifications</strong><p>Optional. Both are off by default. Internal updates are saved without contacting the customer.</p>
          <label className="management-checkbox-row"><input type="checkbox" checked={notifyEmail} disabled={!ticket.email} onChange={(event) => setNotifyEmail(event.target.checked)} /> Send customer an email {ticket.email ? `(${ticket.email})` : '(no email recorded)'}</label>
          <label className="management-checkbox-row"><input type="checkbox" checked={notifyWhatsApp} disabled={!ticket.phone} onChange={(event) => setNotifyWhatsApp(event.target.checked)} /> Prepare WhatsApp message {ticket.phone ? `(${ticket.phone})` : '(no phone recorded)'}</label>
        </div>}
        {message && <div className="management-inline-message">{message}</div>}
        {whatsAppUrl && <a className="management-btn management-btn-ghost" href={whatsAppUrl} target="_blank" rel="noreferrer">Open prepared WhatsApp message</a>}
        <div className="management-button-row"><button className="management-btn management-btn-primary" type="button" disabled={(!canWrite && !isSales) || saving} onClick={save}>{saving ? 'Saving…' : isSales ? 'Record sales activity' : 'Save & audit'}</button>{ticket.phone && <a className="management-btn management-btn-ghost" href={`https://wa.me/${String(ticket.phone).replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a>}{ticket.email && <button type="button" className="management-btn management-btn-ghost" onClick={() => setEmailOpen((v) => !v)}>{emailOpen ? 'Close email' : 'Email client'}</button>}</div>
      </div>
    </div>
    {jobCardOpen && <JobCardModal ticket={ticket} jobNumber={jobCardNumber || linkedJob?.jobNumber || ''} close={() => setJobCardOpen(false)} />}
  </Modal>;
}

function JobCardModal({ ticket, jobNumber, close }) {
  const ref = ticket.ref || ticket.ticketNumber || ticket.id;
  const notes = Array.isArray(ticket.notes) ? ticket.notes.filter((note) => note.type === 'client-visible' || (note.type !== 'internal-only' && !['management','sales','support'].includes(note.source))) : [];
  const date = (value) => value ? formatDate(value) : '—';
  function printPdf() { window.print(); }
  const [pdfBusy, setPdfBusy] = useState(false);
  const [shareMessage, setShareMessage] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const pdfPath = `tickets/${ticket.id}/emailAttachments/job-card-${String(ref).replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
  const pdfBlob = () => buildJobCardPdf(ticket, jobNumber);
  async function uploadPdf() {
    if (pdfUrl) return pdfUrl;
    if (!storage) throw new Error('Firebase file storage is unavailable.');
    const blob = pdfBlob();
    if (blob.size > 5 * 1024 * 1024) throw new Error('The generated job card exceeds the 5 MB attachment limit.');
    await uploadBytes(storageRef(storage, pdfPath), blob, { contentType: 'application/pdf' });
    const url = await getDownloadURL(storageRef(storage, pdfPath));
    setPdfUrl(url);
    return url;
  }
  async function downloadPdf() {
    setPdfBusy(true); setShareMessage('');
    try {
      const blob = pdfBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `Cyber-IT-Masters-Job-Card-${jobNumber || ref}.pdf`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      setShareMessage('PDF generated and downloaded.');
    } catch (error) { setShareMessage(error.message); }
    finally { setPdfBusy(false); }
  }
  async function emailPdf() {
    setPdfBusy(true); setShareMessage('');
    try {
      if (!ticket.email) throw new Error('No customer email address is recorded on this ticket.');
      const path = pdfPath;
      await uploadPdf();
      await sendTicketEmail({ ticketId: ticket.id, to: ticket.email, subject: `Service Job Card ${jobNumber || ref}`, body: `Dear ${String(ticket.clientName || ticket.name || 'Customer').replace(/[&<>\"]/g, '')},<br/><br/>Please find attached the service job card for ticket ${String(ref).replace(/[&<>\"]/g, '')}.<br/><br/>Regards,<br/>Cyber I.T Masters`, attachments: [{ path, name: `Job-Card-${jobNumber || ref}.pdf` }] });
      setShareMessage(`Job card PDF emailed to ${ticket.email}.`);
    } catch (error) { setShareMessage(error.message); }
    finally { setPdfBusy(false); }
  }
  async function whatsappPdf() {
    const popup = window.open('about:blank', '_blank');
    setPdfBusy(true); setShareMessage('');
    try {
      if (!ticket.phone) throw new Error('No customer phone number is recorded on this ticket.');
      const url = await uploadPdf();
      const text = `Hi ${ticket.clientName || ticket.name || 'there'}, please find your Cyber I.T Masters service job card ${jobNumber || ref} for ticket ${ref}: ${url}`;
      const waUrl = `https://wa.me/${String(ticket.phone).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
      if (popup) popup.location.href = waUrl;
      else setShareMessage(`PDF uploaded. Copy this link into WhatsApp: ${url}`);
      setShareMessage('Job card uploaded. WhatsApp opened with a secure PDF download link ready to send.');
    } catch (error) { if (popup) popup.close(); setShareMessage(error.message); }
    finally { setPdfBusy(false); }
  }

  return <Modal title={`Service Job Card · ${jobNumber || ref}`} close={close} wide>
    <div className="jobcard-print">
      <div className="jobcard-brand"><div><h1>CYBER I.T MASTERS</h1><p>IT SUPPORT · MANAGED SERVICES · CYBERSECURITY</p></div><div className="jobcard-number"><strong>SERVICE JOB CARD</strong><span>{ref}</span></div></div>
      <div className="jobcard-section"><h3>1. Customer information</h3><div className="jobcard-grid">
        <p><b>Customer / company</b>{displayCustomer(ticket)}</p><p><b>Contact person</b>{ticket.clientName || ticket.name || '—'}</p><p><b>Email</b>{ticket.email || '—'}</p><p><b>Telephone</b>{ticket.phone || '—'}</p><p className="full"><b>Service address</b>{ticket.address || '—'}</p>
      </div></div>
      <div className="jobcard-section"><h3>2. Ticket information</h3><div className="jobcard-grid">
        <p><b>Ticket reference</b>{ref}</p><p><b>Date logged</b>{date(ticket.createdAt)}</p><p><b>Service category</b>{ticket.serviceCategoryLabel || ticket.serviceType || '—'}</p><p><b>Sub-category</b>{ticket.serviceSubCategoryLabel || ticket.serviceSubCategory || '—'}</p><p><b>Priority / status</b>{ticket.priority || 'medium'} / {ticket.status || 'open'}</p><p><b>Assigned engineer</b>{ticket.assignedEngineer || 'Unassigned'}</p><p className="full"><b>Issue / request</b>{ticket.issueTitle || '—'}</p><p className="full"><b>Customer description</b>{ticket.problemDescription || ticket.issueDetail || ticket.description || '—'}</p>
      </div></div>
      <div className="jobcard-section"><h3>3. Device / asset details</h3><div className="jobcard-grid">
        <p><b>Device type</b>{ticket.deviceType || '—'}</p><p><b>Manufacturer</b>{ticket.manufacturer || '—'}</p><p><b>Model</b>{ticket.modelNumber || '—'}</p><p><b>Serial number</b>{ticket.serialNumber || '—'}</p>
      </div></div>
      <div className="jobcard-section"><h3>4. Work performed and action history</h3>
        {notes.length ? <div className="jobcard-actions">{notes.map((item, index) => <div className="jobcard-action" key={item.id || index}><div><strong>{item.author || 'Staff member'} · {item.authorRole || item.source || 'Staff'}</strong><small>{date(item.at)}</small></div><p>{item.txt || item.text || ''}</p></div>)}</div> : <p className="jobcard-empty">No work actions have been recorded on this ticket yet.</p>}
      </div>
      <div className="jobcard-section"><h3>5. Service completion</h3><div className="jobcard-grid">
        <p><b>Time spent</b>{ticket.timeSpentMinutes ? `${ticket.timeSpentMinutes} minutes` : 'Not recorded'}</p><p><b>Parts / materials</b>{Array.isArray(ticket.parts) && ticket.parts.length ? ticket.parts.map((part) => part.name || part.description || JSON.stringify(part)).join(', ') : 'Not recorded'}</p><p><b>Resolution / recommendation</b>{ticket.resolution || ticket.resolutionNotes || 'Refer to action history above'}</p><p><b>Completed / updated</b>{date(ticket.resolvedAt || ticket.updatedAt)}</p>
      </div><div className="jobcard-signatures"><div>Engineer name & signature</div><div>Customer name & signature</div><div>Date</div></div></div>
      <div className="jobcard-footer">Cyber I.T Masters · Service record generated {new Date().toLocaleString('en-ZA')} · Keep this document for your records.</div>
    </div>
    <div className="management-button-row jobcard-controls"><button className="management-btn management-btn-primary" type="button" disabled={pdfBusy} onClick={downloadPdf}>{pdfBusy ? 'Preparing…' : 'Download PDF'}</button><button className="management-btn management-btn-ghost" type="button" disabled={pdfBusy || !ticket.email} onClick={emailPdf}>Email PDF attachment</button><button className="management-btn management-btn-ghost" type="button" disabled={pdfBusy || !ticket.phone} onClick={whatsappPdf}>WhatsApp PDF link</button><button className="management-btn management-btn-ghost" type="button" onClick={printPdf}>Print</button><button className="management-btn management-btn-ghost" type="button" onClick={close}>Close</button></div>
    {shareMessage && <div className="management-inline-message">{shareMessage}</div>}
  </Modal>;
}

function buildJobCardPdf(ticket, jobNumber = '') {
  const ref = ticket.ref || ticket.ticketNumber || ticket.id;
  const safe = (value) => String(value ?? '—').replace(/\s+/g, ' ').normalize('NFKD').replace(/[^\x20-\x7E]/g, '');
  const wrap = (value, width = 88) => {
    const words = safe(value).split(' '); const lines = []; let line = '';
    for (const word of words) { if ((line + ' ' + word).trim().length > width) { if (line) lines.push(line); line = word; } else line = (line + ' ' + word).trim(); }
    if (line) lines.push(line); return lines;
  };
  const lines = [
    'CYBER I.T MASTERS - SERVICE JOB CARD',
    `JOB CARD NUMBER: ${jobNumber || 'Pending'} | TICKET REFERENCE: ${ref}`,
    `Generated: ${new Date().toLocaleString('en-ZA')}`,
    '',
    '1. CUSTOMER INFORMATION',
    `Customer / Company: ${displayCustomer(ticket)}`,
    `Contact: ${ticket.clientName || ticket.name || '—'} | Email: ${ticket.email || '—'} | Phone: ${ticket.phone || '—'}`,
    `Service address: ${ticket.address || '—'}`,
    '',
    '2. TICKET INFORMATION',
    `Date logged: ${formatDate(ticket.createdAt)} | Priority: ${ticket.priority || 'medium'} | Status: ${ticket.status || 'open'}`,
    `Service: ${ticket.serviceCategoryLabel || ticket.serviceType || '—'} / ${ticket.serviceSubCategoryLabel || ticket.serviceSubCategory || '—'}`,
    `Assigned engineer: ${ticket.assignedEngineer || 'Unassigned'}`,
    `Issue: ${ticket.issueTitle || '—'}`,
    ...wrap(`Customer description: ${ticket.problemDescription || ticket.issueDetail || ticket.description || '—'}`),
    '',
    '3. DEVICE / ASSET INFORMATION',
    `Type: ${ticket.deviceType || '—'} | Manufacturer: ${ticket.manufacturer || '—'} | Model: ${ticket.modelNumber || '—'}`,
    `Serial number: ${ticket.serialNumber || '—'}`,
    '',
    '4. WORK PERFORMED / ACTION HISTORY',
  ];
  const notes = Array.isArray(ticket.notes) ? ticket.notes.filter((note) => note.type === 'client-visible' || (note.type !== 'internal-only' && !['management','sales','support'].includes(note.source))) : [];
  if (!notes.length) lines.push('No work actions have been recorded.');
  notes.forEach((note, index) => {
    lines.push(`${index + 1}. ${safe(note.author || 'Staff')} - ${safe(note.authorRole || note.source || 'Staff')} - ${formatDate(note.at)}`);
    lines.push(...wrap(note.txt || note.text || ''));
  });
  lines.push('', '5. SERVICE COMPLETION', `Time spent: ${ticket.timeSpentMinutes ? `${ticket.timeSpentMinutes} minutes` : 'Not recorded'}`);
  lines.push(`Parts / materials: ${Array.isArray(ticket.parts) && ticket.parts.length ? ticket.parts.map((part) => part.name || part.description || 'Item').join(', ') : 'Not recorded'}`);
  lines.push(`Resolution: ${ticket.resolution || ticket.resolutionNotes || 'Refer to action history above'}`);
  lines.push(`Completed / updated: ${formatDate(ticket.resolvedAt || ticket.updatedAt)}`);
  lines.push('', 'Engineer name & signature: ______________________________________');
  lines.push('Customer name & signature: _____________________________________');
  lines.push('Date: __________________');
  lines.push('', 'Cyber I.T Masters | IT Support | Managed Services | Cybersecurity');

  const pages = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  const objects = [];
  const add = (value) => { objects.push(value); return objects.length; };
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  pages.forEach((pageLines) => {
    const content = ['BT', '/F1 9 Tf', '48 790 Td', '13 TL'];
    pageLines.forEach((line) => content.push(`(${safe(line).replace(/([\\()])/g, '\\$1')}) Tj`, 'T*'));
    content.push('ET');
    const stream = content.join('\n');
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  });
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset) => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}

function EmailPanel({ ticket, onClose }) {
  const [to, setTo] = useState(ticket.email || '');
  const [subject, setSubject] = useState(`Re: ${ticket.ref || ''} - ${ticket.issueTitle || ''}`.trim());
  const [body, setBody] = useState('');
  const [template, setTemplate] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState('');
  const thread = Array.isArray(ticket.emailThread) ? ticket.emailThread : [];
  function applyTemplate(key) {
    setTemplate(key);
    const entry = STATUS_EMAIL_TEMPLATES[key];
    if (entry) { setSubject(entry.subject(ticket)); setBody(entry.body(ticket)); }
  }
  async function send() {
    setSending(true); setResult('');
    try { await sendTicketEmail({ ticketId: ticket.id, to, subject, body }); setResult('Sent.'); setBody(''); }
    catch (error) { setResult(error.message); }
    finally { setSending(false); }
  }
  return <div className="management-description" style={{ marginTop: 16 }}>
    <strong>Email this client</strong>
    {thread.length > 0 && <div className="management-notes" style={{ marginBottom: 10 }}>{thread.slice(-5).map((item, index) => <div key={item.messageId || index}><strong>{item.direction === 'inbound' ? 'From client' : `Sent by ${item.sentByEmail || 'staff'}`}</strong><span>{item.subject}</span><small>{item.sentAt ? new Date(item.sentAt).toLocaleString('en-ZA') : ''}</small></div>)}</div>}
    <div className="management-form-grid"><Field label="To"><input className="management-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field><Field label="Template"><select className="management-input" value={template} onChange={(e) => applyTemplate(e.target.value)}><option value="">Custom message…</option>{Object.entries(STATUS_EMAIL_TEMPLATES).map(([key, tpl]) => <option key={key} value={key}>{tpl.label}</option>)}</select></Field><Field label="Subject" full><input className="management-input" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field><Field label="Message" full><textarea className="management-input" rows="6" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message…" /></Field></div>
    {result && <div className="management-inline-message">{result}</div>}
    <div className="management-button-row"><button type="button" className="management-btn management-btn-primary" disabled={sending || !to || !body.trim()} onClick={send}>{sending ? 'Sending…' : 'Send email'}</button><button type="button" className="management-btn management-btn-ghost" onClick={onClose}>Close</button></div>
  </div>;
}
