import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const src = {
  '@forge/api': `export const route=(strings,...values)=>strings.reduce((a,s,i)=>a+s+(values[i]??''),'');
const call=who=>async(u,o)=>globalThis.jira(who,u,o);
export default {asUser:()=>({requestJira:call('user'),requestTeamworkGraph:async()=>({ok:true,json:async()=>({data:{}})})}),asApp:()=>({requestJira:call('app')})};`,
  '@forge/kvs': `const m=globalThis.store=new Map();export const WhereConditions={beginsWith:p=>p};
export const kvs={get:async k=>structuredClone(m.get(k)),set:async(k,v)=>void m.set(k,structuredClone(v)),
transact(){const ops=[];const t={set(k,v){ops.push(()=>m.set(k,structuredClone(v)));return t},delete(k){ops.push(()=>m.delete(k));return t},execute:async()=>{for(const f of ops)f();}};return t},
query(){let p;const q={where(_,c){p=c;return q},limit(){return q},cursor(){return q},getMany:async()=>({results:[...m].filter(([k])=>k.startsWith(p)).map(([key,value])=>({key,value:structuredClone(value)}))})};return q}};`,
  '@forge/resolver': `export default class{d={};define(n,f){this.d[n]=f}getDefinitions(){return this.d}}`,
};
registerHooks({ resolve(s,c,n){ return src[s] ? {url:'data:text/javascript,'+encodeURIComponent(src[s]),shortCircuit:true,format:'module'} : n(s,c); } });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/\\/g, '/');
const app = await import(`file:///${root}/src/index.js`);
const rules = await import(`file:///${root}/src/rules.js`);
const jira = await import(`file:///${root}/src/jira.js`);

const issues = {};
let fail = null;
let permFail = false;
let userLookupFail = null;
let projectPages = null;

const add = (id, key, done = false, extra = {}) => { issues[id] = { id, key, done, ...extra }; };
globalThis.jira = async (who, u, o) => {
  const res = (status, b) => ({ status, ok: status < 300, json: async () => b, text: async () => JSON.stringify(b) });
  if (u.includes('mypermissions')) {
    if (permFail) return res(500, {});
    return res(200, { permissions: { EDIT_ISSUES: { havePermission: true } } });
  }
  if (u.includes('/myself')) return res(200, { accountId: 'appr', displayName: 'Appr' });
  const userM = /\/user\?accountId=([^&]+)/.exec(u);
  if (userM) {
    const acc = decodeURIComponent(userM[1]);
    if (userLookupFail === acc) return res(404, {});
    return res(200, { accountId: acc, displayName: acc === 'appr' ? 'Approver Name' : `Name:${acc}` });
  }
  if (u.includes('bulkfetch')) {
    if (fail?.bulkfetch) return res(fail.bulkfetch, {});
    const body = JSON.parse(o.body);
    return res(200, { issues: body.issueIdsOrKeys.map((i) => issues[i]).filter((i) => i && !i.hideFromBulkfetch).map((i) => ({ id: i.id, fields: { status: { statusCategory: { key: i.done ? 'done' : 'new' } } } })) });
  }
  if (u.includes('project/search')) {
    if (projectPages) {
      const start = Number((/startAt=(\d+)/.exec(u) || [])[1] || 0);
      return res(200, projectPages(start));
    }
    return res(200, { values: [], isLast: true });
  }
  const m = /\/issue\/([^/?]+)(?:\?|$)/.exec(u);
  if (m) {
    const key = decodeURIComponent(m[1]);
    const i = issues[key] || Object.values(issues).find((x) => x.key === key);
    if (fail?.[key]) return res(fail[key], {});
    if (!i || (who === 'user' && i.hidden)) return res(404, {});
    return res(200, { id: i.id, key: i.key, fields: { summary: i.summary || '', status: { statusCategory: { key: i.done ? 'done' : 'new' } }, assignee: i.assignee ? { displayName: i.assignee } : null, project: { key: (i.key || '').split('-')[0], id: '10000' } } });
  }
  return res(201, { key: 'P-99', id: '99' });
};

