import {
  type Agent,
  GOOGLE_KIND_NAMES,
  GOOGLE_NEED_WORDS,
  googleAccessEnough,
  googleAccessWords,
  googleGrantCommand,
  type GoogleNeed,
  type GoogleResource,
  parseGoogleResource,
} from '@ghostaff/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { CopyValueBlock } from '@/components/guide/GuideBlocks';
import { CheckCircle, Icon, Plus, WarningCircle } from '@/components/icons';
import { KeyboardScroll } from '@/components/KeyboardScroll';
import { Button, Chips, ErrorText, Field, ListRow, ListSection, Loading, Notice, ScreenTitle } from '@/components/ui';
import { useAgents } from '@/lib/hooks/useAgents';
import { useCloudAddress, useGoogleCloud } from '@/lib/hooks/useGoogleCloud';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { usePalette } from '@/lib/theme';

// Conexiones › Datos › Google Cloud (customer-cloud-access.md, «App, data» and decision 8): the account the agents work as,
// what each of them needs, declared by itself or by Dirección, and whether Google already lets it. A resource opens the one
// command that grants it, with the account and the least role filled in: an owner runs it in their own Google Cloud,
// Ghostaff never grants. «Comprobar» asks Google as each account. Members see what is needed and what was found.

export default function GoogleCloudPage() {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const owner = active?.role === 'owner';
  const desktop = useIsDesktop();
  const cloud = useGoogleCloud(orgId);
  const { items: agents, loading: agentsLoading } = useAgents(orgId);
  const account = useCloudAddress(owner ? orgId : null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { reload } = cloud;
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  if (!active) return null;
  if (!cloud.known) {
    if (cloud.loading) return <Loading />;
    return <Notice icon={WarningCircle} title="No hemos podido cargar Google Cloud" body={cloud.unread ?? undefined} action={<Button label="Reintentar" variant="secondary" onPress={() => void reload()} />} />;
  }

  const groups = [
    ...agents.map((agent) => ({ agent: agent as Agent | null, rows: cloud.resources.filter((r) => r.agentId === agent.id) })),
    { agent: null, rows: cloud.resources.filter((r) => !agents.some((a) => a.id === r.agentId)) },
  ].filter((g) => g.rows.length);
  const projects = [...new Set([...(cloud.project ? [cloud.project] : []), ...(cloud.projects ?? [])])];

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{ paddingHorizontal: desktop ? 40 : 20, paddingTop: desktop ? 32 : 12, paddingBottom: 64, maxWidth: DESKTOP_CONTENT_MAX_WIDTH, width: '100%', alignSelf: 'center' }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <ScreenTitle subtitle="Los datos de tu BigQuery y tus buckets, para los agentes que elijas">Google Cloud</ScreenTitle>

      {owner ? (
        <>
          {account.email ? (
            <>
              <CopyValueBlock label="La cuenta de tus agentes" value={account.email} code />
              <Text className="mt-2 text-footnote text-muted">
                Es solo de {active.name}. No ve nada hasta que le das permiso en tu Google Cloud, y se lo quitas allí. Si Google dice que tu organización solo admite cuentas de su dominio, quien la administra tiene que permitir antes esta.
              </Text>
            </>
          ) : null}
          <ErrorText>{account.error}</ErrorText>
        </>
      ) : null}

      {groups.length === 0 && !agentsLoading ? (
        <Text testID="google-empty" className="mt-7 text-base text-muted">
          Ningún agente ha pedido nada todavía. Cuando Google le niegue algo a uno, lo apuntará aquí{owner ? ', o añádelo tú abajo' : ''}.
        </Text>
      ) : null}
      {groups.map(({ agent, rows }) => (
        <ListSection
          key={agent?.id ?? 'none'}
          header={agent?.name ?? 'Añadidos a mano'}
          footer={agent?.googleAccess === 'off' ? `${agent.name} no usa Google Cloud: se elige en sus Herramientas.` : undefined}
        >
          {rows.map((r) => (
            <Resource
              key={r.id}
              orgId={active.id}
              row={r}
              off={agent?.googleAccess === 'off'}
              ownAgent={agent?.googleAccess === 'own' ? agent.id : undefined}
              shared={account.email}
              open={open === r.id}
              onToggle={owner ? () => setOpen(open === r.id ? null : r.id) : undefined}
              onRemove={() => void cloud.remove(r.id)}
            />
          ))}
        </ListSection>
      ))}

      {owner ? (
        <>
          <View className="mt-7">
            <Button testID="google-check" label="Comprobar" busy={cloud.checking} onPress={() => void cloud.check()} />
          </View>
          {cloud.unsure ? (
            <Text accessibilityLiveRegion="polite" className="mt-3 text-footnote text-muted">
              Google no ha contestado sobre {cloud.unsure === 1 ? 'uno' : `${cloud.unsure}`}. Si la cuenta es nueva, tarda un poco: prueba en un minuto.
            </Text>
          ) : null}
          <ErrorText>{cloud.error}</ErrorText>
          {projects.length ? (
            <ListSection header="Dónde se lanzan las consultas" choice="Proyecto" footer="Google cobra las consultas a este proyecto.">
              {projects.map((p) => (
                <ListRow key={p} testID={`google-project-${p}`} title={p} checked={p === cloud.project} onPress={() => (p === cloud.project ? undefined : void cloud.chooseProject(p))} />
              ))}
            </ListSection>
          ) : null}
          {adding ? <AddResource onAdd={cloud.add} onDone={() => setAdding(false)} /> : <AddRow onPress={() => setAdding(true)} />}
        </>
      ) : null}
    </KeyboardScroll>
  );
}

