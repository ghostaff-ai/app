import { MAIN_AGENT_NAME } from '@ghostaff/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Avatar } from '@/components/chat/Message';
import { Brain, Buildings, Camera, ChatCircleDots, CaretDown, FolderSimple, Handshake, Icon, InstagramLogo, LinkSimple, PencilSimple, SignOut, Trash, Tray, UserPlus, WhatsappLogo } from '@/components/icons';
import { AreaGoals, useAgentPhotos } from '@/components/photo/AreaGoals';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { ListRow, ListSection, RowIcon } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useAvatars } from '@/lib/avatars';
import { changeMyPhoto, removeMyPhoto } from '@/lib/myPhoto';
import { useProfile } from '@/lib/profile/ProfileContext';
import { useAgents } from '@/lib/hooks/useAgents';
import { useMembers } from '@/lib/hooks/useChat';
import { useConnections, useEngine } from '@/lib/hooks/useConnections';
import { useExternalParties } from '@/lib/hooks/useExternalParties';
import { useChannel } from '@/lib/hooks/useChannel';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useTabScreenTop } from '@/lib/tabs';
import { usePalette } from '@/lib/theme';

// Empresa, the third tab (three-tabs.md, decision 11), called Perfil in a
// personal space, which is otherwise the same page (spaces.ts): the organisation
// itself. Its name on top opens the switcher; then how each area goes against
// its goal (agent-photo.md PR 3), when its agents keep one; then, for a
// company's owner, its name and logo (editar.tsx); Conexiones, first and one
// tap away; your photo, your WhatsApp and your Instagram, which are yours in every space
// (whatsapp-instagram-channels.md); the people in it and inviting more; who it works with outside
// (external-parties.md, decision 5); its memory, what the main agent filed
// (business-brain.md); Registro, what it decided;
// and at the end, switching and signing out.

export default function Empresa() {
  const c = usePalette();
  const top = useTabScreenTop();
  const desktop = useIsDesktop();
  const { active, organizations } = useActiveOrg();
  const { session, signOut } = useAuth();
  const { profile, reload: reloadProfile } = useProfile();
  const avatars = useAvatars();
  const engine = useEngine();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const changePhoto = async (source: 'library' | 'camera') => {
    if (!engine || photoBusy) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const done = await changeMyPhoto(engine, source);
      if (done === 'denied') setPhotoError('Ghostaff no tiene permiso para usar la cámara.');
      else if (done) {
        reloadProfile();
        avatars.reload();
      }
    } catch {
      setPhotoError('No se ha podido subir la foto. Inténtalo otra vez.');
    } finally {
      setPhotoBusy(false);
    }
  };
  const removePhoto = async () => {
    if (!engine) return;
    try {
      await removeMyPhoto(engine);
      reloadProfile();
      avatars.reload();
    } catch {
      setPhotoError('No se ha podido quitar la foto.');
    }
  };
  const whatsapp = useChannel('whatsapp');
  const instagram = useChannel('instagram');
  const orgId = active?.id ?? null;
  const connections = useConnections(orgId);
  const { members, reload: reloadMembers } = useMembers(orgId);
  const externals = useExternalParties(orgId);
  const agents = useAgents(orgId);
  const { photos, reload: reloadPhotos } = useAgentPhotos(orgId);
  const { reload: reloadConnections } = connections;
  const { reload: reloadAgents } = agents;
  useFocusEffect(
    useCallback(() => {
      void reloadConnections();
      void reloadMembers();
      void reloadAgents();
      void reloadPhotos();
    }, [reloadConnections, reloadMembers, reloadAgents, reloadPhotos]),
  );
  if (!active) return null;
  const owner = active.role === 'owner';
  const count = connections.items.length;
  const others = organizations.length > 1;

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Pressable
        testID="org-name"
        accessibilityRole="button"
        accessibilityLabel={`${active.name}. Cambiar de espacio`}
        onPress={() => router.push('/organizaciones')}
        hitSlop={8}
        className="min-h-11 max-w-full flex-row items-center self-start active:opacity-60"
      >
        <View className="mr-2.5">
          <SpaceAvatar space={active} size={34} />
        </View>
        {/* A long name wraps onto a second line, so the chevron always stays in view. */}
        <Text accessibilityRole="header" className="shrink font-display text-title text-ink" numberOfLines={2}>
          {active.name}
        </Text>
        <View className="ml-2 mt-1">
          <Icon icon={CaretDown} size={18} color={c.muted} weight="bold" />
        </View>
      </Pressable>
      <Text className="mt-1 text-base text-muted">
        Firmas como {active.displayName}
      </Text>

      <AreaGoals agents={agents.items} photos={photos} />

      <ListSection>
        {/* A company's owner changes its name and logo; a personal space has neither. */}
        {owner && active.kind === 'company' ? (
          <ListRow testID="edit-org" leading={<RowIcon icon={PencilSimple} />} title="Nombre y logo" chevron onPress={() => router.push('/empresa/editar')} />
        ) : null}
        <ListRow
          testID="open-connections"
          leading={<RowIcon icon={LinkSimple} />}
          title="Conexiones"
          subtitle="Tu IA y tus cuentas"
          value={connections.loaded ? (count === 1 ? '1 conectada' : `${count} conectadas`) : undefined}
          chevron
          onPress={() => router.push('/empresa/conexiones')}
        />
      </ListSection>

      <ListSection header="Tu foto">
        <ListRow
          testID="my-photo"
          leading={<Avatar name={profile?.fullName ?? active.displayName} id={session?.user.id ?? ''} size={40} path={profile?.avatarPath ?? null} />}
          title={profile?.avatarPath ? 'Cambiar tu foto de perfil' : 'Poner una foto de perfil'}
          subtitle={photoBusy ? 'Subiendo…' : photoError ?? 'La ven quienes trabajan contigo'}
          chevron
          onPress={() => void changePhoto('library')}
        />
        <ListRow leading={<RowIcon icon={Camera} />} title="Hacer una foto" onPress={() => void changePhoto('camera')} />
        {profile?.avatarPath ? <ListRow leading={<RowIcon icon={Trash} tone="danger" />} title="Quitar la foto" tone="danger" onPress={() => void removePhoto()} /> : null}
      </ListSection>

      {/* Ghostaff's WhatsApp number and Instagram account: what you forward there reaches Dirección. Each only when the engine has it. */}
      <ChannelSection channel="whatsapp" state={whatsapp} />
      <ChannelSection channel="instagram" state={instagram} />

      <ListSection header="Personas">
        {members.map((m) => (
          <ListRow
            key={m.userId}
            leading={<Avatar name={m.displayName} id={m.userId} size={32} />}
            title={m.userId === session?.user.id ? `${m.displayName} (tú)` : m.displayName}
            value={m.role === 'owner' ? 'Propietario' : undefined}
          />
        ))}
        {/* Nobody is invited to a personal space (welcome-and-spaces.md): the database refuses it too. */}
        {owner && active.kind === 'company' ? <ListRow leading={<RowIcon icon={UserPlus} />} title="Invitar a alguien" chevron onPress={() => router.push('/invitar')} /> : null}
      </ListSection>

      <ListSection>
        <ListRow
          testID="open-externals"
          leading={<RowIcon icon={Handshake} />}
          title="Con quién trabajáis"
          subtitle="Personas, empresas y servicios de fuera"
          value={externals.loaded && externals.items.length ? String(externals.items.length) : undefined}
          chevron
          onPress={() => router.push('/empresa/externos')}
        />
      </ListSection>

      <ListSection>
        <ListRow
          testID="open-memory"
          leading={<RowIcon icon={Brain} />}
          title="Memoria de la empresa"
          subtitle={`Lo que ${MAIN_AGENT_NAME} ha guardado`}
          chevron
          onPress={() => router.push('/empresa/memoria')}
        />
        {/* Dirección's questions are a personal space's only (direccion-goes-after-you.md, decision 2). */}
        {active.kind === 'personal' ? (
          <ListRow
            testID="check-ins"
            leading={<RowIcon icon={ChatCircleDots} />}
            title={`Preguntas de ${MAIN_AGENT_NAME}`}
            subtitle="Lo que te pregunta cada día, y a qué hora"
            chevron
            onPress={() => router.push('/empresa/preguntas')}
          />
        ) : null}
        <ListRow leading={<RowIcon icon={Tray} />} title="Registro" subtitle="Lo decidido, lo último primero" chevron onPress={() => router.push('/empresa/registro')} />
        <ListRow testID="files" leading={<RowIcon icon={FolderSimple} />} title="Archivos" subtitle="Fotos y documentos de los chats" chevron onPress={() => router.push('/archivos')} />
      </ListSection>

      <ListSection footer={session?.user.email ? `Has entrado como ${session.user.email}` : undefined}>
        <ListRow
          leading={<RowIcon icon={Buildings} />}
          title={others ? 'Cambiar de espacio' : 'Otra empresa'}
          subtitle={others ? undefined : 'Crear una o unirte a otra'}
          chevron
          onPress={() => router.push('/organizaciones')}
        />
        <ListRow leading={<RowIcon icon={SignOut} tone="danger" />} title="Cerrar sesión" tone="danger" onPress={() => void signOut()} />
      </ListSection>
      <View className="h-2" />
    </ScrollView>
  );
}

