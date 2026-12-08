# Cyber I.T Masters — React Website v2

A production-oriented React/Vite frontend for Cyber I.T Masters, positioned as a full-service:

- Managed IT / MSP
- IT Solutions & Infrastructure
- Cybersecurity
- Microsoft 365 / Cloud
- Web Development
- Application Development
- DevOps / Cloud Engineering
- IT Procurement & Technology

## Run locally

```bash
npm install
npm run dev
```

Then open the Vite URL shown in the terminal.

## Production build

```bash
npm run build
npm run preview
```

## Logo

Put the existing `logo.png` in the project root's `public/` directory.

## Form integration

The current contact form prepares a `mailto:` enquiry so the frontend works without a backend. For production, replace the `submit()` handler in `src/App.jsx` with your preferred API/CRM endpoint.

## React Bits / Lightfall

The animated Lightfall hero uses OGL and is implemented in:
`src/components/Lightfall.jsx`

The component was adapted from the supplied React Bits Lightfall source. OGL is therefore included as a dependency.

## Phase 3 — Production application migration

The project now has a shared Vite/React application shell for the operational portals. Direct dependencies are pinned to React 19.1.1, Firebase 12.19.0 and React Router DOM 7.18.3.

Start the application with:

```bash
npm install
npm run dev
```

Then open `/login` for the shared application login. `/portal`, `/admin`, `/management`, `/engineer` and `/customer` are protected migration routes.

The existing HTML portals under `public/` remain available during the migration and are intentionally not removed yet. See `PHASE3_MIGRATION.md` and `MIGRATION_STATUS.md`.

## Deployment target

The React/Vite frontend is configured for GitHub Pages. The legacy standalone HTML portals are archived under `legacy-portals/` and are not copied into `dist/`.

## Service operations upgrade — Job Cards, Customer 360, CMDB

The service-operations upgrade adds:

- Idempotent job-card generation from an engineer-completed/resolved ticket. The record is keyed to its source ticket and receives a `JC-YYYY-NNNN` reference from a shared yearly sequence.
- Revision snapshots and a private activity subcollection for engineer, sales/service-desk and management ticket notes/timeline events. Customer-visible notes are explicitly marked; unmarked/internal notes are not copied into the customer-facing job-card summary.
- Job-card access from the Engineer work detail, Management Job Cards register and Customer Portal `/customer/job-cards` page. The management register supports print-to-PDF and email/WhatsApp sharing actions.
- Optional customer notifications for engineer and management ticket actions. The master notification switch defaults off; email and WhatsApp are independently selectable. WhatsApp currently prepares a `wa.me` message for staff confirmation; automated WhatsApp delivery requires a configured WhatsApp Business API provider.
- Super Admin customer account onboarding/editing/deletion through `/.netlify/functions/customer-admin`, plus staff-account deletion through the existing `admin-users` function.
- Asset/CMDB create, edit and delete with warranty provider/start/expiry fields and audit events.
- Daily warranty reminder function at 09:00 SAST, sending email reminders at 30, 7 and 1 day before expiry and on expiry day. It requires `RESEND_API_KEY` and `TICKETS_FROM_EMAIL`.

### Deployment notes

Deploy the updated Firestore rules and Netlify Functions together with the frontend. The new server functions require the same `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, and `ALLOWED_ORIGINS` configuration already used by the existing functions. Warranty reminders additionally require the Resend environment variables above. Verify the Netlify Scheduled Functions feature is enabled for the site.

### Behaviour notes

- The application represents engineer completion through its existing `resolved` ticket status. That transition now creates/upserts the job card; customer sign-off later appends a new revision with the sign-off record.
- Print-to-PDF uses the browser print dialog so staff/customers can choose “Save as PDF”.
- No automated WhatsApp provider credentials were present in the supplied project; WhatsApp sharing therefore opens a pre-filled `wa.me` communication rather than sending silently in the background.
