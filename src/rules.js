export function usage(dev, statuses) {
  const statusMap = statuses || {};
  let used = 0;
  for (const change of dev.changes || []) {
    const status = statusMap[change.issueId];
    if (!status || status.done) {
      used += change.units;
    }
  }
  return { used, remaining: dev.maxUnits - used };
}

export function evaluate({ dev, changeId: rawId, statuses, today: todayStr }) {
  // Jira sends the validator a numeric issue id; stored ids are strings.
  const changeId = String(rawId);
  const linked = (dev.changes || []).find((c) => c.issueId === changeId);
  const statusMap = statuses || {};
  let used = 0;
  for (const change of dev.changes || []) {
    if (change.issueId === changeId) continue;
    const status = statusMap[change.issueId];
    if (!status || status.done) {
      used += change.units;
    }
  }
  const remaining = dev.maxUnits - used;
  const units = linked ? linked.units : 0;

  if (!linked) {
    return {
      allowed: false,
      code: 'NOT_LINKED',
      message: `Change ${changeId} is not linked to deviation ${dev.issueKey}.`,
      used,
      remaining,
      units,
    };
  }
  if (dev.signed == null) {
    return {
      allowed: false,
      code: 'UNSIGNED',
      message: `Deviation ${dev.issueKey} has not been signed off.`,
      used,
      remaining,
      units,
    };
  }
  if (todayStr > dev.expiresOn) {
    return {
      allowed: false,
      code: 'EXPIRED',
      message: `Deviation ${dev.issueKey} expired on ${dev.expiresOn}.`,
      used,
      remaining,
      units,
    };
  }
  if (units > remaining) {
    const signerName = dev.signed?.name || 'unknown';
    return {
      allowed: false,
      code: 'OVER_LIMIT',
      message: `This change needs ${units} units, but only ${Math.max(0, remaining)} are left on ${dev.issueKey}. ${signerName} signed off the limit of ${dev.maxUnits}.`,
      used,
      remaining,
      units,
    };
  }
  return {
    allowed: true,
    code: 'OK',
    message: `This change is within the limit for deviation ${dev.issueKey}.`,
    used,
    remaining,
    units,
  };
}

export function validateUnits(n) {
  if (!Number.isInteger(n) || n < 1 || n > 1000000000) {
    return 'Units must be a whole number from 1 to 1000000000.';
  }
  return null;
}

function isRealDate(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function validateDeviation(input) {
  if (!input || typeof input !== 'object') {
    return 'Deviation details are required.';
  }
  const part = typeof input.part === 'string' ? input.part.trim() : '';
  if (part.length < 1 || part.length > 120) {
    return 'Part must be between 1 and 120 characters.';
  }
  const maxUnitsError = validateUnits(input.maxUnits);
  if (maxUnitsError) {
    return 'Max units must be a whole number from 1 to 1000000000.';
  }
  if (!isRealDate(input.expiresOn)) {
    return 'Expiry date must be a real date in YYYY-MM-DD format.';
  }
  if (!input.approver || typeof input.approver.accountId !== 'string' || !input.approver.accountId.trim()) {
    return 'Approver account ID is required.';
  }
  return null;
}

export function applyEdit(dev, patch) {
  const next = { ...dev, ...patch };
  if (patch.approver !== undefined) {
    next.approver = { ...dev.approver, ...patch.approver };
  }

  const partChanged = patch.part !== undefined && patch.part !== dev.part;
  const maxUnitsChanged = patch.maxUnits !== undefined && patch.maxUnits !== dev.maxUnits;
  const expiresOnChanged = patch.expiresOn !== undefined && patch.expiresOn !== dev.expiresOn;
  const approverChanged =
    patch.approver !== undefined &&
    patch.approver.accountId !== undefined &&
    patch.approver.accountId !== dev.approver?.accountId;

  if (partChanged || maxUnitsChanged || expiresOnChanged || approverChanged) {
    next.signed = null;
  }
  return next;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}
