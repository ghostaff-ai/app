import { MAIN_AGENT_NAME } from '@ghostaff/shared';
import { useState } from 'react';
import { ScrollView, Switch } from 'react-native';
import { Avatar } from '@/components/chat/Avatar';
import { Bell, Camera, ChartLineUp, FileText, ImageSquare, InstagramLogo, LockSimple, PaintBrush, SignOut, Trash, WhatsappLogo } from '@/components/icons';
import { ListRow, ListSection, RowIcon, ScreenTitle } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthContext';
import { useAvatars } from '@/lib/avatars';
import { LEGAL } from '@/lib/env';
import { useChannel } from '@/lib/hooks/useChannel';
import { useGrowth } from '@/lib/hooks/useGrowth';
import { useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { changeMyPhoto, removeMyPhoto } from '@/lib/myPhoto';
import { openLink } from '@/lib/openLink';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { useProfile } from '@/lib/profile/ProfileContext';
import { useTabStackScreenTop } from '@/lib/tabs';
import { wallpaperName } from '@/lib/wallpapers';
import { useWallpaper } from '@/lib/wallpaperStore';

// «Tu cuenta», from the space's logo (empresa-sections.md, decision 3): what is
// yours in every space rather than the company's. Your name, email and photo, your notifications, your chats'
// background, whether you see Dirección's level, your WhatsApp and Instagram linked to Ghostaff's (whatsapp-instagram-channels.md), the privacy
// policy and the terms, signing out and, last, deleting it.

export default function Cuenta() {
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const { session, signOut } = useAuth();
  const { profile, reload: reloadProfile } = useProfile();
  const avatars = useAvatars();
  const engine = useEngine();
  const { wallpaper } = useWallpaper();
  const whatsapp = useChannel('whatsapp');
  const instagram = useChannel('instagram');
  const growth = useGrowth(active?.id ?? null);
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

  const name = profile?.fullName ?? active?.displayName ?? '';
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
      <ScreenTitle>Tu cuenta</ScreenTitle>

      <ListSection>
        <ListRow
          testID="my-details"
          leading={<Avatar name={name} id={session?.user.id ?? ''} size={40} path={profile?.avatarPath ?? null} />}
          title={name}
          subtitle={session?.user.email}
        />
        <ListRow
          testID="my-photo"
          leading={<RowIcon icon={ImageSquare} />}
          title={profile?.avatarPath ? 'Cambiar tu foto de perfil' : 'Poner una foto de perfil'}
          subtitle={photoBusy ? 'Subiendo…' : photoError ?? 'La ven quienes trabajan contigo'}
          chevron
          onPress={() => void changePhoto('library')}
        />
        <ListRow leading={<RowIcon icon={Camera} />} title="Hacer una foto" onPress={() => void changePhoto('camera')} />
        {profile?.avatarPath ? <ListRow leading={<RowIcon icon={Trash} tone="danger" />} title="Quitar la foto" tone="danger" onPress={() => void removePhoto()} /> : null}
      </ListSection>

      <ListSection>
        <ListRow
          testID="open-notifications"
          leading={<RowIcon icon={Bell} />}
          title="Notificaciones"
          subtitle="Qué te avisa y cuándo, espacio a espacio y agente a agente"
          chevron
          href="/empresa/notificaciones"
        />
        <ListRow testID="open-wallpaper" leading={<RowIcon icon={PaintBrush} />} title="Fondo de los chats" subtitle={wallpaperName(wallpaper)} chevron href="/fondo" />
        {growth.shown === null ? null : (
          <ListRow
            leading={<RowIcon icon={ChartLineUp} />}
            title={`Nivel de ${MAIN_AGENT_NAME}`}
            subtitle={growth.error ?? 'Lo que sabe y lo que hace solo, en su chat y en Cerebro'}
            trailing={
              <Switch testID="growth-shown" accessibilityLabel={`Ver el nivel de ${MAIN_AGENT_NAME}`} value={growth.shown} onValueChange={(on) => void growth.setShown(on)} />
            }
          />
        )}
      </ListSection>

      {/* Ghostaff's WhatsApp number and Instagram account: what you forward there reaches Dirección. Each only when the engine has it. */}
      <ChannelSection channel="whatsapp" state={whatsapp} />
      <ChannelSection channel="instagram" state={instagram} />

      {LEGAL ? (
        <ListSection>
          <ListRow testID="open-privacy" leading={<RowIcon icon={LockSimple} />} title="Privacidad" chevron onPress={() => openLink(LEGAL!.privacy)} />
          <ListRow testID="open-terms" leading={<RowIcon icon={FileText} />} title="Términos" chevron onPress={() => openLink(LEGAL!.terms)} />
        </ListSection>
      ) : null}

      <ListSection>
        <ListRow testID="sign-out" leading={<RowIcon icon={SignOut} tone="danger" />} title="Cerrar sesión" tone="danger" onPress={() => void signOut()} />
        <ListRow testID="delete-account" leading={<RowIcon icon={Trash} tone="danger" />} title="Borrar mi cuenta" tone="danger" chevron href="/empresa/borrar-cuenta" />
      </ListSection>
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
