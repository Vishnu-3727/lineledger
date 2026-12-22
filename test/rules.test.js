import test from 'node:test';
import assert from 'node:assert/strict';
import { usage, evaluate, validateDeviation, validateUnits, applyEdit } from '../src/rules.js';

function makeDev(overrides = {}) {
  return {
    issueId: '100',
    issueKey: 'DEV-1',
    part: 'Bolt M8 x 30, grade 10.9',
    maxUnits: 500,
    expiresOn: '2026-12-31',
    approver: { accountId: 'u-approver', name: 'Alex Approver' },
    editedBy: { accountId: 'u-editor', name: 'Eddy Editor' },
    signed: { accountId: 'u-approver', name: 'Alex Approver', at: '2026-01-01T00:00:00Z' },
    changes: [
      { issueId: '200', issueKey: 'CHG-1', units: 200 },
      { issueId: '201', issueKey: 'CHG-2', units: 200 },
      { issueId: '202', issueKey: 'CHG-3', units: 100 },
    ],
    ...overrides,
  };
}

test('usage counts done and missing statuses as used (fail closed)', () => {
  const dev = makeDev();
  const statuses = {
    '200': { done: true },
    '201': { done: false },
    // 202 missing -> counts as used
  };
  const result = usage(dev, statuses);
  assert.deepEqual(result, { used: 300, remaining: 200 });
});

test('unknown status counts as used', () => {
  const dev = makeDev({ changes: [{ issueId: '200', issueKey: 'CHG-1', units: 50 }] });
  const result = usage(dev, {});
  assert.deepEqual(result, { used: 50, remaining: 450 });
});

test('evaluate allows exactly at limit', () => {
  const dev = makeDev({
    maxUnits: 300,
    changes: [
      { issueId: '200', issueKey: 'CHG-1', units: 200 },
      { issueId: '201', issueKey: 'CHG-2', units: 100 },
    ],
  });
  const statuses = {
    '200': { done: true },
    '201': { done: false },
  };
  const result = evaluate({ dev, changeId: '201', statuses, today: '2026-06-01' });
  assert.equal(result.allowed, true);
  assert.equal(result.code, 'OK');
  assert.equal(result.used, 200);
  assert.equal(result.remaining, 100);
  assert.equal(result.units, 100);
});

test('evaluate blocks when one over limit and names key details', () => {
  const dev = makeDev({
    maxUnits: 300,
    changes: [
      { issueId: '200', issueKey: 'CHG-1', units: 200 },
      { issueId: '201', issueKey: 'CHG-2', units: 101 },
    ],
  });
  const statuses = {
    '200': { done: true },
    '201': { done: false },
  };
  const result = evaluate({ dev, changeId: '201', statuses, today: '2026-06-01' });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'OVER_LIMIT');
  assert.equal(result.used, 200);
  assert.equal(result.remaining, 100);
  assert.equal(result.units, 101);
  assert.match(result.message, /101/);
  assert.match(result.message, /100/);
  assert.match(result.message, /DEV-1/);
  assert.match(result.message, /Alex Approver/);
});

test('evaluate allows on expiry day and blocks the day after', () => {
  const dev = makeDev({
    maxUnits: 500,
    expiresOn: '2026-06-01',
    changes: [{ issueId: '200', issueKey: 'CHG-1', units: 100 }],
  });
  const statuses = { '200': { done: false } };

  const onDay = evaluate({ dev, changeId: '200', statuses, today: '2026-06-01' });
  assert.equal(onDay.allowed, true);
  assert.equal(onDay.code, 'OK');

  const dayAfter = evaluate({ dev, changeId: '200', statuses, today: '2026-06-02' });
  assert.equal(dayAfter.allowed, false);
  assert.equal(dayAfter.code, 'EXPIRED');
  assert.match(dayAfter.message, /DEV-1/);
  assert.match(dayAfter.message, /2026-06-01/);
});

test('evaluate blocks unsigned deviation', () => {
  const dev = makeDev({
    signed: null,
    changes: [{ issueId: '200', issueKey: 'CHG-1', units: 100 }],
  });
  const result = evaluate({ dev, changeId: '200', statuses: { '200': { done: false } }, today: '2026-06-01' });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'UNSIGNED');
  assert.match(result.message, /not been signed off/);
});

