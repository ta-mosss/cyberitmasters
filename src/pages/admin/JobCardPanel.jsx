import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import { db } from '../../lib/firebase'; // adjust to your existing initialisation

export function jobCardDocId(ticketDocId) { return `jc_${ticketDocId}`; }

export function subscribeJobCard(ticketDocId, cb) {
  const ref = doc(db, 'jobcards', jobCardDocId(ticketDocId));
  return onSnapshot(ref, snap => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null));
}

export async function getJobCard(ticketDocId) {
  const snap = await getDoc(doc(db, 'jobcards', jobCardDocId(ticketDocId)));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function getJobCardRevisions(ticketDocId, max = 20) {
  const q = query(
    collection(db, 'jobcards', jobCardDocId(ticketDocId), 'revisions'),
    orderBy('revision', 'desc'),
    limit(max)
  );
  return (await getDocs(q)).docs.map(d => d.data());
}

export async function upsertJobCardViaFunction({ ticketDocId, source, ...fields }, idToken) {
  const base = import.meta.env.VITE_FUNCTIONS_BASE || '';
  const r = await fetch(`${base}/.netlify/functions/jobcard-upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ ticketDocId, source, ...fields }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Job card update failed');
  return r.json();
}