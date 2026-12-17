# AASIOM Books | Shared financial reports

## Test on a local synthetic pilot

The pilot creates a disposable database. Run node server/india-pilot.js with Docker available. The running preview for this release uses http://127.0.0.1:3193/. Both logins below are synthetic and only apply to this local demo. Use two separate browser profiles to avoid sharing a session.

1. In the first profile sign in with pilot@example.test and BooksDemo2026. Select India pilot, then Settings > Team & report access > Manage team access.
2. Enter accountant@example.test and choose Accountant. Create the invitation. Copy the 48-character code before closing the drawer. Nothing is emailed. The one-time code expires after 48 hours. In real deployments, verify the recipient and communicate the code privately.
3. Open the same preview in a private window. Sign in with accountant@example.test and DemoReview2026. Choose Shared companies & invitations on the welcome screen or under Settings. Paste the code and choose Accept invitation.
4. Choose the shared company. Set 1 April 2026 through 30 April 2026. View Profit & Loss, Balance Sheet, Trial Balance and General Ledger. The untouched sample has INR 1,000 net profit and INR 1,180 assets. The Balance Sheet uses only the end date.
5. In the owner profile, reopen Manage team access to refresh the status. Revoke and confirm. Request another report as the recipient. It must be denied. Revocation cannot erase information already viewed. Close the report drawer and reopen it to refresh the company list.
6. Repeat with Reviewer. Only Profit & Loss and Balance Sheet should appear. Test the earlier code again. It must be rejected. To change roles, revoke and issue a fresh invitation.
7. Record any failure with role, date range, report name, expected and actual result. Keep credentials and codes out of screenshots.

## Permissions and rollout

- Owners can invite and revoke for a linked company. History includes invitation, acceptance and revocation times. Refresh by reopening the drawer. An accepted grant continues until revoked.
- Reviewers see account-level amounts on two statements. Accountants also see detailed trial balance and general ledger descriptions. Both are read-only. They receive no workspace editing, file, banking, backup, user management or journal permissions through sharing.
- Production users must already have an account or be provisioned separately. No invitations are delivered automatically. This is not a public sharing link.
- Include migrations 007_report_access.sql and 008_staff.sql after 006 in the application migration runner before rollout. Back up and test on staging first. Deploy server and client together.
- Team request roles are described in TEAM-APPROVALS.md. Direct edit roles, payment approvals and comprehensive activity logging remain open.