function AddRow({ onPress }: { onPress: () => void }) {
  const c = usePalette();
  return (
    <ListSection>
      <ListRow testID="google-add" title="Añadir recurso" leading={<Icon icon={Plus} size={20} color={c.accent} weight="bold" />} onPress={onPress} />
    </ListSection>
  );
}

function Resource({
  orgId,
  row,
  off,
  ownAgent,
  shared,
  open,
  onToggle,
  onRemove,
}: {
  orgId: string;
  row: GoogleResource;
  off: boolean;
  /** Its agent's id, when it works as an account of its own. */
  ownAgent?: string;
  shared: string | null;
  open: boolean;
  onToggle?: () => void;
  onRemove: () => void;
}) {
  const c = usePalette();
  const enough = !off && googleAccessEnough(row.needs, row.access);
  const found = off ? 'Sin Google Cloud' : googleAccessWords(row.needs, row.access);
  return (
    <View>
      <ListRow
        testID={`google-${row.resource}`}
        leading={<Icon icon={enough ? CheckCircle : WarningCircle} size={22} color={enough ? c.ok : row.access === null || off ? c.muted : c.waiting} />}
        title={row.resource}
        subtitle={enough || (!off && row.access === 'read') ? found : `${found} · lo necesita para ${GOOGLE_NEED_WORDS[row.needs]}`}
        below={row.why ? <Text className="mt-0.5 text-footnote text-muted">{row.why}</Text> : null}
        accessibilityHint={onToggle ? 'Enseña cómo darle el permiso' : undefined}
        onPress={onToggle}
      />
      {open ? <Grant orgId={orgId} row={row} ownAgent={ownAgent} shared={shared} onRemove={onRemove} /> : null}
    </View>
  );
}

/** The command that grants one resource, to the account its agent works as. */
function Grant({ orgId, row, ownAgent, shared, onRemove }: { orgId: string; row: GoogleResource; ownAgent?: string; shared: string | null; onRemove: () => void }) {
  const own = useCloudAddress(ownAgent ? orgId : null, ownAgent);
  const account = ownAgent ? own.email : shared;
  const command = account ? googleGrantCommand(row.resource, row.needs, account) : null;
  return (
    <View testID="google-grant" className="px-4 pb-4">
      {command ? (
        <>
          <CopyValueBlock label="La orden que lo concede" value={command} code />
          <Text className="mt-2 text-footnote text-muted">Pégala en Cloud Shell (shell.cloud.google.com), con tu cuenta de Google. Después, pulsa «Comprobar».</Text>
        </>
      ) : null}
      <ErrorText>{own.error}</ErrorText>
      <View className="mt-3 flex-row">
        <Button label="Quitar de la lista" variant="secondary" size="small" onPress={onRemove} />
      </View>
    </View>
  );
}

const NEEDS: { need: GoogleNeed; label: string }[] = [
  { need: 'read', label: 'Leer' },
  { need: 'write', label: 'Leer y escribir' },
];

function AddResource({ onAdd, onDone }: { onAdd: (resource: string, needs: GoogleNeed) => Promise<boolean>; onDone: () => void }) {
  const [text, setText] = useState('');
  const [need, setNeed] = useState<GoogleNeed>('read');
  const [busy, setBusy] = useState(false);
  const parsed = parseGoogleResource(text);
  const save = async () => {
    if (!parsed || busy) return;
    setBusy(true);
    const ok = await onAdd(parsed.resource, parsed.kind === 'project' ? 'query' : need);
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <View className="mt-7">
      <Field
        testID="google-resource"
        label="Recurso"
        hint={parsed ? (parsed.kind === 'project' ? 'Un proyecto, para lanzar consultas' : GOOGLE_KIND_NAMES[parsed.kind]) : 'proyecto, proyecto.conjunto, proyecto.conjunto.tabla o gs://bucket'}
        placeholder="mi-empresa.ventas"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="done"
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => void save()}
      />
      {parsed && parsed.kind !== 'project' ? (
        <Chips label="Para" options={NEEDS.map((n) => n.label)} value={NEEDS.find((n) => n.need === need)!.label} onChange={(label) => setNeed(NEEDS.find((n) => n.label === label)?.need ?? 'read')} />
      ) : null}
      <View className="mt-4 flex-row gap-3">
        <Button testID="google-add-save" label="Añadir" size="small" disabled={!parsed} busy={busy} onPress={() => void save()} />
        <Button label="Cancelar" size="small" variant="secondary" onPress={onDone} />
      </View>
    </View>
  );
}
