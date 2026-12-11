import { listBanks } from '@ghostaff/shared/services';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { CaretRight, Icon } from '@/components/icons';
import { SearchField } from '@/components/ui';
import { bankErrorMessage, banksInOrder, matchBanks } from '@/lib/banks';
import { useEngine } from '@/lib/hooks/useConnections';
import { usePalette } from '@/lib/theme';

// The banks that may be connected (docs/plans/ongoing/personal-finance.md), as Enable Banking names them, the usual
// ones first, with a search: the same picker on Conexiones › Banco and in an agent's card in a chat (AccountAskCard),
// the way MailboxForm is the same form in both. Picking one hands its name to `onPick`, which signs in there.

export function BankPicker({
  orgId,
  onPick,
  busy,
  limit,
}: {
  orgId: string;
  onPick: (bank: string) => void;
  /** The bank being connected, if one is: every row waits. */
  busy: string | null;
  /** At most this many banks before a search (a chat's card stays short); every one when absent. */
  limit?: number;
}) {
  const engine = useEngine();
  const c = usePalette();
  const [banks, setBanks] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!engine) return;
    let live = true;
    listBanks(engine, orgId).then(
      (names) => live && setBanks(banksInOrder(names)),
      (e: unknown) => live && setError(bankErrorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [engine, orgId]);

  if (error)
    return (
      <Text accessibilityLiveRegion="polite" className="text-footnote text-no">
        {error}
      </Text>
    );
  if (!banks) return <ActivityIndicator accessibilityLabel="Buscando los bancos" className="py-3" />;

  const found = matchBanks(banks, search);
  const shown = limit && !search ? found.slice(0, limit) : found;
  return (
    <View>
      <SearchField value={search} onChangeText={setSearch} placeholder="CaixaBank, BBVA, Santander…" label="Buscar tu banco" />
      {shown.length === 0 ? (
        <Text className="mt-3 text-footnote text-muted">No encontramos ese banco.</Text>
      ) : (
        <View className="mt-3 overflow-hidden rounded-xl border border-line">
          {shown.map((name, i) => (
            <Pressable
              key={name}
              testID={`bank-pick-${name}`}
              accessibilityRole="button"
              accessibilityLabel={`Conectar ${name}`}
              accessibilityState={{ disabled: !!busy, busy: busy === name }}
              disabled={!!busy}
              onPress={() => onPick(name)}
              className="min-h-[48px] flex-row items-center px-4 active:bg-sunk hover:bg-sunk"
              style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line } : undefined}
            >
              <Text className="flex-1 text-base text-ink" numberOfLines={1}>
                {name}
              </Text>
              {busy === name ? <ActivityIndicator size="small" /> : <Icon icon={CaretRight} size={15} color={c.muted} weight="bold" />}
            </Pressable>
          ))}
        </View>
      )}
      {shown.length < found.length ? <Text className="mt-2 text-footnote text-muted">¿No está el tuyo? Escribe su nombre.</Text> : null}
    </View>
  );
}
