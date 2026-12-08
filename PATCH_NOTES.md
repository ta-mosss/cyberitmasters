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
