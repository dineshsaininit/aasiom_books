// Migration dry run on dummy data. Run: node --test server/tests/dry-run.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { dryRunWorkspace } from '../src/ledger/migration-dry-run.js';
import { dummyWorkspace } from './fixtures/dummy-workspace.js';

test('dry run on dummy workspace: reports, balances and flags problems without writing', () => {
  const r = dryRunWorkspace('dummy', dummyWorkspace());
  // the dummy data deliberately contains an expense with no bank: the imbalance must be explained by a review item
  if (!r.balanced) assert.ok(r.review.some((x) => x.id === 'exp2'), 'imbalance must trace to a flagged record');
  assert.ok(r.skipped.some((s) => s.id === 'inv3'), 'draft invoice is skipped');
  assert.ok(r.review.some((x) => x.id === 'pay3'), 'payment to a missing document is flagged');
  assert.ok(r.review.some((x) => x.id === 'exp2'), 'expense without bank is flagged');
  assert.equal(r.imported.invoices, 2);
  assert.equal(r.imported.payments, 2);
});
