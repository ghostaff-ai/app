import { renameOrganization } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ExportRow } from '@/components/ExportRow';
import { Camera, ImageSquare, Trash, XCircle } from '@/components/icons';
import { SpaceAvatar } from '@/components/SpaceAvatar';
import { Button, ErrorText, Field, ListRow, ListSection, Notice, RowIcon, ScreenTitle } from '@/components/ui';
import { exportsReady } from '@/lib/env';
import { useEngine } from '@/lib/hooks/useConnections';
import { DESKTOP_CONTENT_MAX_WIDTH, useIsDesktop } from '@/lib/layout';
import { changeOrgLogo, removeOrgLogo } from '@/lib/myPhoto';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { supabase } from '@/lib/supabase';
import { useTabStackScreenTop } from '@/lib/tabs';
import { KeyboardScroll } from '@/components/KeyboardScroll';

// «Nombre y logo», in Empresa (Álvaro, 2026-11-28): a company's owner changes
// its name and its logo. A logo applies as soon as it is picked; the name when
// saved. Secretaría can propose either too (settings_rename_organization,
// settings_set_logo), for an owner to approve. A personal space has neither. At
// the end, taking everything away and closing it (leave-and-export.md).

export default function EditarEmpresa() {
  const { active, reload } = useActiveOrg();
  const engine = useEngine();
  const top = useTabStackScreenTop();
  const desktop = useIsDesktop();
  const [name, setName] = useState(active?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  if (!active) return null;
  if (active.kind !== 'company' || active.role !== 'owner') {
    return <Notice title="Solo quien es propietario lo cambia" body="Pídeselo, o díselo a Secretaría: lo propondrá." />;
  }
  const orgId = active.id;
  const changed = name.trim() !== active.name && !!name.trim();

  const save = async () => {
    setSaving(true);
    setNameError(null);
    try {
      await renameOrganization(supabase, orgId, name);
      reload();
      router.back();
    } catch {
      setNameError('No se ha podido guardar el nombre. Inténtalo otra vez.');
      setSaving(false);
    }
  };

  const changeLogo = async (source: 'library' | 'camera') => {
    if (!engine || logoBusy) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      const done = await changeOrgLogo(engine, orgId, source);
      if (done === 'denied') setLogoError('Ghostaff no tiene permiso para usar la cámara.');
      else if (done) reload();
    } catch {
      setLogoError('No se ha podido subir el logo. Inténtalo otra vez.');
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    if (!engine || logoBusy) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      await removeOrgLogo(engine, orgId);
      reload();
    } catch {
      setLogoError('No se ha podido quitar el logo.');
    } finally {
      setLogoBusy(false);
    }
  };

  return (
    <KeyboardScroll
      className="flex-1 bg-surface"
      contentContainerStyle={{
        paddingHorizontal: desktop ? 40 : 20,
        paddingBottom: 64,
        paddingTop: (desktop ? 40 : 12) + top,
        maxWidth: DESKTOP_CONTENT_MAX_WIDTH,
        width: '100%',
        alignSelf: 'center',
      }}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <ScreenTitle subtitle="Lo ve todo el equipo">Nombre y logo</ScreenTitle>

      <Field
        testID="org-name-field"
        label="Nombre"
        value={name}
        onChangeText={setName}
        maxLength={120}
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={() => (changed ? void save() : undefined)}
      />
      <View className="mt-5">
        <Button testID="org-name-save" label="Guardar" disabled={!changed} busy={saving} onPress={() => void save()} />
        <ErrorText>{nameError}</ErrorText>
      </View>

      <View className="mt-10 items-center" accessibilityLabel={active.logoPath ? `Logo de ${active.name}` : `Sin logo: se ve la inicial de ${active.name}`}>
        <SpaceAvatar space={{ ...active, name: name.trim() || active.name }} size={96} />
      </View>

      <ListSection header="Logo" footer={logoBusy ? 'Subiendo…' : logoError ?? undefined}>
        <ListRow testID="logo-library" leading={<RowIcon icon={ImageSquare} />} title={active.logoPath ? 'Cambiar el logo' : 'Poner un logo'} onPress={() => void changeLogo('library')} />
        <ListRow leading={<RowIcon icon={Camera} />} title="Hacer una foto" onPress={() => void changeLogo('camera')} />
        {active.logoPath ? <ListRow leading={<RowIcon icon={Trash} tone="danger" />} title="Quitar el logo" tone="danger" onPress={() => void removeLogo()} /> : null}
      </ListSection>

      <ListSection>
        {exportsReady ? <ExportRow orgId={orgId} /> : null}
        <ListRow testID="close-org" leading={<RowIcon icon={XCircle} tone="danger" />} title={`Cerrar ${active.name}`} tone="danger" chevron onPress={() => router.push('/empresa/cerrar')} />
      </ListSection>
    </KeyboardScroll>
  );
}