const R = app.resolver;
const ctx = (id, acc = 'appr') => ({ context: { extension: { issue: { id } }, accountId: acc } });
const dev = (o = {}) => ({ issueId: '1', issueKey: 'P-1', part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01', approver: { accountId: 'appr', name: 'Appr' }, editedBy: { accountId: 'appr', name: 'Appr' }, signed: { accountId: 'appr', name: 'Appr' }, changes: [{ issueId: '2', issueKey: 'P-2', units: 100 }], ...o });
const reset = (o) => { store.clear(); for (const k of Object.keys(issues)) delete issues[k]; fail = null; permFail = false; userLookupFail = null; projectPages = null; add('1', 'P-1'); add('2', 'P-2'); store.set('dev:1', dev(o)); store.set('change:2', { devId: '1' }); };
const val = () => app.validate({ issue: { id: '2', key: 'P-2' } });

test('fault 1: signDeviation rejects stale or missing payload', async () => {
  reset({ signed: null, part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01' });
  const stale = await R.signDeviation({ payload: { part: 'old', maxUnits: 500, expiresOn: '2099-01-01' }, ...ctx('1') });
  assert.equal(stale.error, 'This deviation changed after you opened it. Check the new values, then sign off again.');
  const missing = await R.signDeviation({ payload: null, ...ctx('1') });
  assert.equal(missing.error, 'This deviation changed after you opened it. Check the new values, then sign off again.');
  const ok = await R.signDeviation({ payload: { part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01' }, ...ctx('1') });
  assert.equal(ok.ok, true);
});

test('fault 2: saveDeviation keeps editedBy when nothing changed', async () => {
  reset({ editedBy: { accountId: 'editor', name: 'Editor' }, signed: { accountId: 'appr', name: 'Appr' } });
  const out = await R.saveDeviation({ payload: { part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01', approver: { accountId: 'appr', name: 'fake' } }, ...ctx('1', 'other') });
  assert.equal(out.ok, true);
  const saved = store.get('dev:1');
  assert.deepEqual(saved.editedBy, { accountId: 'editor', name: 'Editor' });
  assert.ok(saved.signed);
});

test('fault 3: saveDeviation uses Jira displayName and rejects unknown approver', async () => {
  reset({ signed: null });
  const out = await R.saveDeviation({ payload: { part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01', approver: { accountId: 'appr', name: 'faked' } }, ...ctx('1') });
  assert.equal(out.ok, true);
  assert.equal(store.get('dev:1').approver.name, 'Approver Name');
  userLookupFail = 'missing';
  const bad = await R.saveDeviation({ payload: { part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01', approver: { accountId: 'missing', name: 'x' } }, ...ctx('1') });
  assert.equal(bad.error, 'Choose an approver who can be found in Jira');
});

test('fault 4: checkRelease fails when deviation issue cannot be viewed', async () => {
  reset();
  issues['1'].hidden = true;
  const out = await app.checkRelease({ issueKey: 'P-2' }, {});
  assert.equal(out.allowed, false);
  assert.equal(out.code, 'DEVIATION_MISSING');
});

test('fault 5: getPanel hides deviation data when deviation issue is restricted', async () => {
  reset();
  issues['1'].hidden = true;
  const out = await R.getPanel(ctx('2'));
  assert.equal(out.role, 'change');
  assert.equal(out.restricted, true);
  assert.equal(out.dev, null);
  assert.equal(out.usage, null);
  assert.equal(out.evaluation, null);
  assert.deepEqual(out.changes, []);
  assert.equal(out.canEdit, true);
});

test('fault 6: validate and checkRelease block deleted deviation issue', async () => {
  reset();
  issues['1'].hideFromBulkfetch = true;
  const v = await val();
  assert.equal(v.result, false);
  assert.equal(v.errorMessage, 'The deviation issue P-1 was deleted or cannot be read, so this release was blocked.');
  assert.equal(store.get('gate:P').code, 'DEVIATION_MISSING');
  reset();
  issues['1'].hideFromBulkfetch = true;
  const c = await app.checkRelease({ issueKey: 'P-2' }, {});
  assert.equal(c.allowed, false);
  assert.equal(c.code, 'DEVIATION_MISSING');
  assert.equal(c.message, 'The deviation issue P-1 was deleted or cannot be read, so this release was blocked.');
});

test('fault 7: listDeviations rethrows non-view Jira errors', async () => {
  reset();
  fail = { '1': 500 };
  const out = await R.listDeviations({});
  assert.equal(out.error, 'Failed to fetch issue (500)');
});

test('fault 8: getPanel and listDeviations expose only gate.at', async () => {
  reset();
  store.set('gate:P', { at: '2026-01-01T00:00:00.000Z', issueKey: 'SECRET-1', allowed: true, code: 'OK' });
  const panel = await R.getPanel(ctx('2'));
  assert.deepEqual(panel.gate, { at: '2026-01-01T00:00:00.000Z' });
  const list = await R.listDeviations({});
  assert.deepEqual(list.deviations[0].gate, { at: '2026-01-01T00:00:00.000Z' });
});

test('fault 9: OVER_LIMIT message never shows a negative number', () => {
  const msg = rules.evaluate({ dev: { issueKey: 'P-1', maxUnits: 10, expiresOn: '2099-01-01', signed: { name: 'Sam' }, changes: [{ issueId: '2', units: 20 }, { issueId: '3', units: 15 }] }, changeId: '2', statuses: { '3': { done: true } }, today: '2026-01-01' }).message;
  assert.match(msg, /only 0 are left/);
  assert.doesNotMatch(msg, / -\d/);
});

test('fault 10: fetchIssue rejects missing or blank key', async () => {
  await assert.rejects(() => jira.fetchIssue(''), /An issue key is required, for example ABC-123/);
  await assert.rejects(() => jira.fetchIssue('   '), /An issue key is required, for example ABC-123/);
  await assert.rejects(() => jira.fetchIssue(null), /An issue key is required, for example ABC-123/);
});

test('fault 11: canEditIssue throws on Jira failure', async () => {
  reset();
  permFail = true;
  await assert.rejects(() => jira.canEditIssue('1'), /Failed to check edit permission \(500\)/);
});

test('fault 12: fetchChangeDetails rethrows non-view errors', async () => {
  reset();
  fail = { '2': 500 };
  await assert.rejects(() => jira.fetchChangeDetails([{ issueId: '2', issueKey: 'P-2', units: 100 }], {}), /Failed to fetch issue \(500\)/);
});

test('fault 13: listCreateProjects pages through all results', async () => {
  reset();
  projectPages = (start) => {
    if (start === 0) return { values: [{ id: '1', key: 'A', name: 'A' }], isLast: false };
    if (start === 1) return { values: [{ id: '2', key: 'B', name: 'B' }], isLast: true };
    return { values: [], isLast: true };
  };
  const projects = await jira.listCreateProjects();
  assert.deepEqual(projects, [{ id: '1', key: 'A', name: 'A' }, { id: '2', key: 'B', name: 'B' }]);
});

test('validate blocks when a Jira call throws', async () => {
  reset();
  fail = { bulkfetch: 500 };
  const out = await val();
  assert.equal(out.result, false);
  assert.match(out.errorMessage, /could not verify/);
});

test('validate allows an unlinked issue', async () => {
  reset();
  store.delete('change:2');
  const out = await val();
  assert.deepEqual(out, { result: true });
});

test('only the approver can sign', async () => {
  reset({ signed: null });
  const out = await R.signDeviation({ payload: { part: 'bolt', maxUnits: 500, expiresOn: '2099-01-01' }, ...ctx('1', 'someone-else') });
  assert.equal(out.error, 'Only the designated approver can sign this deviation');
});
