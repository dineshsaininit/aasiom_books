# AASIOM Books • India release candidate

This build is for private acceptance testing. Keep customer records and external payment or filing credentials out until the release checks below pass.

## Rehearsal on a clean Linux host

Use Docker Compose v2. Start in the repository root. The release stack has its own named PostgreSQL volume. A second rehearsal on the same host needs a distinct Compose project and free ports. Keep the host firewall closed to public traffic during rehearsal. Use a protected shell session. The following commands create ephemeral shell variables for the first run. Save both keys in your secret manager and load the same values on subsequent runs.

```sh
export BOOKS_DB_KEY="$(openssl rand -hex 32)"
export BOOKS_TOKEN_KEY="$(openssl rand -hex 48)"
export BOOKS_HOST=books.example.invalid
docker compose -f compose.release.yml config --quiet
docker compose -f compose.release.yml up -d --build db app
curl --fail http://127.0.0.1:3000/api/health
```

Use an SSH tunnel to port 3000 for private review. Create a named user with the following command. Pipe a JSON object from a secret manager on standard input containing name, email and a unique password of 14 or more characters. Avoid shell history, command arguments and shared files for credentials.

```sh
docker compose -f compose.release.yml exec -T app node server/provision-user.js
```

Sign in, create an empty INR workspace and set the registration profile under Settings. A new company opens the current April to March period in Indian local time. Other periods need separate approval and creation. Existing unlinked workspaces need a rehearsed migration. Never use an integration test connection against a business database. Tests reset the entire public schema.

## Checks before cutover

1. Reconcile the chart, invoice and bill counts, gross margin, tax balances, stock, bank balances, outstanding amounts, audit links and attachments against a signed source extract. Rehearse correction and reversal workflows. A workspace owner currently controls the entire workspace. Do not onboard a shared finance team until role separation is verified.
2. Have the business accountant approve rates, place of supply, rounding, registration history and invoice content. The supported split uses an operator-confirmed ordinary domestic INR sale and supplied line rates. GSTIN checks are structural. Purchases, exemptions, composition, SEZ, reverse charge, returns and regulatory submission need separate validation. Recurring production invoices are drafts pending review.
3. Load-test representative data. The linked posting path checks historical sources on each save. Measure latency and memory before deciding the maximum customer size. Check that failed saves show a warning and reconcile stale clients before continuing.
4. Schedule backups with monitoring. Run the command below from the project root with the same Compose variables. Copy the dump and checksum to independently protected encrypted storage. Local files alone do not cover host loss. The dump contains financial data and password hashes. Agree retention, recovery point and recovery time with the operator. Use continuous WAL archiving when a periodic dump cannot meet the approved recovery point.

```sh
export BOOKS_BACKUP_DIR=/var/backups/aasiom
sh ops/backup.sh
```

On an isolated host with a new empty database, verify the checksum and restore using pg_restore --exit-on-error --no-owner. Disable outbound connectors. Repeat the reconciliations above and record elapsed time, recovered timestamp and discrepancies. A successful archive listing alone does not verify a restore.

5. Confirm the domain, authorised hosting region, TLS, alerts for service failures and disk pressure, independent access review, backup monitoring and documented rollback. Replace BOOKS_HOST with the approved hostname. Only after sign-off, point DNS at the server, allow TCP 80 and 443, and start the edge service. Keep PostgreSQL private. Confirm HTTPS and sign-in from outside the host.
6. For rollback stop new writes, save an incident snapshot, keep the original volume intact and bring up the last approved image with a verified compatible database on a separate host. Reconcile intervening transactions before switching traffic.