test('evaluate excludes own units from used', () => {
  const dev = makeDev({
    maxUnits: 100,
    changes: [
      { issueId: '200', issueKey: 'CHG-1', units: 100 },
      { issueId: '201', issueKey: 'CHG-2', units: 50 },
    ],
  });
  // Both would be "used" if not excluded; CHG-1 should not count itself.
  const statuses = { '200': { done: false }, '201': { done: false } };
  const result = evaluate({ dev, changeId: '200', statuses, today: '2026-06-01' });
  assert.equal(result.used, 0);
  assert.equal(result.remaining, 100);
  assert.equal(result.allowed, true);
});

test('evaluate reports not linked change', () => {
  const dev = makeDev({ changes: [{ issueId: '200', issueKey: 'CHG-1', units: 100 }] });
  const result = evaluate({ dev, changeId: '999', statuses: {}, today: '2026-06-01' });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'NOT_LINKED');
  assert.equal(result.units, 0);
});

test('applyEdit cancels sign-off when limit changes and keeps it for no-op edit', () => {
  const dev = makeDev({ signed: { accountId: 'u-approver', name: 'Alex Approver', at: '2026-01-01T00:00:00Z' } });

  const changed = applyEdit(dev, { maxUnits: 600 });
  assert.equal(changed.signed, null);
  assert.equal(changed.maxUnits, 600);
  // original not mutated
  assert.equal(dev.maxUnits, 500);
  assert.deepEqual(dev.signed, { accountId: 'u-approver', name: 'Alex Approver', at: '2026-01-01T00:00:00Z' });

  const noOp = applyEdit(dev, { maxUnits: 500, part: dev.part, expiresOn: dev.expiresOn, approver: { accountId: 'u-approver' } });
  assert.deepEqual(noOp.signed, dev.signed);
});

test('applyEdit cancels sign-off when part, expiry, or approver changes', () => {
  const base = makeDev();

  assert.equal(applyEdit(base, { part: 'Different part' }).signed, null);
  assert.equal(applyEdit(base, { expiresOn: '2027-01-01' }).signed, null);
  assert.equal(applyEdit(base, { approver: { accountId: 'u-other', name: 'Other' } }).signed, null);

  // Same approver accountId but different name should keep sign-off.
  const sameApprover = applyEdit(base, { approver: { accountId: 'u-approver', name: 'New Name' } });
  assert.deepEqual(sameApprover.signed, base.signed);
  assert.equal(sameApprover.approver.name, 'New Name');
});

test('validateUnits and validateDeviation reject bad inputs including 2026-02-30', () => {
  assert.equal(validateUnits(1), null);
  assert.equal(validateUnits(1000000000), null);
  assert.notEqual(validateUnits(0), null);
  assert.notEqual(validateUnits(-1), null);
  assert.notEqual(validateUnits(1.5), null);
  assert.notEqual(validateUnits(1000000001), null);
  assert.notEqual(validateUnits('5'), null);
  assert.notEqual(validateUnits(null), null);
  assert.notEqual(validateUnits(NaN), null);

  const good = {
    part: 'Bolt M8 x 30, grade 10.9',
    maxUnits: 500,
    expiresOn: '2026-12-31',
    approver: { accountId: 'u-1', name: 'Alex' },
  };
  assert.equal(validateDeviation(good), null);

  assert.notEqual(validateDeviation({ ...good, part: '' }), null);
  assert.notEqual(validateDeviation({ ...good, part: '   ' }), null);
  assert.notEqual(validateDeviation({ ...good, part: 'x'.repeat(121) }), null);
  assert.notEqual(validateDeviation({ ...good, maxUnits: 0 }), null);
  assert.notEqual(validateDeviation({ ...good, maxUnits: 1.2 }), null);
  assert.notEqual(validateDeviation({ ...good, expiresOn: '2026-02-30' }), null);
  assert.notEqual(validateDeviation({ ...good, expiresOn: '2026-13-01' }), null);
  assert.notEqual(validateDeviation({ ...good, expiresOn: 'not-a-date' }), null);
  assert.notEqual(validateDeviation({ ...good, expiresOn: '2026-2-1' }), null);
  assert.notEqual(validateDeviation({ ...good, approver: {} }), null);
  assert.notEqual(validateDeviation({ ...good, approver: { accountId: '' } }), null);
  assert.notEqual(validateDeviation(null), null);
  assert.notEqual(validateDeviation('bad'), null);
});

test('evaluate accepts the numeric issue id Jira sends to the validator', () => {
  const dev = { issueKey: 'D-1', maxUnits: 200, expiresOn: '2027-01-15', signed: { name: 'A' }, changes: [{ issueId: '66401', units: 200 }] };
  const ev = evaluate({ dev, changeId: 66401, statuses: { 66401: { done: false } }, today: '2026-12-22' });
  assert.equal(ev.code, 'OK');
});
