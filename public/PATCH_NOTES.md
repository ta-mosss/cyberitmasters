# Patch notes (2026-12-08)

## Deploy order (GitHub Pages is the live test site while Netlify deploys are paused)
1. Firebase console, project **test-bot-49f99** (the project admin.html connects to):
   - Firestore Database > Rules: paste `firestore.rules`, Publish.
   - Realtime Database > Rules: paste `database.rules.json`, Publish.
2. Commit and push to `main` so GitHub Pages rebuilds (`public/admin.html` is served as /admin).
3. Sign out and back in on the console (refreshes the token), then hard-refresh (Ctrl+F5).
4. When Netlify deploys resume: add `https://ta-mosss.github.io` to `ALLOWED_ORIGINS`, redeploy.

## What changed
- public/admin.html: reads Firestore Timestamps (fixes "Invalid Date"/SLA), writes `updatedAt` as a server timestamp
  (required by the rules), finds tickets whose document id differs from their ref, new tickets stored with server timestamps.
- firestore.rules: support_agent can add notes/update status/assign/prioritise/email/time-track (not close, no sign-off fields),
  read the staff directory, log tickets and increment meta/counter; engineer fixes from earlier pass retained.
- database.rules.json (+ firebase.json): Realtime Database rules for presence, typing and ticket chat (staff only).
- create-ticket function: document id now equals the ticket ref.
- Check scripts: admin.html is allowed to remain in public/.

# Job card (2026-12-09)
- New `public/jobcard.js` (builds the PDF with jsPDF, loaded from cdnjs in `public/admin.html`) and a **📄 Job Card** tab on every ticket.
- Work log merges the ticket timeline and notes, tagged Engineer / Sales / Management / Support (from the actor's role).
- "Add an action to the job card" lets any role with ticket-write/notes access record an action with a department and a "Show to client" flag. Stored in `tickets.notes` (type `action`), so no Firestore rule change is needed.
- Client copy hides internal notes, internal-only actions and time logs; internal copy shows everything.
- Send: WhatsApp (phone share sheet, or PDF download + opens the chat to attach) and Email (PDF uploaded to `tickets/{ref}/emailAttachments/` and sent through `send-ticket-email`).
- Deploy: copy `public/admin.html` and `public/jobcard.js`; the Netlify email function and storage rules are unchanged.
- Actions recorded before this change have no role stored, so they show as "Team" (or "Engineer" for engineer notes).

# Optional client notifications (2026-12-09)
- Every status change now opens the Update Status dialog, with a **Notify the client** tick box.
  It is ticked by default only for the statuses in `NOTIFY_STATUSES`; untick it to save without contacting the client.
- **WhatsApp** and **Email** are separate tick boxes (defaults come from the ticket's channels; a channel is disabled when the ticket has no phone/email).
- Saving without notifying makes the statement an internal note; notifying makes it an engineer note (shown on the client job card).
- Email notifications are now proper HTML (previously the WhatsApp text with `*` markers was sent as the email body).
- Each status change logs a timeline event ("Client notified" / "Client not notified" and the channels used). It appears on the internal job card only.
- WhatsApp opens a pre-filled chat; you still press send there.

# Customer 360: onboarding, edit, delete (2026-12-09)
- Super Admin only (buttons hidden for other roles; Firestore rules enforce delete, and create now allows Super Admin).
- **+ Onboard customer** creates a record in `customers/{id}` without needing a ticket. The id uses the same identity hash as tickets, so future tickets for the same person link automatically. Optional welcome message opens WhatsApp / your mail app; nothing is sent automatically. It does not create a customer portal login (customers still self-register).
- **Edit** updates name, company, phone, email, address, notes and preferred channels, with an option to push the new contact details to the customer's open tickets (customerId is pinned so the customer is never split in two). Closed/resolved tickets keep what was recorded at the time.
- **Delete** (type DELETE): customers with tickets are hidden from Customer 360 (tickets, job cards and assets are kept); customers with no tickets are deleted outright. "Show removed customers" + **Restore** brings them back.
- Changes are written to `auditLogs` (customer.onboarded/updated/removed/restored).
- Also fixed: the ticket status badge in the Customer 360 table was blank, and `.data-table` had no styling.
- DEPLOY: publish `firestore.rules` (Firebase console > Firestore > Rules) before using onboarding, otherwise saves fail with "permission denied".

# CMDB: delete + workmanship warranty (2026-12-10)
- **Delete assets** (Super Admin and Operations Manager): per asset, or tick several rows and "Delete selected" (type DELETE for more than one). Tickets/job cards are not affected. Logged to `auditLogs` as `asset.deleted`.
- **Warranty** on every asset: type (none / manufacturer / our workmanship), start, duration in months (expiry auto-calculated, editable), what it covers, linked ticket. Status is now calculated from the expiry date, not typed in.
- **Ticket > Job Card tab > Workmanship warranty**: choose start + months + what it covers, click "Record warranty & add to CMDB". Creates/updates the asset, saves the warranty on the ticket and prints it on the job card.
- **CMDB** has warranty stat cards (under warranty / expiring in 30 days / expired), a warranty column and filter, including "Expired - client not notified".
- **Notify client** button on an asset with a warranty: WhatsApp and Email are separate optional tick boxes, message is editable. WhatsApp opens a pre-filled chat. Email goes through `send-ticket-email` when the asset is linked to a ticket (the server only emails addresses on that ticket), otherwise your mail app opens. Each notice is recorded on the asset.
- Notices are manual: nothing is sent automatically when a warranty expires (WhatsApp cannot be automated without the WhatsApp Business API). An automatic daily email check can be added as a scheduled Netlify function.
- DEPLOY: publish `firestore.rules` (adds the `asset.deleted` audit action) and replace `public/admin.html`.
