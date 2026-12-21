import { describeError } from '@ghostaff/shared';
import { listShareTargets, type ShareTarget } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { CloseButton } from '@/components/CloseButton';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { type IncomingShare, refusedLine, useIncomingShare } from '@/lib/share/incoming';
import { supabase } from '@/lib/supabase';

// «Enviar a», after «Compartir» → Ghostaff on Android (share-sheet.md, Android): each space's
// Dirección the person may talk to, personal first, as the iPhone's sheet offers them. Picking one
// opens its chat with what was shared ready to go (AttachPreview, or the text in the box). With one
// space there is nothing to pick: it opens straight away.

/** «2 fotos y un PDF»: what is about to go, in a line. */
export function shareSummary(share: Pick<IncomingShare, 'text' | 'files'>): string {
  const photos = share.files.filter((f) => f.mediaType.startsWith('image/')).length;
  const others = share.files.length - photos;
  const parts = [
    photos ? (photos === 1 ? 'una foto' : `${photos} fotos`) : null,
    others ? (others === 1 ? 'un archivo' : `${others} archivos`) : null,
    !share.files.length && share.text ? (/^https?:\/\/\S+$/.test(share.text) ? 'un enlace' : 'un texto') : null,
  ].filter((p): p is string => !!p);
  const line = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : (parts[0] ?? '');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export default function Compartir() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const { organizations, active, choose } = useActiveOrg();
  const { share, sendTo, clear, error: readError } = useIncomingShare();
  const [targets, setTargets] = useState<ShareTarget[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    setError(null);
    listShareTargets(supabase, userId).then(
      (list) => current && setTargets(list),
      (e) => current && setError(describeError(e).kind === 'unknown' ? 'No hemos podido cargar tus espacios.' : describeError(e).text),
    );
    return () => {
      current = false;
    };
  }, [userId, attempt]);

  const pick = (t: ShareTarget) => {
    sendTo(t.agentId);
    if (t.orgId !== active?.id) choose(t.orgId);
    // Back to that chat when it is already open under this one (two screens of one chat can't both
    // listen to it), else in place of this one.
    router.dismissTo(`/chat/${t.agentId}`);
  };

  const nothing = !share || (!share.files.length && !share.text);
  // One space: nothing to choose.
  const only = !nothing && targets?.length === 1 ? targets[0]! : null;
  useEffect(() => {
    if (only) pick(only);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only?.agentId]);

  const cancel = () => {
    clear();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const header = (
    <View className="flex-row items-center justify-between px-1">
      <Text accessibilityRole="header" className="font-display text-title2 text-ink">
        Enviar a
      </Text>
      <CloseButton onPress={cancel} />
    </View>
  );

  if (readError)
    return <Notice title="No se ha podido compartir" body={readError} action={<Button label="Cerrar" onPress={cancel} />} />;
  if (nothing)
    return (
      <Notice
        title="Nada que enviar"
        body={share?.refused.length ? refusedLine(share.refused) : 'Lo que has compartido no tiene nada que Ghostaff pueda enviar.'}
        action={<Button label="Cerrar" onPress={cancel} />}
      />
    );
  if (error)
    return <Notice title="No se ha podido compartir" body={error} action={<Button label="Reintentar" onPress={() => setAttempt((n) => n + 1)} />} />;
  if (!targets || only) return <Loading />;
  if (!targets.length)
    return <Notice title="No tienes dónde enviarlo" body="Ninguno de tus espacios tiene una Dirección con la que puedas hablar." action={<Button label="Cerrar" onPress={cancel} />} />;

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pt-6 pb-12">
      {header}
      <Text className="mt-1 px-1 text-base text-muted">{shareSummary(share)}</Text>
      {share.refused.length ? <ErrorText>{refusedLine(share.refused)}</ErrorText> : null}
      <ListSection>
        {targets.map((t) => {
          const space = organizations.find((o) => o.id === t.orgId);
          return (
            <ListRow
              key={t.orgId}
              testID={`share-to-${t.orgId}`}
              leading={space ? <SpaceAvatar space={space} size={32} /> : undefined}
              title={t.orgName}
              subtitle={t.agentName}
              accessibilityLabel={`Enviar a ${t.agentName}, en ${t.orgName}`}
              chevron
              onPress={() => pick(t)}
            />
          );
        })}
      </ListSection>
    </ScrollView>
  );
}
