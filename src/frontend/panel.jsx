import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Form,
  FormFooter,
  Label,
  HelperMessage,
  ErrorMessage,
  useForm,
  Textfield,
  TextArea,
  Button,
  LoadingButton,
  DatePicker,
  UserPicker,
  DynamicTable,
  SectionMessage,
  Lozenge,
  ProgressBar,
  Box,
  Inline,
  Stack,
  Heading,
  Text,
  Strong,
  Spinner,
  EmptyState,
  Link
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
    return 'No date';
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return String(dateStr);
  }
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function formatTime(at) {
  if (!at) {
    return null;
  }
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) {
    return String(at);
  }
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${date}, ${time}`;
}

function personName(person, empty = 'Unknown') {
  if (!person) {
    return empty;
  }
  return typeof person === 'string' ? person : person.name || person.accountId || empty;
}

function wholeUnits(value) {
  const text = String(value).trim();
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 1000000000;
}

function GateLine({ gate }) {
  if (!gate || !gate.at) {
    return (
      <SectionMessage appearance="warning" title="Not protected yet: the release gate has never run in this project">
        <Text>A Jira admin must add the LineLedger release gate rule to the arrow into Done. Steps are on the LineLedger board under Apps.</Text>
      </SectionMessage>
    );
  }
  return (
    <Text size="small" color="color.text.subtle">Release gate last ran {formatTime(gate.at)}.</Text>
  );
}

function DeviationBlock({ dev, usage, changeUnits }) {
  const used = usage?.used ?? 0;
  const remaining = usage?.remaining ?? Math.max(0, dev.maxUnits - used);
  const left = Math.max(0, remaining);
  const over = remaining < 0 ? -remaining : 0;
  const value = dev.maxUnits > 0 ? Math.min(1, Math.max(0, used / dev.maxUnits)) : 0;
  return (
    <Stack space="space.075">
      <Text>{dev.issueKey ? <Link href={`/browse/${dev.issueKey}`}>{dev.issueKey}</Link> : ''} {dev.part}</Text>
      <ProgressBar value={value} ariaLabel="Units used" />
      <Text>
        <Strong>{used}</Strong> of {dev.maxUnits} units used, {left} left{over > 0 ? `, ${over} over the limit` : ''}.
        {changeUnits != null ? <> This change needs <Strong>{changeUnits}</Strong>.</> : ''}
      </Text>
    </Stack>
  );
}

function Fact({ label, children }) {
  return (
    <Stack space="space.025">
      <Inline><Text size="small" color="color.text.subtle">{label}</Text></Inline>
      {typeof children === 'string' ? <Inline><Text>{children}</Text></Inline> : children}
    </Stack>
  );
}

function FactsGrid({ dev, changeUnits }) {
  const samePerson = Boolean(dev.signed && dev.editedBy && dev.signed.accountId === dev.editedBy.accountId);
  return (
    <Stack space="space.100">
      <Inline space="space.300" alignBlock="start">
        <Stack space="space.100" grow="fill">
          <Fact label="Expires">{formatDate(dev.expiresOn)}</Fact>
          {changeUnits != null && <Fact label="This change">{`${changeUnits} units`}</Fact>}
        </Stack>
        <Stack space="space.100" grow="fill">
          <Fact label="Signed off by">
            {dev.signed ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Lozenge appearance="success">Signed</Lozenge>
                <Text>{personName(dev.signed)}{dev.signed.at ? ` · ${formatDate(dev.signed.at)}` : ''}</Text>
              </Inline>
            ) : (
              <Inline><Lozenge appearance="warning">Not signed</Lozenge></Inline>
            )}
          </Fact>
          <Fact label="Approver">{personName(dev.approver)}</Fact>
        </Stack>
      </Inline>
      {samePerson && (
        <Text size="small" color="color.text.subtle">Edited and signed by the same person.</Text>
      )}
      {!dev.signed && (
        <SectionMessage appearance="warning" title="Not signed off">
          <Text>{personName(dev.approver)} must sign off before this deviation can cover a release.</Text>
        </SectionMessage>
      )}
    </Stack>
  );
}

function DeviationForm({ dev, onSaved, onCancel }) {
  const [approver, setApprover] = useState(
    dev?.approver ? { accountId: dev.approver.accountId, name: dev.approver.name } : null
  );
  const [error, setError] = useState(null);
  const { register, handleSubmit, getFieldId, formState: { errors, isSubmitting } } = useForm({
    defaultValues: {
      part: dev?.part || '',
      maxUnits: dev ? String(dev.maxUnits) : '',
      expiresOn: dev?.expiresOn || ''
    }
  });

  const onSubmit = async (values) => {
    setError(null);
    if (!approver) {
      setError('Choose an approver.');
      return;
    }
    try {
      const res = await call('saveDeviation', {
        part: values.part,
        maxUnits: Number(values.maxUnits),
        expiresOn: values.expiresOn,
        approver
      });
      onSaved(res);
    } catch (e) {
      setError(e.message || 'Could not save this deviation.');
    }
  };

  return (
    <Form onSubmit={handleSubmit(onSubmit)}>
      <Stack space="space.100">
        <Box padding="space.100">
          <Stack space="space.150">
            <Label labelFor={getFieldId('part')}>Substitute part</Label>
            <Textfield {...register('part', {
              required: 'Enter the substitute part.',
              maxLength: { value: 120, message: 'Substitute part must be 120 characters or fewer.' },
              validate: (v) => String(v).trim().length > 0 || 'Enter the substitute part.'
            })} />
            {errors.part && <ErrorMessage>{errors.part.message}</ErrorMessage>}
            <HelperMessage>Name the substitute part, up to 120 characters.</HelperMessage>

            <Label labelFor={getFieldId('maxUnits')}>Unit limit</Label>
            <Textfield {...register('maxUnits', {
              required: 'Enter the unit limit.',
              validate: (v) => wholeUnits(v) || 'Enter a whole number between 1 and 1000000000.'
            })} />
            {errors.maxUnits && <ErrorMessage>{errors.maxUnits.message}</ErrorMessage>}

            <Label labelFor={getFieldId('expiresOn')}>Expiry date</Label>
            <DatePicker {...register('expiresOn', {
              required: 'Choose an expiry date.',
              validate: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || 'Choose a valid date.'
            })} />
            {errors.expiresOn && <ErrorMessage>{errors.expiresOn.message}</ErrorMessage>}
            <HelperMessage>Valid through the end of this day, UTC time.</HelperMessage>

            <UserPicker
              label="Approver"
              name="approver"
              isRequired
              defaultValue={dev?.approver?.accountId}
              onChange={(user) => setApprover(user ? { accountId: user.id, name: user.name } : null)}
            />
            <HelperMessage>The approver signs off this deviation before it can cover a release.</HelperMessage>
            {error && <ErrorMessage>{error}</ErrorMessage>}
          </Stack>
        </Box>
        <FormFooter>
          <LoadingButton type="submit" appearance="primary" isLoading={isSubmitting}>
            {dev ? 'Save deviation' : 'Set up deviation'}
          </LoadingButton>
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        </FormFooter>
      </Stack>
    </Form>
  );
}

function LinkChangeForm({ deviationKey, initialUnits, onSaved, onCancel }) {
  const [error, setError] = useState(null);
  const { register, handleSubmit, getFieldId, formState: { errors, isSubmitting } } = useForm({
    defaultValues: {
      deviationKey: deviationKey || '',
      units: initialUnits != null ? String(initialUnits) : ''
    }
  });

  const onSubmit = async (values) => {
    setError(null);
    try {
      const res = await call('linkChange', {
        deviationKey: (deviationKey || values.deviationKey).trim(),
        units: Number(values.units)
      });
      onSaved(res);
    } catch (e) {
      setError(e.message || 'Could not link this change.');
    }
  };

  return (
    <Form onSubmit={handleSubmit(onSubmit)}>
      <Stack space="space.100">
        <Box padding="space.100">
          <Stack space="space.150">
            {!deviationKey && (
              <>
                <Label labelFor={getFieldId('deviationKey')}>Deviation issue key</Label>
                <Textfield {...register('deviationKey', {
                  required: 'Enter the deviation issue key.',
                  validate: (v) => String(v).trim().length > 0 || 'Enter the deviation issue key.'
                })} />
                {errors.deviationKey && <ErrorMessage>{errors.deviationKey.message}</ErrorMessage>}
              </>
            )}

            <Label labelFor={getFieldId('units')}>Units used by this change</Label>
            <Textfield {...register('units', {
              required: 'Enter the number of units.',
              validate: (v) => wholeUnits(v) || 'Enter a whole number between 1 and 1000000000.'
            })} />
            {errors.units && <ErrorMessage>{errors.units.message}</ErrorMessage>}
            {error && <ErrorMessage>{error}</ErrorMessage>}
          </Stack>
        </Box>
        <FormFooter>
          <LoadingButton type="submit" appearance="primary" isLoading={isSubmitting}>
            {deviationKey ? 'Save units' : 'Link change'}
          </LoadingButton>
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        </FormFooter>
      </Stack>
    </Form>
  );
}

function ChangesTable({ changes }) {
  if (!changes || changes.length === 0) {
    return <Text>No changes are linked to this deviation yet.</Text>;
  }
  const rows = changes.map((c) => ({
    key: c.issueId,
    cells: [
      {
        key: 'issue',
        content: c.restricted ? 'Restricted' : (c.issueKey ? <Link href={`/browse/${c.issueKey}`}>{c.issueKey}</Link> : 'Hidden')
      },
      { key: 'summary', content: c.restricted ? 'Hidden' : (c.summary || 'No summary') },
      { key: 'units', content: `${c.units} units` },
      { key: 'owner', content: c.restricted ? 'Hidden' : personName(c.assignee, 'Unassigned') },
      {
        key: 'state',
        content: (
          <Lozenge appearance={c.done ? 'success' : 'default'}>
            {c.done ? 'Done' : c.done === false ? 'Open' : 'Unknown state'}
          </Lozenge>
        )
      }
    ]
  }));
  return (
    <DynamicTable
      label="Linked changes"
      head={{ cells: [
        { key: 'issue', content: 'Issue' },
        { key: 'summary', content: 'Summary' },
        { key: 'units', content: 'Units' },
        { key: 'owner', content: 'Owner' },
        { key: 'state', content: 'State' }
      ] }}
      rows={rows}
    />
  );
}

function RelatedWork({ context }) {
  const items = context?.items || [];
  return (
    <Stack space="space.075">
      <Heading size="small">Related work</Heading>
      {items.length > 0 ? (
        <Stack space="space.075">
          {items.map((item, i) => (
            <Stack key={`${item.relation}-${item.key}-${i}`} space="space.025">
              <Inline space="space.100" alignBlock="center">
                <Link href={`/browse/${item.key}`}>{item.key}</Link>
                {item.status && <Lozenge>{item.status}</Lozenge>}
              </Inline>
              <Inline>
                <Text>{item.summary}</Text>
              </Inline>
              <Inline>
                <Text size="small" color="color.text.subtle">Owner: {item.owner || 'Unassigned'}</Text>
              </Inline>
            </Stack>
          ))}
        </Stack>
      ) : (
        <Text size="small" color="color.text.subtle">{context?.warning || 'No related work returned.'}</Text>
      )}
      {items.length > 0 && context?.warning && (
        <Text size="small" color="color.text.subtle">{context.warning}</Text>
      )}
    </Stack>
  );
}

function ExtensionForm({ shortfall, onCreated }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(null);
  const [createdKey, setCreatedKey] = useState(null);
  const { register, handleSubmit, getFieldId, formState: { errors, isSubmitting } } = useForm({
    defaultValues: { extraUnits: shortfall > 0 ? String(shortfall) : '', reason: '' }
  });

  const onSubmit = async (values) => {
    setError(null);
    try {
      const res = await call('draftExtensionFromPanel', {
        extraUnits: Number(values.extraUnits),
        reason: values.reason.trim()
      });
      setCreatedKey(typeof res === 'string' ? res : (res?.issueKey || res?.key || 'A new issue'));
      onCreated();
    } catch (e) {
      setError(e.message || 'Could not draft an extension request.');
    }
  };

  if (createdKey) {
    return (
      <SectionMessage appearance="success" title="Extension request drafted">
        <Text>
          {createdKey === 'A new issue' ? 'A new issue' : <Link href={`/browse/${createdKey}`}>{createdKey}</Link>} is ready for approval.
        </Text>
      </SectionMessage>
    );
  }

  if (!open) {
    return (
      <Inline alignInline="start">
        <Button appearance="primary" onClick={() => setOpen(true)}>Draft extension request</Button>
      </Inline>
    );
  }

  return (
    <Stack space="space.100">
      <Heading size="small">Draft extension request</Heading>
      <Text size="small" color="color.text.subtle">A person must approve an extension request; drafting it does not change the unit limit.</Text>
      <Form onSubmit={handleSubmit(onSubmit)}>
        <Stack space="space.100">
          <Box padding="space.100">
            <Stack space="space.150">
              <Label labelFor={getFieldId('extraUnits')}>Additional units needed</Label>
              <Textfield {...register('extraUnits', {
                required: 'Enter the additional units needed.',
                validate: (v) => wholeUnits(v) || 'Enter a whole number between 1 and 1000000000.'
              })} />
              {errors.extraUnits && <ErrorMessage>{errors.extraUnits.message}</ErrorMessage>}

              <Label labelFor={getFieldId('reason')}>Reason</Label>
              <TextArea {...register('reason', {
                required: 'Explain why the extension is needed.',
                validate: (v) => String(v).trim().length > 0 || 'Explain why the extension is needed.'
              })} />
              {errors.reason && <ErrorMessage>{errors.reason.message}</ErrorMessage>}
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </Stack>
          </Box>
          <FormFooter>
            <LoadingButton type="submit" appearance="primary" isLoading={isSubmitting}>Create request</LoadingButton>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
          </FormFooter>
        </Stack>
      </Form>
    </Stack>
  );
}

function NoRoleView({ data, refresh }) {
  const [mode, setMode] = useState(null);
  const done = Boolean(data.issue?.done);
  return (
    <Stack space="space.200">
      <Heading size="medium">Set up LineLedger for {data.issue?.key}</Heading>
      {!data.canEdit ? (
        <Text>You need edit permission on this issue to set up a deviation or link it to one.</Text>
      ) : (
        <Stack space="space.150">
          <Text>This issue is neither a deviation nor a linked change. Choose what it is:</Text>
          <Inline space="space.100" alignInline="start">
            <Button appearance={mode === 'deviation' ? 'primary' : 'default'} onClick={() => setMode('deviation')}>
              Set up a deviation
            </Button>
            {!done && (
              <Button appearance={mode === 'change' ? 'primary' : 'default'} onClick={() => setMode('change')}>
                Link this change to a deviation
              </Button>
            )}
          </Inline>
          {mode === 'deviation' && <DeviationForm onSaved={refresh} />}
          {!done && mode === 'change' && <LinkChangeForm onSaved={refresh} />}
        </Stack>
      )}
      <GateLine gate={data.gate} />
    </Stack>
  );
}

function DeviationView({ data, refresh, loading }) {
  const { dev, usage, changes, canEdit, me } = data;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const isApprover = canEdit && !dev.signed && dev.approver?.accountId === me;

  const sign = async () => {
    setBusy(true);
    setError(null);
    try {
      await call('signDeviation', {
        part: dev.part,
        maxUnits: dev.maxUnits,
        expiresOn: dev.expiresOn
      });
      refresh();
    } catch (e) {
      setError(e.message || 'Could not sign off this deviation.');
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.200">
      <Heading size="medium">Deviation {dev.issueKey}</Heading>
      <DeviationBlock dev={dev} usage={usage} />
      <FactsGrid dev={dev} />
      {!editing && (isApprover || canEdit) && (
        <Inline space="space.100" alignInline="start">
          {isApprover && <LoadingButton appearance="primary" isLoading={busy} isDisabled={loading} onClick={sign}>Sign off</LoadingButton>}
          {canEdit && <Button isDisabled={loading} onClick={() => setEditing(true)}>Edit deviation</Button>}
        </Inline>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {canEdit && editing && (
        <Stack space="space.150">
          <SectionMessage appearance="warning" title="Editing cancels sign-off">
            <Text>Changing the substitute part, unit limit, expiry date, or approver clears sign-off. The approver must sign off again.</Text>
          </SectionMessage>
          <DeviationForm
            dev={dev}
            onSaved={() => { setEditing(false); refresh(); }}
            onCancel={() => setEditing(false)}
          />
        </Stack>
      )}
      <Heading size="small">Linked changes</Heading>
      <ChangesTable changes={changes} />
      <GateLine gate={data.gate} />
    </Stack>
  );
}

function ChangeView({ data, refresh, loading }) {
  const { dev, evaluation, usage, context, canEdit } = data;
  const [busy, setBusy] = useState(false);
  const [editingUnits, setEditingUnits] = useState(false);
  const [error, setError] = useState(null);
  const done = Boolean(data.issue?.done);

  const unlink = async () => {
    setBusy(true);
    setError(null);
    try {
      await call('unlinkChange');
      refresh();
    } catch (e) {
      setError(e.message || 'Could not unlink this change.');
    } finally {
      setBusy(false);
    }
  };

  if (data.restricted) {
    return (
      <Stack space="space.200">
        <SectionMessage appearance="information" title="Deviation hidden">
          <Text>This change is linked to a deviation that you cannot view or that was deleted. The release gate still checks it.</Text>
        </SectionMessage>
        <RelatedWork context={context} />
        {canEdit && !done && (
          <Inline alignInline="start">
            <LoadingButton isLoading={busy} isDisabled={loading} onClick={unlink}>Unlink</LoadingButton>
          </Inline>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <GateLine gate={data.gate} />
      </Stack>
    );
  }

  const allowed = Boolean(evaluation?.allowed);
  const shortfall = evaluation?.code === 'OVER_LIMIT'
    ? Math.max(0, (evaluation.units ?? 0) - (evaluation.remaining ?? 0))
    : 0;

  return (
    <Stack space="space.200">
      {done ? (
        <SectionMessage appearance="information" title="Already released">
          <Text>This change is done, so its units are counted as used.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance={allowed ? 'success' : 'error'} title={allowed ? 'Can release' : 'Blocked'}>
          <Text>{evaluation?.message || 'LineLedger could not verify this release.'}</Text>
        </SectionMessage>
      )}
      {dev ? (
        <>
          <DeviationBlock dev={dev} usage={usage} changeUnits={evaluation?.units ?? 0} />
          <FactsGrid dev={dev} changeUnits={evaluation?.units ?? 0} />
        </>
      ) : (
        <Text>This change is not linked to a deviation.</Text>
      )}
      <RelatedWork context={context} />
      {!done && (evaluation?.code === 'OVER_LIMIT' || evaluation?.code === 'EXPIRED') && (
        <ExtensionForm shortfall={shortfall} onCreated={refresh} />
      )}
      {canEdit && dev && !done && (
        editingUnits ? (
          <LinkChangeForm
            deviationKey={dev.issueKey}
            initialUnits={evaluation?.units}
            onSaved={() => { setEditingUnits(false); refresh(); }}
            onCancel={() => setEditingUnits(false)}
          />
        ) : (
          <Inline space="space.100" alignInline="start">
            <Button isDisabled={loading} onClick={() => setEditingUnits(true)}>Edit units</Button>
            <LoadingButton isLoading={busy} isDisabled={loading} onClick={unlink}>Unlink</LoadingButton>
          </Inline>
        )
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <GateLine gate={data.gate} />
    </Stack>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((n) => n + 1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    call('getPanel')
      .then((res) => {
        if (active) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e.message || 'Could not load LineLedger.');
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, [reload]);

  if (loading && !data) {
    return <Spinner size="large" label="Loading LineLedger" />;
  }
  if (!data) {
    return (
      <EmptyState
        header="Could not load LineLedger"
        description={error || 'No data returned.'}
        primaryAction={<Button onClick={refresh}>Retry</Button>}
      />
    );
  }
  return (
    <Stack space="space.200">
      {error && (
        <Inline space="space.100" alignBlock="center">
          <ErrorMessage>{error}</ErrorMessage>
          <Button onClick={refresh}>Retry</Button>
        </Inline>
      )}
      {data.role === 'deviation' && <DeviationView data={data} refresh={refresh} loading={loading} />}
      {data.role === 'change' && <ChangeView data={data} refresh={refresh} loading={loading} />}
      {data.role !== 'deviation' && data.role !== 'change' && <NoRoleView data={data} refresh={refresh} />}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
