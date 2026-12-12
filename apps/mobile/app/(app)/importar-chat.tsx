import {
  ChatImportError,
  type ChatImportProblem,
  describeError,
  folderFiles,
  type ImportedMessage,
  importPlan,
  openChatExport,
  type OpenedExport,
  type SenderChoice,
  spokenLength,
  spokenMs,
  startingChoices,
  transcriptionCost,
  zipFiles,
} from '@ghostaff/shared';
import { EngineError, importChatMessages, importVoiceNote, listImportedMessages } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { DownloadSimple } from '@/components/icons';
import { Button, Chip, ErrorText, Loading, Notice } from '@/components/ui';
import { bringTexts, bringVoices } from '@/lib/bringChat';
import { useMembers } from '@/lib/hooks/useChat';
import { useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_PAGE } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { pickExport } from '@/lib/pickExport';
import { supabase } from '@/lib/supabase';

// Bringing a Telegram chat into General (docs/plans/ongoing/chat-import.md): choose its export, say who is who,
// bring the texts, and then the voice notes, once the person has seen how long they last and what they cost. Web
// only, owners only (the database checks). Leaving at any point loses nothing: the same folder goes on where it was.

const PROBLEMS: Record<ChatImportProblem, string> = {
  no_export: 'Aquí no hay una exportación de Telegram. Elige la carpeta entera, la que tiene dentro «result.json».',
  html_export: 'Esta exportación está en HTML. Vuelve a exportar el chat eligiendo el formato JSON.',
  several_chats: 'Esta es la exportación de toda tu cuenta. Abre el chat en Telegram y exporta solo ese.',
  empty: 'En esta exportación no hay mensajes de personas.',
  bad_zip: 'No se puede abrir este .zip. Descomprímelo y elige la carpeta.',
};

function problemText(e: unknown): string {
  if (e instanceof ChatImportError) return PROBLEMS[e.problem];
  if (e instanceof EngineError && e.status === 429) return 'Son muchas notas de voz para una hora. Espera una hora y pulsa otra vez: sigue por donde iba.';
  return describeError(e).text;
}
const count = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;
const texts = (n: number) => count(n, 'mensaje', 'mensajes');
const voices = (n: number) => count(n, 'nota de voz', 'notas de voz');

export default function ImportChat() {
  const { active } = useActiveOrg();
  const { members, loading, error } = useMembers(active?.id ?? null);
  if (Platform.OS !== 'web') return <Notice icon={DownloadSimple} title="Hazlo en el ordenador" body="Entra en ghostaff.ai/app desde el ordenador donde tienes Telegram." />;
  if (!active || (loading && !members.length)) return <Loading />;
  if (active.role !== 'owner') return <Notice icon={DownloadSimple} title="Solo un propietario puede importar" body="Pídeselo a quien lleva la empresa en Ghostaff." />;
  if (error) return <Notice icon={DownloadSimple} title="No se ha podido abrir" body={error} />;
  return <Importer key={active.id} orgId={active.id} members={members} />;
}

type Step = 'choose' | 'match' | 'voices' | 'done';

