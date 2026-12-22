import api, { route } from '@forge/api';

// No kinds filter: the service fails on it intermittently ("In evaluation not implemented yet").
const GRAPH_QUERY = `
query lineledger_relatedWork($id: ID!) {
  jiraWorkItemHierarchy(id: $id) {
    edges {
      node {
        ... on JiraWorkItem {
          id
          key
          summary
          status { name }
          assignee { name }
        }
      }
    }
  }
}
`;

export async function fetchIssue(issueIdOrKey) {
  if (!issueIdOrKey || (typeof issueIdOrKey === 'string' && !issueIdOrKey.trim())) {
    throw new Error('An issue key is required, for example ABC-123');
  }
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,status,assignee,project`);
  if (res.status === 404 || res.status === 403) {
    throw new Error('You cannot view this issue');
  }
  if (!res.ok) {
    throw new Error(`Failed to fetch issue (${res.status})`);
  }
  const data = await res.json();
  return {
    id: data.id,
    key: data.key,
    projectKey: data.fields?.project?.key || data.key.split('-')[0],
    projectId: data.fields?.project?.id || null,
    summary: data.fields?.summary || '',
    assignee: data.fields?.assignee?.displayName || null,
    done: data.fields?.status?.statusCategory?.key === 'done',
  };
}

export async function canEditIssue(issueId) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=EDIT_ISSUES`);
  if (!res.ok) throw new Error(`Failed to check edit permission (${res.status})`);
  const data = await res.json();
  return Boolean(data?.permissions?.EDIT_ISSUES?.havePermission);
}

export async function requireEdit(issueId) {
  const ok = await canEditIssue(issueId);
  if (!ok) throw new Error('You do not have permission to edit this issue');
}

export async function getMyself() {
  const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
  if (!res.ok) throw new Error(`Failed to fetch current user (${res.status})`);
  const data = await res.json();
  return { accountId: data.accountId, name: data.displayName || data.accountId };
}

export async function getUserName(accountId) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/user?accountId=${accountId}`);
  if (!res.ok) throw new Error('Choose an approver who can be found in Jira');
  const data = await res.json();
  return data.displayName || accountId;
}

export async function fetchStatuses(issueIds) {
  const unique = [...new Set(issueIds.filter(Boolean))];
  const statuses = {};
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/bulkfetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ issueIdsOrKeys: chunk, fields: ['status'] }),
    });
    if (!res.ok) {
      throw new Error(`bulkfetch failed (${res.status})`);
    }
    const data = await res.json();
    for (const issue of data.issues || []) {
      statuses[issue.id] = {
        done: issue.fields?.status?.statusCategory?.key === 'done',
      };
    }
  }
  return statuses;
}

export async function fetchChangeDetails(changes, statuses) {
  return Promise.all(
    changes.map(async (c) => {
      const doneFromApp = statuses[c.issueId]?.done;
      try {
        const issue = await fetchIssue(c.issueId);
        return {
          issueId: c.issueId,
          issueKey: c.issueKey,
          units: c.units,
          done: doneFromApp ?? issue.done,
          summary: issue.summary,
          assignee: issue.assignee,
          restricted: false,
        };
      } catch (err) {
        if (err?.message !== 'You cannot view this issue') throw err;
        return {
          issueId: c.issueId,
          issueKey: null,
          units: c.units,
          done: doneFromApp ?? true,
          summary: null,
          assignee: null,
          restricted: true,
        };
      }
    })
  );
}

export async function listCreateProjects() {
  const projects = [];
  let startAt = 0;
  while (true) {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/search?action=create&maxResults=50&startAt=${startAt}`);
    if (!res.ok) throw new Error(`Failed to list projects (${res.status})`);
    const data = await res.json();
    const values = data.values || [];
    projects.push(...values.map((p) => ({ id: p.id, key: p.key, name: p.name })));
    if (data.isLast || values.length === 0) break;
    startAt += values.length;
  }
  return projects;
}

// Prefer Task; otherwise a standard type, so samples are not created as epics.
function pickType(types) {
  const usable = types.filter((t) => !t.subtask);
  return usable.find((t) => t.name === 'Task') || usable.find((t) => t.hierarchyLevel === 0) || usable[0];
}

export async function getFirstNonSubtaskTypeId(projectIdOrKey) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/createmeta/${projectIdOrKey}/issuetypes`);
  if (res.ok) {
    const data = await res.json();
    const list = data.issueTypes || data.values || [];
    const found = pickType(list);
    if (found) return found.id;
  }
  const projRes = await api.asUser().requestJira(route`/rest/api/3/project/${projectIdOrKey}`);
  if (!projRes.ok) throw new Error(`Failed to load project issue types (${projRes.status})`);
  const proj = await projRes.json();
  const found = pickType(proj.issueTypes || []);
  if (!found) throw new Error('No non-subtask issue type found in project');
  return found.id;
}

export async function createIssue({ projectId, projectKey, issueTypeId, summary, labels, description }) {
  const fields = {
    project: projectId ? { id: projectId } : { key: projectKey },
    issuetype: { id: issueTypeId },
    summary,
  };
  if (labels) fields.labels = labels;
  if (description) fields.description = description;

  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create issue (${res.status}): ${text}`);
  }
  return res.json();
}

export async function tryLinkIssues(typeName, outwardKey, inwardKey) {
  try {
    await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        type: { name: typeName },
        outwardIssue: { key: outwardKey },
        inwardIssue: { key: inwardKey },
      }),
    });
  } catch {
    // Link failures are ignored by spec.
  }
}

export async function tryMoveToDone(issueId, issueKey) {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueId}/transitions`);
    if (!res.ok) return `Could not read transitions for ${issueKey}.`;
    const data = await res.json();
    const doneTransition = (data.transitions || []).find(
      (t) => t.to?.statusCategory?.key === 'done'
    );
    if (!doneTransition) {
      return `No direct Done transition available for ${issueKey}; move it manually.`;
    }
    const postRes = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueId}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ transition: { id: doneTransition.id } }),
      });
    if (!postRes.ok) return `Could not transition ${issueKey} to Done.`;
    return null;
  } catch {
    return `Could not transition ${issueKey} to Done.`;
  }
}

const GRAPH_ERR = 'Teamwork Graph could not be read just now. The release check does not depend on it.';

function mapHierarchy(edges, relation) {
  return (edges || [])
    .map((e) => e?.node)
    .filter((n) => n && (n.key || n.id))
    .map((n) => ({
      key: n.key || n.id,
      summary: n.summary || '',
      status: n.status?.name || null,
      owner: n.assignee?.name || null,
      relation,
    }));
}

export async function graphContext(cloudId, issueId) {
  if (!cloudId) {
    return {
      items: [],
      warning:
        'No related work returned. Either none exists, or an administrator has not enabled Teamwork Graph access.',
    };
  }
  try {
    const res = await api.asUser().requestTeamworkGraph(GRAPH_QUERY, {
      id: `ari:cloud:jira:${cloudId}:issue/${issueId}`,
    });
    const body = await res.json();
    if (!res.ok || body.errors?.length) {
      throw new Error(`${res.status} ${JSON.stringify(body.errors)}`);
    }
    const items = mapHierarchy(body.data?.jiraWorkItemHierarchy?.edges, 'Related');
    if (items.length === 0) {
      return {
        items: [],
        warning:
          'No related work returned. Either none exists, or an administrator has not enabled Teamwork Graph access.',
      };
    }
    return { items, warning: null };
  } catch (err) {
    console.error('Teamwork Graph exception:', err);
    return { items: [], warning: GRAPH_ERR };
  }
}
