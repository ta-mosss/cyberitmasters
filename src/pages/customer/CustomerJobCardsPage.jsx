import { useOutletContext } from 'react-router-dom';
import { Card, Empty } from '../management/ManagementShared';

function dateLabel(value) {
  if (!value) return 'Date unavailable';
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString('en-ZA');
}

export default function CustomerJobCardsPage() {
  const { jobCards = [] } = useOutletContext();
  return <div className="management-page"><Card title="My Job Cards" eyebrow="COMPLETED SERVICE HISTORY">
    {jobCards.length ? <div className="customer-file-list">{jobCards.map((job) => <article key={job.id} className="customer-jobcard-print">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><strong>{job.jobNumber || job.id}</strong><small>Revision {job.revision || 1}</small></div>
      <span>{job.ticketRef || 'Service'} · {job.ticketInformation?.issueTitle || 'Completed work'}</span>
      <small>{job.customer?.company || job.customerName || ''} · {job.engineer?.name || 'Service engineer'} · {dateLabel(job.completionDate)}</small>
      {job.ticketInformation?.device && <p><strong>Device / asset:</strong> {job.ticketInformation.device}</p>}
      {job.diagnosis && <p><strong>Diagnosis:</strong> {job.diagnosis}</p>}
      {job.workPerformed && <p><strong>Work performed:</strong> {job.workPerformed}</p>}
      {job.partsUsed?.length > 0 && <p><strong>Parts used:</strong> {job.partsUsed.map((part) => typeof part === 'string' ? part : `${part.name || part.description || 'Part'}${part.qty ? ` × ${part.qty}` : ''}`).join(', ')}</p>}
      {job.timeSpentMinutes > 0 && <small>Time recorded: {Math.floor(job.timeSpentMinutes / 60)}h {job.timeSpentMinutes % 60}m</small>}
      {job.recommendations && <p><strong>Recommendations:</strong> {job.recommendations}</p>}
      {job.outstandingIssues && <p><strong>Outstanding issues:</strong> {job.outstandingIssues}</p>}
      {job.customerSignoff?.signed && <small>Customer sign-off: {job.customerSignoff.clientName || 'Signed'} · {dateLabel(job.customerSignoff.signedAt)}</small>}
      {job.actions?.length > 0 && <details><summary>Customer-visible service updates ({job.actions.length})</summary>{job.actions.map((action, index) => <p key={action.id || index}>{action.txt || action.text || action.detail || ''}</p>)}</details>}
      {job.attachments?.map((file, index) => <a key={file.path || index} href={file.url} target="_blank" rel="noreferrer">{file.name || 'Attachment'} ↗</a>)}
      <button type="button" className="portal-button portal-button-secondary" onClick={() => window.print()}>Download / Print PDF</button>
    </article>)}</div> : <Empty>No completed job cards are available yet.</Empty>}
  </Card></div>;
}
