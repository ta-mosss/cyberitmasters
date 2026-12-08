# Support Desk Upgrade – December 2026

## Included changes

### Ticket job cards
- A manager can create a persistent, uniquely numbered job card from every ticket; creation is idempotent so the same ticket does not generate duplicate job cards.
- The job record stores its ticket link and a snapshot of customer, device and request details.
- Includes customer/contact/site details, ticket/service details, device identifiers, service time, parts, resolution and customer-facing action history.
- PDF download is generated in the browser.
- Email sends the generated PDF as an attachment through the existing secured Resend function.
- WhatsApp prepares a message containing a Firebase Storage download link to the PDF.
- Internal notes are excluded from customer-facing job cards unless staff explicitly marks an action as customer-visible.

### Optional customer communications
- Email and WhatsApp options are independent and default to off when saving ticket changes.
- Saving a ticket without either option does not send a customer notification.
- WhatsApp is prepared for a staff member to review and send; it is not silently sent by the system.
- The existing manual email composer remains available.

### Customer 360 administration
- Super Admin can onboard customer portal accounts, edit profile/contact data, disable/enable access and delete a portal account.
- Onboarding creates a Firebase Authentication customer and Firestore customer/user profiles, then returns a password-setup link for the administrator to share.
- Deleting a customer removes the Auth account and profile documents but deliberately retains historical tickets/jobs.

### Sales activity history
- A `sales` role is supported in application role resolution, Firestore rules and ticket activity notes.
- Sales can add notes but cannot change ticket status, priority or assignment.
- Sales activity defaults to internal-only; staff can explicitly mark an action customer-visible.

### Asset and workmanship warranty register
- Management can create and edit CMDB asset records with customer email/mobile, device identifiers, related ticket, service date, warranty term and expiry.
- Only Super Admin can permanently delete assets. Other users should retire an asset by changing its status.
- Expired workmanship warranties are checked daily at 07:00 South Africa time by the Netlify scheduled function.
- One email is sent per asset when an expired warranty has a customer email address; successful sends are marked to prevent duplicates.
- An expired asset with a customer phone number exposes a WhatsApp reminder link for staff to review and send.

## Deployment requirements

1. Deploy the updated Firestore rules.
2. Ensure Netlify has `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT`, `RESEND_API_KEY` and `TICKETS_FROM_EMAIL` configured. The existing ticket-email configuration is reused.
3. Confirm Firebase Storage rules permit staff PDF uploads under `tickets/{ticketId}/emailAttachments/` (the current rules already allow staff PDF uploads up to 5 MB).
4. Deploy the Netlify Functions, including `customer-admin` and the scheduled `warranty-monitor`.
5. Confirm Scheduled Functions are enabled for the Netlify site and run `warranty-monitor` manually once from the Netlify Functions page before relying on the daily schedule.
6. Create a test customer, verify the password setup link, then test edit/disable/delete with a non-production account.
7. Test PDF download, email attachment delivery and WhatsApp download-link sharing on a test ticket.
8. Create a test asset with an expiry date in the past and a test email address; manually run the scheduled function and verify the email and `warrantyNotifiedAt` marker.

## Important operational notes

- WhatsApp delivery is not automated because this project does not currently integrate the WhatsApp Business Platform API. The application opens a prefilled WhatsApp conversation for staff confirmation.
- The PDF is a generated text-based service record; the browser print action remains available for a formatted print copy.
- A customer-visible action is separate from a notification. Marking an action customer-visible changes what appears in the customer portal/job card; it does not automatically send an email or WhatsApp.
- Warranty emails require a valid customer email on the asset. Phone-only contacts can be notified manually using the WhatsApp reminder link.