function Importer({ orgId, members }: { orgId: string; members: Array<{ userId: string; displayName: string }> }) {
  const engine = useEngine();
  const [step, setStep] = useState<Step>('choose');
  const [opened, setOpened] = useState<OpenedExport | null>(null);
  const [imported, setImported] = useState<ImportedMessage[]>([]);
  const [choices, setChoices] = useState<Record<string, SenderChoice>>({});
  /** What is under way: reading the export, or how far each stretch has got. */
  const [busy, setBusy] = useState<{ label: string; done?: number; of?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Closing the tab halfway is safe, but is rarely meant.
  const working = busy?.of !== undefined;
  useEffect(() => {
    if (!working) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [working]);

  const plan = useMemo(() => (opened ? importPlan(opened.chat, choices, imported) : { texts: [], voices: [] }), [opened, choices, imported]);

  /** Runs one stretch, with what went wrong under its button; then what is left comes from the database, not from a count kept here. */
  const run = async (label: string, work: () => Promise<void>) => {
    setError(null);
    setBusy({ label });
    try {
      await work();
    } catch (e) {
      if (alive.current) setError(problemText(e));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const choose = async (kind: 'folder' | 'zip') => {
    const files = await pickExport(kind);
    if (!files) return;
    await run('Leyendo la exportación…', async () => {
      const read = await openChatExport(kind === 'zip' ? await zipFiles(files[0]!) : folderFiles(files));
      const already = await listImportedMessages(supabase, orgId, read.chat.keyPrefix);
      if (!alive.current) return;
      setOpened(read);
      setImported(already);
      setChoices(startingChoices(read.chat, members, already));
      setStep('match');
    });
  };

  /** Reads again what is in, after a stretch that may have stopped halfway. */
  const refresh = async (o: OpenedExport) => {
    const now = await listImportedMessages(supabase, orgId, o.chat.keyPrefix);
    if (alive.current) setImported(now);
    return importPlan(o.chat, choices, now);
  };

  const bringAllTexts = () =>
    opened &&
    run('Importando los mensajes…', async () => {
      const of = plan.texts.length;
      setBusy({ label: 'Importando los mensajes…', done: 0, of });
      await bringTexts(plan.texts, (batch) => importChatMessages(supabase, orgId, batch), {
        alive: () => alive.current,
        onProgress: (done) => alive.current && setBusy({ label: 'Importando los mensajes…', done, of }),
      });
      const left = await refresh(opened);
      if (alive.current) setStep(left.voices.length ? 'voices' : 'done');
    });

  const bringAllVoices = () =>
    opened &&
    engine &&
    run('Importando las notas de voz…', async () => {
      const of = plan.voices.length;
      setBusy({ label: 'Importando las notas de voz…', done: 0, of });
      let failed = 0;
      try {
        ({ failed } = await bringVoices(plan.voices, async (v) => importVoiceNote(engine, orgId, v, await opened.file(v.file)), {
          alive: () => alive.current,
          onProgress: (done) => alive.current && setBusy({ label: 'Importando las notas de voz…', done, of }),
        }));
      } finally {
        if (alive.current) await refresh(opened);
      }
      if (!alive.current) return;
      if (failed) setError(`${voices(failed)} no se ${failed === 1 ? 'ha' : 'han'} podido importar. Prueba otra vez: solo se reintenta lo que falta.`);
      else setStep('done');
    });

  if (busy) return <Progress {...busy} />;

  if (step === 'choose' || !opened) {
    return (
      <Page>
        <Text className="text-base text-ink">Trae a General lo que hablasteis en Telegram, con sus fechas. Los agentes podrán buscarlo y a nadie le llega ningún aviso.</Text>
        <View className="mt-6 gap-3">
          {[
            'En Telegram Desktop, abre el chat y, en el menú ⋮, elige exportar el historial.',
            'Marca los mensajes de voz y elige el formato JSON.',
            'Elige aquí la carpeta que se crea, «ChatExport_…».',
          ].map((s, i) => (
            <View key={s} className="flex-row">
              <Text className="w-6 text-base text-muted">{i + 1}.</Text>
              <Text className="flex-1 text-base text-ink">{s}</Text>
            </View>
          ))}
        </View>
        <View className="mt-8">
          <Button label="Elegir la carpeta" onPress={() => void choose('folder')} />
          <Button label="Elegir un .zip" variant="plain" onPress={() => void choose('zip')} />
        </View>
        <ErrorText>{error}</ErrorText>
      </Page>
    );
  }

  if (step === 'match') {
    const { chat } = opened;
    const nothing = plan.texts.length === 0 && plan.voices.length === 0;
    return (
      <Page>
        <Text accessibilityRole="header" className="font-display text-title2 text-ink">
          {chat.name}
        </Text>
        <Text className="mt-1 text-base text-muted">¿Quién es quién? Lo de cada persona sale en General con su nombre.</Text>
        {chat.senders.map((s) => (
          <Sender key={s.id} name={s.name} messages={s.messages} members={members} choice={choices[s.id] ?? { as: 'nobody' }} onChoose={(c) => setChoices((all) => ({ ...all, [s.id]: c }))} />
        ))}
        {chat.voiceLeftOut ? (
          <Text className="mt-6 text-footnote text-muted">
            {voices(chat.voiceLeftOut)} no {chat.voiceLeftOut === 1 ? 'viene' : 'vienen'} en la exportación. Para tenerlas, exporta otra vez marcando los mensajes de voz: lo ya importado no se repite.
          </Text>
        ) : null}
        <View className="mt-8">
          {nothing ? (
            <Text className="text-base text-muted">{imported.length ? 'Ya está todo en General.' : 'No hay nada que importar de estas personas.'}</Text>
          ) : plan.texts.length ? (
            <Button label={`Importar ${texts(plan.texts.length)}`} onPress={() => void bringAllTexts()} />
          ) : (
            <Button label="Seguir con las notas de voz" onPress={() => setStep('voices')} />
          )}
          {plan.texts.length && plan.voices.length ? <Text className="mt-2 text-center text-footnote text-muted">Después, {voices(plan.voices.length)}.</Text> : null}
        </View>
        <ErrorText>{error}</ErrorText>
      </Page>
    );
  }

  if (step === 'voices') {
    const ms = spokenMs(plan.voices);
    return (
      <Page>
        <Text accessibilityRole="header" className="font-display text-title2 text-ink">
          {voices(plan.voices.length)}, {spokenLength(ms)}
        </Text>
        <Text className="mt-2 text-base text-ink">
          Los textos ya están en General. Pasar a texto las notas de voz, para que los agentes las encuentren, cuesta {transcriptionCost(ms)}. Es una estimación.
        </Text>
        <View className="mt-8">
          <Button label="Importar las notas de voz" disabled={!engine} onPress={() => void bringAllVoices()} />
          <Button label="Ahora no" variant="plain" onPress={() => setStep('done')} />
        </View>
        <ErrorText>{error}</ErrorText>
      </Page>
    );
  }

  return (
    <Page>
      <Text accessibilityRole="header" className="font-display text-title2 text-ink">
        Ya está en General
      </Text>
      <Text className="mt-2 text-base text-ink">
        {plan.voices.length
          ? `Faltan ${voices(plan.voices.length)}. Para traerlas otro día, elige aquí la misma carpeta.`
          : 'Sube por el chat para leerlo, o pregunta a un agente por algo que hablasteis.'}
      </Text>
      <View className="mt-8">
        <Button label="Ir a General" onPress={() => router.dismissTo('/general')} />
      </View>
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-12 pt-6">
      <View style={DESKTOP_PAGE}>{children}</View>
    </ScrollView>
  );
}

function Progress({ label, done, of }: { label: string; done?: number; of?: number }) {
  return (
    <View className="flex-1 items-center justify-center bg-surface px-8">
      <Text className="font-display text-title2 text-ink">{label}</Text>
      {of !== undefined && done !== undefined ? (
        <>
          <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: of, now: done }} className="mt-5 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-sunk">
            <View className="h-full rounded-full bg-accent" style={{ width: `${of ? (done / of) * 100 : 0}%` }} />
          </View>
          <Text className="mt-3 text-base text-muted" style={{ fontVariant: ['tabular-nums'] }}>
            {done.toLocaleString('es-ES')} de {of.toLocaleString('es-ES')}
          </Text>
          <Text className="mt-6 max-w-sm text-center text-footnote text-muted">Deja esta pestaña abierta. Si se corta, elige la misma carpeta y sigue por donde iba.</Text>
        </>
      ) : null}
    </View>
  );
}

/** One person of the chat, and whose messages theirs become. */
function Sender({
  name,
  messages,
  members,
  choice,
  onChoose,
}: {
  name: string;
  messages: number;
  members: Array<{ userId: string; displayName: string }>;
  choice: SenderChoice;
  onChoose: (c: SenderChoice) => void;
}) {
  return (
    <View className="mt-6">
      <Text className="text-base font-medium text-ink">
        {name} <Text className="font-normal text-muted">· {texts(messages)}</Text>
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={`Quién es ${name}`} className="mt-2 flex-row flex-wrap gap-2">
        {members.map((m) => (
          <Chip key={m.userId} label={m.displayName} on={choice.as === 'member' && choice.userId === m.userId} onPress={() => onChoose({ as: 'member', userId: m.userId })} />
        ))}
        <Chip label="Otra persona" on={choice.as === 'name'} onPress={() => onChoose({ as: 'name' })} />
        <Chip label="No importar" on={choice.as === 'nobody'} onPress={() => onChoose({ as: 'nobody' })} />
      </View>
    </View>
  );
}
