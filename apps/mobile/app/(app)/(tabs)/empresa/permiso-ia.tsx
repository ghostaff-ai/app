import { describeError } from '@ghostaff/shared';
import { type AccountSpaces, accountSpaces, listMyOrganizations } from '@ghostaff/shared/services';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { AiDataRows, Said } from '@/components/AiDataRows';
import { ChatCircleDots, LockSimple, WhatsappLogo } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Button, ErrorText, ListRow, ListSection, Loading, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { takeBack } from '@/lib/aiConsent';
import { useAuth } from '@/lib/auth/AuthContext';
import { useConnections } from '@/lib/hooks/useConnections';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { listText } from '@/lib/listText';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';

// «Tus datos y la IA», in «Tu cuenta»: what they agreed to, what happens if they take it back, and one red button
// (docs/plans/ongoing/public-release.md, «Taking it back»). It deletes nothing and agreeing again undoes it, so nothing
// else is asked. Once taken back, the way in closes this screen by itself and shows the step that asks for it.

export default function PermisoIa() {
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const { active } = useActiveOrg();
  const userId = useAuth().session?.user.id;
  const { items, loaded } = useConnections(active?.id ?? null);
  const [spaces, setSpaces] = useState<AccountSpaces | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoadError(null);
    try {
      // Read now: which spaces stop goes by who is in each today.
      setSpaces(await accountSpaces(supabase, userId, await listMyOrganizations(supabase, userId)));
    } catch (e) {
      setLoadError(describeError(e).text);
    }
  }, [userId]);
  useEffect(() => void load(), [load]);

  const remove = async () => {
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      await takeBack(userId);
    } catch (e) {
      setError(describeError(e).text);
      setBusy(false);
    }
  };

  if (!spaces)
    return loadError ? <Notice title="No hemos podido cargarlo" body={loadError} action={<Button label="Reintentar" onPress={() => void load()} />} /> : <Loading />;

  const withOthers = [...spaces.shared, ...spaces.onlyOwner];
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
      <ScreenTitle subtitle="Diste permiso para que los agentes manden datos tuyos a la IA de otra empresa.">Tus datos y la IA</ScreenTitle>
      <View className="mt-5">
        <AiDataRows items={items} loaded={loaded} />
      </View>

      <ListSection header="Si retiras tu permiso">
        <ListRow leading={<RowIcon icon={LockSimple} />} title="No podrás usar Ghostaff" below={<Said>Hasta que vuelvas a darlo. No se borra nada, y lo que la IA ya recibió no se puede retirar</Said>} />
        <ListRow leading={<RowIcon icon={WhatsappLogo} />} title="WhatsApp e Instagram" below={<Said>Si los tenías conectados a Ghostaff, se desconectan</Said>} />
        {spaces.alone.map((s) => (
          <ListRow key={s.id} testID={`stops-${s.id}`} leading={<SpaceAvatar space={s} size={32} />} title={s.name} below={<Said>Solo estás tú: sus agentes dejan de trabajar</Said>} />
        ))}
        {withOthers.length ? (
          <ListRow
            testID="goes-on"
            leading={<RowIcon icon={ChatCircleDots} />}
            title={listText(withOthers.map((s) => s.name))}
            below={<Said>Hay más personas: sus agentes siguen trabajando, también con lo que ya compartiste</Said>}
          />
        ) : null}
      </ListSection>

      <View className="mt-7">
        <Button testID="ai-consent-withdraw" label="Retirar mi permiso" variant="danger" busy={busy} onPress={() => void remove()} />
        <ErrorText>{error}</ErrorText>
      </View>
    </ScrollView>
  );
}
