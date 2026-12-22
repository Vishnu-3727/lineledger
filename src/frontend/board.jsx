import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Link,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  Box
} from '@forge/react';
import { invoke } from '@forge/bridge';

async function call(name, payload) {
  const res = await invoke(name, payload);
  if (res && res.error) {
    throw new Error(res.error);
  }
  return res;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(dateStr) {
  if (!dateStr) {
    return 'No expiry date';
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return String(dateStr);
  }
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function formatTime(at) {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) {
    return String(at);
  }
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${date}, ${time}`;
}

function personName(person) {
  if (!person) {
    return 'Unknown';
  }
  return typeof person === 'string' ? person : person.name || person.accountId || 'Unknown';
}

function normalize(dev, index) {
  const usage = dev.usage || {};
  const used = usage.used ?? 0;
  const maxUnits = dev.maxUnits ?? 0;
  const remaining = usage.remaining ?? Math.max(0, maxUnits - used);
  return {
    key: dev.issueId || String(index),
    issueKey: dev.issueKey || '',
    part: dev.part || '',
    maxUnits,
    used,
    remaining,
    left: Math.max(0, remaining),
    over: remaining < 0 ? -remaining : 0,
    expiresOn: dev.expiresOn || '',
    approver: dev.approver || null,
    signed: dev.signed || null,
    gate: dev.gate || null
  };
}

function DeviationTable({ items }) {
  const sorted = items.map(normalize).sort((a, b) => a.remaining - b.remaining || a.issueKey.localeCompare(b.issueKey));
  if (sorted.length === 0) {
    return (
      <EmptyState
        header="No deviations yet"
        description="Set up a deviation on a Jira issue, or load sample data in a project below."
      />
    );
  }
  const rows = sorted.map((d) => {
    const value = d.maxUnits > 0 ? Math.min(1, Math.max(0, d.used / d.maxUnits)) : 0;
    return {
      key: d.key,
      cells: [
        {
          key: 'deviation',
          content: (
            <Stack space="space.050">
              <Text>{d.issueKey ? <Link href={`/browse/${d.issueKey}`}>{d.issueKey}</Link> : 'No issue key'}</Text>
              <Text>{d.part}</Text>
            </Stack>
          )
        },
        {
          key: 'units',
          content: (
            <Stack space="space.050">
              <Text>{d.used} of {d.maxUnits} units used</Text>
              <ProgressBar value={value} ariaLabel={`Units used on ${d.issueKey || 'deviation'}`} />
            </Stack>
          )
        },
        {
          key: 'left',
          content: d.over > 0
            ? <Text><Strong>{d.left}</Strong> left, {d.over} over the limit</Text>
            : <Text><Strong>{d.left}</Strong> left</Text>
        },
        { key: 'expires', content: formatDate(d.expiresOn) },
        { key: 'approver', content: personName(d.approver) },
        {
          key: 'signoff',
          content: (
            <Lozenge appearance={d.signed ? 'success' : 'warning'}>
              {d.signed ? 'Signed' : 'Not signed'}
            </Lozenge>
          )
        },
        {
          key: 'gate',
          content: d.gate?.at ? `Last ran ${formatTime(d.gate.at)}` : 'Never run'
        }
      ]
    };
  });
  return (
    <Stack space="space.100">
      <Heading size="small">Deviations</Heading>
      <Text size="small" color="color.text.subtle">Sorted by fewest units left first.</Text>
      <DynamicTable
        label="Deviations by units left"
        head={{ cells: [
          { key: 'deviation', content: 'Deviation' },
          { key: 'units', content: 'Units used' },
          { key: 'left', content: 'Units left' },
          { key: 'expires', content: 'Expires' },
          { key: 'approver', content: 'Approver' },
          { key: 'signoff', content: 'Sign-off' },
          { key: 'gate', content: 'Release gate' }
        ] }}
        rows={rows}
      />
    </Stack>
  );
}

function SampleData({ projects, result, onResult, onLoaded }) {
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const timerRef = useRef(null);
  const mountedRef = useRef(true);
  const options = (projects || []).map((p) => ({ label: `${p.key} - ${p.name}`, value: p.id }));
  const warnings = result?.warnings || [];

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const load = async () => {
    setBusy(true);
    setError(null);
    onResult(null);
    try {
      const res = await call('loadSample', { projectId: project.value });
      onResult(res || {});
      if (mountedRef.current) {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
        }
        timerRef.current = setTimeout(onLoaded, 2000);
      }
    } catch (e) {
      setError(e.message || 'Could not load sample data.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.100">
      <Heading size="small">Load sample data</Heading>
      <Text>Creates one deviation and three linked changes in a project.</Text>
      {options.length === 0 ? (
        <HelperMessage>No projects are available for sample data.</HelperMessage>
      ) : (
        <Stack space="space.100">
          <Box padding="space.100">
            <Stack space="space.100">
              <Label labelFor="sample-project">Project</Label>
              <Select
                id="sample-project"
                inputId="sample-project"
                options={options}
                value={project}
                onChange={setProject}
                placeholder="Choose a project"
              />
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </Stack>
          </Box>
          <Inline alignInline="start">
            <LoadingButton appearance="primary" isLoading={busy} isDisabled={!project} onClick={load}>
              Load sample data
            </LoadingButton>
          </Inline>
        </Stack>
      )}
      {result && (
        <SectionMessage appearance={warnings.length > 0 ? 'warning' : 'success'} title="Sample data loaded">
          <Text>Created: {(result.issues || []).join(', ') || 'no issues'}.</Text>
          {warnings.length > 0 && (
            <List type="unordered">
              {warnings.map((w, i) => <ListItem key={i}>{w}</ListItem>)}
            </List>
          )}
        </SectionMessage>
      )}
    </Stack>
  );
}

function GateSetup() {
  return (
    <Stack space="space.100">
      <Heading size="small">Set up the release gate</Heading>
      <Text>Works in company-managed projects.</Text>
      <List type="ordered">
        <ListItem>Open Space settings, then Workflows, then Edit workflow.</ListItem>
        <ListItem>Select the arrow into Done, labelled Any.</ListItem>
        <ListItem>Choose Add Rule, then LineLedger release gate, then Select, then Add.</ListItem>
        <ListItem>Choose Update workflow.</ListItem>
      </List>
      <Heading size="small">Show the panel on every issue</Heading>
      <Text>Open any issue, choose Apps below the title, then LineLedger. In the panel menu choose Show for all work items.</Text>
    </Stack>
  );
}

function App() {
  const [deviations, setDeviations] = useState(null);
  const [projects, setProjects] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sampleResult, setSampleResult] = useState(null);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((n) => n + 1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.allSettled([call('listDeviations'), call('listProjects')])
      .then(([devsRes, projsRes]) => {
        if (!active) {
          return;
        }
        if (devsRes.status === 'fulfilled') {
          setDeviations(devsRes.value?.deviations || []);
        }
        if (projsRes.status === 'fulfilled') {
          setProjects(projsRes.value?.projects || []);
        } else {
          setProjects([]);
        }
        if (devsRes.status === 'rejected') {
          setError(devsRes.reason?.message || 'Could not load LineLedger.');
        } else if (projsRes.status === 'rejected') {
          setError(projsRes.reason?.message || 'Could not load projects.');
        }
        setLoading(false);
      });
    return () => { active = false; };
  }, [reload]);

  if (loading && deviations === null) {
    return <Spinner size="large" label="Loading deviations" />;
  }
  if (error && deviations === null) {
    return (
      <EmptyState
        header="Could not load LineLedger"
        description={error}
        primaryAction={<Button onClick={refresh}>Retry</Button>}
      />
    );
  }

  const list = Array.isArray(deviations) ? deviations : [];
  const sampleSection = (
    <SampleData
      projects={Array.isArray(projects) ? projects : []}
      result={sampleResult}
      onResult={setSampleResult}
      onLoaded={refresh}
    />
  );

  return (
    <Stack space="space.300">
      {error && (
        <Inline space="space.100" alignBlock="center">
          <ErrorMessage>{error}</ErrorMessage>
          <Button onClick={refresh}>Retry</Button>
        </Inline>
      )}
      <DeviationTable items={list} />
      {list.length > 0 ? (
        <Stack space="space.300">
          <GateSetup />
          {sampleSection}
        </Stack>
      ) : (
        <Inline space="space.300" shouldWrap alignBlock="start">
          {sampleSection}
          <GateSetup />
        </Inline>
      )}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
