import Resolver from '@forge/resolver';
import {
  usage,
  evaluate,
  validateDeviation,
  validateUnits,
  applyEdit,
  today,
} from './rules.js';
import {
  getDev,
  setDev,
  getChange,
  getGate,
  setGate,
  saveChangeLink,
  removeChangeLink,
  saveSampleDev,
  listAllDevs,
} from './store.js';
import {
  fetchIssue,
  canEditIssue,
  requireEdit,
  getMyself,
  getUserName,
  fetchStatuses,
  fetchChangeDetails,
  listCreateProjects,
  getFirstNonSubtaskTypeId,
  createIssue,
  tryLinkIssues,
  tryMoveToDone,
  graphContext,
} from './jira.js';

function getAccountId(context) {
  return context?.principal?.accountId || context?.accountId || null;
}

function safe(fn) {
  return async (req) => {
    try {
      return await fn(req);
    } catch (err) {
      return { error: err?.message || 'Unexpected error' };
    }
  };
}

function addDaysUtc(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function stripChanges(dev) {
  if (!dev) return null;
  const { changes: _changes, ...rest } = dev;
  return rest;
}

async function recordGate(issue, allowed, code) {
  const projectKey = issue.key.split('-')[0];
  try {
    await setGate(projectKey, {
      at: new Date().toISOString(),
      issueKey: issue.key,
      allowed,
      code,
    });
  } catch {
    // Failure to record gate must not alter the validator result.
  }
}

async function resolveDeviationForIssue(issueId) {
  const direct = await getDev(issueId);
  if (direct) return direct;
  const link = await getChange(issueId);
  if (!link) return null;
  return (await getDev(link.devId)) || null;
}

async function createExtensionIssue({ dev, extraUnits, reason }) {
  const err = validateUnits(extraUnits);
  if (err) throw new Error(err);
  const n = Number(extraUnits);
  const cleanReason = String(reason || '').trim() || 'No reason provided.';

  const devIssue = await fetchIssue(dev.issueId);
  const statuses = await fetchStatuses(dev.changes.map((c) => c.issueId));
  const usageInfo = usage(dev, statuses);
  const issueTypeId = await getFirstNonSubtaskTypeId(devIssue.projectKey);

  const lines = [
    `Part: ${dev.part}`,
    `Current limit: ${dev.maxUnits} units (expires ${dev.expiresOn})`,
    `Current usage: ${usageInfo.used} used, ${usageInfo.remaining} remaining`,
    `Requested increase: +${n} units (new total ${dev.maxUnits + n})`,
    `Reason: ${cleanReason}`,
    'Note: A human approver must review and update the deviation; this request changes no limit.',
  ];
  const description = {
    type: 'doc',
    version: 1,
    content: lines.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };

  const created = await createIssue({
    projectKey: devIssue.projectKey,
    issueTypeId,
    summary: `Extension request: ${dev.issueKey} +${n} units`,
    description,
  });
  await tryLinkIssues('Relates', dev.issueKey, created.key);
  return created.key;
}

const r = new Resolver();

r.define(
  'getPanel',
  safe(async ({ context }) => {
    const issueId = context?.extension?.issue?.id;
    const accountId = getAccountId(context);
    const issue = await fetchIssue(issueId);
    const canEdit = await canEditIssue(issue.id);

    let role = 'none';
    let dev = await getDev(issue.id);
    if (dev) {
      role = 'deviation';
    } else {
      const link = await getChange(issue.id);
      if (link) {
        dev = (await getDev(link.devId)) || null;
        if (dev) {
          role = 'change';
          try {
            await fetchIssue(dev.issueId);
          } catch (err) {
            if (err?.message === 'You cannot view this issue') {
              const gate = (await getGate(issue.projectKey)) ?? null;
              const graph = await graphContext(context?.cloudId, issue.id);
              return {
                issue: { id: issue.id, key: issue.key, projectKey: issue.projectKey, done: issue.done },
                me: accountId,
                canEdit,
                role: 'change',
                restricted: true,
                dev: null,
                usage: null,
                evaluation: null,
                changes: [],
                gate: gate ? { at: gate.at } : null,
                context: graph,
              };
            }
            throw err;
          }
        }
      }
    }

    let usageInfo = null;
    let evaluation = null;
    let changes = [];
    if (dev) {
      const statuses = await fetchStatuses(dev.changes.map((c) => c.issueId));
      usageInfo = usage(dev, statuses);
      if (role === 'change') {
        evaluation = evaluate({ dev, changeId: issue.id, statuses, today: today() });
      }
      changes = await fetchChangeDetails(dev.changes, statuses);
    }

    const gate = (await getGate(issue.projectKey)) ?? null;
    const graph = await graphContext(context?.cloudId, issue.id);

    return {
      issue: { id: issue.id, key: issue.key, projectKey: issue.projectKey, done: issue.done },
      me: accountId,
      canEdit,
      role,
      restricted: false,
      dev: stripChanges(dev),
      usage: usageInfo,
      evaluation,
      changes,
      gate: gate ? { at: gate.at } : null,
      context: graph,
    };
  })
);

r.define(
  'saveDeviation',
  safe(async ({ payload, context }) => {
    const issueId = context?.extension?.issue?.id;
    const accountId = getAccountId(context);
    const issue = await fetchIssue(issueId);
    await requireEdit(issue.id);

    if (await getChange(issue.id)) {
      return { error: 'This issue is already linked as a change to a deviation' };
    }

    const validationError = validateDeviation(payload);
    if (validationError) return { error: validationError };

    const existing = await getDev(issue.id);
    const approver = {
      accountId: payload.approver.accountId.trim(),
      name: await getUserName(payload.approver.accountId.trim()),
    };
    const patch = {
      part: payload.part.trim(),
      maxUnits: Number(payload.maxUnits),
      expiresOn: payload.expiresOn,
      approver,
    };

    let nextDev;
    if (existing) {
      const changed =
        patch.part !== existing.part ||
        patch.maxUnits !== existing.maxUnits ||
        patch.expiresOn !== existing.expiresOn ||
        patch.approver.accountId !== existing.approver?.accountId;
      if (changed) {
        const me = await getMyself();
        const editedBy = { accountId: accountId || me.accountId, name: me.name };
        nextDev = { ...applyEdit(existing, patch), editedBy };
      } else {
        nextDev = { ...applyEdit(existing, patch), editedBy: existing.editedBy };
      }
    } else {
      const me = await getMyself();
      const editedBy = { accountId: accountId || me.accountId, name: me.name };
      nextDev = {
        issueId: issue.id,
        issueKey: issue.key,
        ...patch,
        editedBy,
        signed: null,
        changes: [],
      };
    }

    await setDev(nextDev);
    return { ok: true };
  })
);

r.define(
  'signDeviation',
  safe(async ({ payload, context }) => {
    const issueId = context?.extension?.issue?.id;
    const accountId = getAccountId(context);
    const issue = await fetchIssue(issueId);
    await requireEdit(issue.id);

    const dev = await getDev(issue.id);
    if (!dev) return { error: 'No deviation found on this issue' };
    if (!accountId || accountId !== dev.approver?.accountId) {
      return { error: 'Only the designated approver can sign this deviation' };
    }
    if (
      !payload ||
      payload.part !== dev.part ||
      payload.maxUnits !== dev.maxUnits ||
      payload.expiresOn !== dev.expiresOn
    ) {
      return {
        error: 'This deviation changed after you opened it. Check the new values, then sign off again.',
      };
    }

    const me = await getMyself();
    const nextDev = {
      ...dev,
      signed: { accountId, name: me.name, at: new Date().toISOString() },
    };
    await setDev(nextDev);
    return { ok: true };
  })
);

r.define(
  'linkChange',
  safe(async ({ payload, context }) => {
    const issueId = context?.extension?.issue?.id;
    const changeIssue = await fetchIssue(issueId);
    await requireEdit(changeIssue.id);

    if (await getDev(changeIssue.id)) {
      return { error: 'This issue is already a deviation' };
    }
    if (changeIssue.done) {
      return { error: 'Cannot link a change that is already done' };
    }

    const unitsError = validateUnits(payload?.units);
    if (unitsError) return { error: unitsError };

    const devIssue = await fetchIssue(payload?.deviationKey);
    const dev = await getDev(devIssue.id);
    if (!dev) return { error: 'Target issue is not a deviation' };

    const existingLink = await getChange(changeIssue.id);
    if (existingLink && existingLink.devId !== dev.issueId) {
      return { error: 'This issue is already linked to another deviation' };
    }

    const units = Number(payload.units);
    const idx = dev.changes.findIndex((c) => c.issueId === changeIssue.id);
    const nextChanges =
      idx >= 0
        ? dev.changes.map((c, i) =>
            i === idx ? { issueId: changeIssue.id, issueKey: changeIssue.key, units } : c
          )
        : [...dev.changes, { issueId: changeIssue.id, issueKey: changeIssue.key, units }];

    const nextDev = { ...dev, changes: nextChanges };
    await saveChangeLink(nextDev, changeIssue.id, dev.issueId);
    return { ok: true };
  })
);

r.define(
  'unlinkChange',
  safe(async ({ context }) => {
    const issueId = context?.extension?.issue?.id;
    const changeIssue = await fetchIssue(issueId);
    await requireEdit(changeIssue.id);

    if (changeIssue.done) {
      return { error: 'Cannot unlink a change that is already done' };
    }

    const link = await getChange(changeIssue.id);
    if (!link) return { error: 'This issue is not linked to a deviation' };

    const dev = await getDev(link.devId);
    const nextDev = dev
      ? { ...dev, changes: dev.changes.filter((c) => c.issueId !== changeIssue.id) }
      : null;

    await removeChangeLink(nextDev, changeIssue.id);
    return { ok: true };
  })
);

r.define(
  'listDeviations',
  safe(async () => {
    const allDevs = await listAllDevs();
    const checks = await Promise.all(
      allDevs.map(async (dev) => {
        try {
          const issue = await fetchIssue(dev.issueId);
          return { dev, projectKey: issue.projectKey };
        } catch (err) {
          if (err?.message === 'You cannot view this issue') return null;
          throw err;
        }
      })
    );
    const viewable = checks.filter(Boolean);

    const allChangeIds = viewable.flatMap((v) => v.dev.changes.map((c) => c.issueId));
    const statuses = await fetchStatuses(allChangeIds);
    const gateCache = {};

    const deviations = [];
    for (const { dev, projectKey } of viewable) {
      if (!(projectKey in gateCache)) {
        gateCache[projectKey] = (await getGate(projectKey)) ?? null;
      }
      deviations.push({
        ...stripChanges(dev),
        projectKey,
        usage: usage(dev, statuses),
        gate: gateCache[projectKey] ? { at: gateCache[projectKey].at } : null,
      });
    }

    return { deviations };
  })
);

r.define(
  'listProjects',
  safe(async () => {
    const projects = await listCreateProjects();
    return { projects };
  })
);

r.define(
  'loadSample',
  safe(async ({ payload, context }) => {
    const projectId = payload?.projectId;
    if (!projectId) return { error: 'projectId is required' };

    const accountId = getAccountId(context);
    const me = await getMyself();
    const actor = { accountId: accountId || me.accountId, name: me.name };
    const issueTypeId = await getFirstNonSubtaskTypeId(projectId);
    const labels = ['lineledger-sample'];

    const devIssue = await createIssue({
      projectId,
      issueTypeId,
      summary: 'DEV: Substitute bolt M8 grade 10.9 for 8.8',
      labels,
    });
    const chA = await createIssue({ projectId, issueTypeId, summary: 'Pump line A build', labels });
    const chB = await createIssue({ projectId, issueTypeId, summary: 'Pump line B build', labels });
    const chC = await createIssue({ projectId, issueTypeId, summary: 'Pump line C build', labels });

    const dev = {
      issueId: devIssue.id,
      issueKey: devIssue.key,
      part: 'Bolt M8 x 30, grade 10.9',
      maxUnits: 500,
      expiresOn: addDaysUtc(today(), 24),
      approver: actor,
      editedBy: actor,
      signed: { ...actor, at: new Date().toISOString() },
      changes: [
        { issueId: chA.id, issueKey: chA.key, units: 200 },
        { issueId: chB.id, issueKey: chB.key, units: 200 },
        { issueId: chC.id, issueKey: chC.key, units: 150 },
      ],
    };

    await saveSampleDev(dev, [chA.id, chB.id, chC.id]);
    await tryLinkIssues('Blocks', chC.key, devIssue.key) /* outward, inward: Jira reads this as deviation blocks change C */;

    const warnings = [];
    for (const ch of [chA, chB]) {
      const w = await tryMoveToDone(ch.id, ch.key);
      if (w) warnings.push(w);
    }

    return { issues: [devIssue.key, chA.key, chB.key, chC.key], warnings };
  })
);

r.define(
  'draftExtensionFromPanel',
  safe(async ({ payload, context }) => {
    const issueId = context?.extension?.issue?.id;
    await fetchIssue(issueId);
    const dev = await resolveDeviationForIssue(issueId);
    if (!dev) return { error: 'No deviation found for this issue' };
    const issueKey = await createExtensionIssue({
      dev,
      extraUnits: Number(payload?.extraUnits),
      reason: payload?.reason,
    });
    return { issueKey };
  })
);

export const resolver = r.getDefinitions();

export async function validate(payload) {
  try {
    const issue = payload?.issue;
    const link = await getChange(issue.id);
    if (!link) {
      await recordGate(issue, true, 'NO_DEVIATION');
      return { result: true };
    }

    const dev = await getDev(link.devId);
    if (!dev) {
      await recordGate(issue, false, 'MISSING_RECORD');
      return { result: false, errorMessage: 'Linked deviation record could not be found.' };
    }

    const statusIds = [dev.issueId, ...dev.changes.map((c) => c.issueId)];
    const statuses = await fetchStatuses(statusIds);
    if (!Object.prototype.hasOwnProperty.call(statuses, dev.issueId)) {
      await recordGate(issue, false, 'DEVIATION_MISSING');
      return {
        result: false,
        errorMessage: `The deviation issue ${dev.issueKey} was deleted or cannot be read, so this release was blocked.`,
      };
    }
    const ev = evaluate({ dev, changeId: issue.id, statuses, today: today() });

    await recordGate(issue, ev.allowed, ev.code);

    return ev.allowed ? { result: true } : { result: false, errorMessage: ev.message };
  } catch {
    return {
      result: false,
      errorMessage: 'LineLedger could not verify this release, so it was blocked. Try again.',
    };
  }
}

export async function getDeviationStatus(payload, context) {
  try {
    const issue = await fetchIssue(payload?.issueKey);
    const dev = await resolveDeviationForIssue(issue.id);
    if (!dev) return { error: 'No deviation found for this issue' };
    if (dev.issueId !== issue.id) {
      await fetchIssue(dev.issueId);
    }

    const statuses = await fetchStatuses(dev.changes.map((c) => c.issueId));
    const usageInfo = usage(dev, statuses);
    const changes = await fetchChangeDetails(dev.changes, statuses);
    const cloudId = context?.cloudId || payload?.context?.cloudId;
    const relatedWork = await graphContext(cloudId, issue.id);

    return {
      issueKey: dev.issueKey,
      part: dev.part,
      limit: dev.maxUnits,
      usage: usageInfo,
      expiry: dev.expiresOn,
      approver: dev.approver,
      signer: dev.signed,
      changes,
      relatedWork,
    };
  } catch (err) {
    return { error: err?.message || 'Unexpected error' };
  }
}

export async function checkRelease(payload, context) {
  try {
    const issue = await fetchIssue(payload?.issueKey);
    const link = await getChange(issue.id);
    if (!link) return { error: 'This issue is not linked to a deviation' };

    const dev = await getDev(link.devId);
    if (!dev) return { error: 'Linked deviation record could not be found.' };

    try {
      await fetchIssue(dev.issueId);
    } catch (err) {
      if (err?.message === 'You cannot view this issue') {
        return {
          allowed: false,
          code: 'DEVIATION_MISSING',
          message: `The deviation issue ${dev.issueKey} was deleted or cannot be read, so this release was blocked.`,
        };
      }
      throw err;
    }
    const statusIds = [dev.issueId, ...dev.changes.map((c) => c.issueId)];
    const statuses = await fetchStatuses(statusIds);
    if (!Object.prototype.hasOwnProperty.call(statuses, dev.issueId)) {
      return {
        allowed: false,
        code: 'DEVIATION_MISSING',
        message: `The deviation issue ${dev.issueKey} was deleted or cannot be read, so this release was blocked.`,
      };
    }
    const ev = evaluate({ dev, changeId: issue.id, statuses, today: today() });
    const cloudId = context?.cloudId || payload?.context?.cloudId;
    const relatedWork = await graphContext(cloudId, issue.id);

    return {
      issueKey: issue.key,
      deviationKey: dev.issueKey,
      ...ev,
      relatedWork,
    };
  } catch (err) {
    return { error: err?.message || 'Unexpected error' };
  }
}

export async function draftExtension(payload) {
  try {
    const issue = await fetchIssue(payload?.issueKey);
    const dev = await resolveDeviationForIssue(issue.id);
    if (!dev) return { error: 'No deviation found for this issue' };

    const issueKey = await createExtensionIssue({
      dev,
      extraUnits: Number(payload?.extraUnits),
      reason: payload?.reason,
    });
    return { issueKey };
  } catch (err) {
    return { error: err?.message || 'Unexpected error' };
  }
}
