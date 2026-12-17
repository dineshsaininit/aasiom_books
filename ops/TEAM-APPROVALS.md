# AASIOM Books | Team requests and approvals

## Local demonstration

Use http://127.0.0.1:3193/ on this computer with separate browser profiles. This is a fresh temporary database. Credentials below belong only to the synthetic pilot.

| Sign-in | Password | Role to invite |
| --- | --- | --- |
| pilot@example.test | BooksDemo2026 | Owner, no invitation required |
| sales@example.test | DemoReview2026 | Sales staff |
| purchases@example.test | DemoReview2026 | Purchase staff |
| administrator@example.test | DemoReview2026 | Administrator |
| accountant@example.test | DemoReview2026 | Accountant or Reviewer |

The email name does not grant a role. Only the owner's selected invitation role grants permissions.

1. Sign in as owner. Select India pilot. In Settings > Team & report access > Manage team access, enter sales@example.test and select Sales staff. Create an invitation and copy its code. Codes are email-bound, single-use and expire after 48 hours. Nothing is sent automatically.
2. In a private browser window sign in as sales@example.test. On the welcome screen or under Settings choose Shared companies & invitations. Accept the code. The linked demo company is named April snapshot. Do not create a separate workspace.
3. Select Example customer. Enter reference SALE-42, document date 17 Dec 2026, due date 31 Dec 2026, description Design service and 225.50 before tax. Submit once. Expect Pending. The sales user sees customer names and their own requests. They cannot read financial reports or issue invoices.
4. As owner open Settings > Approvals & history. Refresh. Check the amount, party and reference. Choose Approve as draft. Reload workspace after sync finishes. Open Sales > Invoices and find the new draft by reference. The ledger and bank balance must not change. Check the document number, customer, taxes, service details and due date before issuing. Test drafts start with tax set to zero and a temporary REQ number.
5. As sales staff refresh request history. Check the reviewer, decision and timestamp. Try another request with a due date before the document date. It should fail.
6. Repeat the invitation steps for purchases@example.test using Purchase staff. Select Example supplier and submit BILL-42 for INR 125. Invite administrator@example.test as Administrator in another profile. In Shared companies & invitations select the company and reject BILL-42. A reason is mandatory. Confirm no bill was created and the submitter can read the reason.
7. Administrator can approve or reject requests and read four reports. Only the owner can invite, revoke, change roles or issue documents. To change a role, revoke it and invite again. Refresh any open lists after changing access. Pending requests from revoked grants may be rejected but cannot be approved.
8. See REPORT-ACCESS.md for the accountant and reviewer tests. Capture expected and actual results without exposing invitation codes.

## Scope

This is a single-service, INR, pre-tax request flow. Approval creates one draft per request. It is not final posting approval. Direct owner activity does not require this review. New submissions are separate requests, even if the same reference is entered. The owner must check for duplicate references. Refresh before continuing work after another person approves a draft. Do not discard unsaved work.

The request history covers submission, decision, reviewer, time and review note. It does not log every workspace edit. Multiple line items, automatic tax selection, payment approvals, thresholds, direct staff editing, notification delivery and a full audit trail remain pending.

## Deployment

Use the supplied migration runner through 008_staff.sql on an isolated staging database before rollout. Serve matching client and server versions. The pilot launcher creates only synthetic identities and never connects to live books.