const CHANNELS = {
  whatsapp: { name: 'WhatsApp', icon: WhatsappLogo, sends: 'Reenvía fotos, audios y documentos' },
  instagram: { name: 'Instagram', icon: InstagramLogo, sends: 'Manda por mensaje publicaciones, reels, fotos y audios' },
} as const;

/** Your WhatsApp or Instagram linked to Ghostaff's (whatsapp-instagram-channels.md); nothing when Ghostaff doesn't have that channel on. */
function ChannelSection({ channel, state }: { channel: 'whatsapp' | 'instagram'; state: ReturnType<typeof useChannel> }) {
  const { name, icon, sends } = CHANNELS[channel];
  if (!state.address) return null;
  // Instagram's DM links take no text: the app copied the linking message, the person pastes it.
  const hint = state.copied ? `Hemos copiado «${state.copied}». Pégalo en el chat con @${state.address} y envíalo.` : undefined;
  return (
    <ListSection header={name} footer={state.error ?? hint}>
      {state.link ? (
        <>
          <ListRow
            testID={`${channel}-linked`}
            leading={<RowIcon icon={icon} />}
            title={`${name} conectado`}
            subtitle={`Lo que mandes a Ghostaff llega a ${MAIN_AGENT_NAME}`}
            // A phone number means something to the person; an Instagram-scoped id doesn't.
            value={channel === 'whatsapp' ? state.link.externalId : undefined}
          />
          <ListRow leading={<RowIcon icon={Trash} tone="danger" />} title={`Desconectar ${name}`} tone="danger" onPress={() => void state.disconnect()} />
        </>
      ) : (
        <ListRow
          testID={`${channel}-connect`}
          leading={<RowIcon icon={icon} />}
          title={`Conectar ${name}`}
          subtitle={state.busy ? `Abriendo ${name}…` : `${sends} a ${MAIN_AGENT_NAME}`}
          chevron
          onPress={() => void state.connect()}
        />
      )}
    </ListSection>
  );
}
