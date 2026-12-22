import { kvs, WhereConditions } from '@forge/kvs';

export async function getDev(issueId) {
  return kvs.get(`dev:${issueId}`);
}

export async function setDev(dev) {
  await kvs.set(`dev:${dev.issueId}`, dev);
}

export async function getChange(issueId) {
  return kvs.get(`change:${issueId}`);
}

export async function getGate(projectKey) {
  return kvs.get(`gate:${projectKey}`);
}

export async function setGate(projectKey, gate) {
  await kvs.set(`gate:${projectKey}`, gate);
}

export async function saveChangeLink(dev, changeId, devId) {
  // Two simultaneous edits or releases are last-write-wins, fixed later by Forge SQL.
  await kvs
    .transact()
    .set(`dev:${dev.issueId}`, dev)
    .set(`change:${changeId}`, { devId })
    .execute();
}

export async function removeChangeLink(dev, changeId) {
  // Two simultaneous edits or releases are last-write-wins, fixed later by Forge SQL.
  let tx = kvs.transact();
  if (dev) tx = tx.set(`dev:${dev.issueId}`, dev);
  await tx.delete(`change:${changeId}`).execute();
}

export async function saveSampleDev(dev, changeIds) {
  // Two simultaneous edits or releases are last-write-wins, fixed later by Forge SQL.
  let tx = kvs.transact().set(`dev:${dev.issueId}`, dev);
  for (const id of changeIds) {
    tx = tx.set(`change:${id}`, { devId: dev.issueId });
  }
  await tx.execute();
}

export async function listAllDevs() {
  const devs = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('dev:')).limit(100);
    if (cursor) q = q.cursor(cursor);
    const res = await q.getMany();
    for (const item of res.results || []) {
      if (item?.value) devs.push(item.value);
    }
    cursor = res.nextCursor;
  } while (cursor);
  return devs;
}
