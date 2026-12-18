import { PLAN_LIMITS, type TrelloImportResult } from '@ghostaff/shared';
import { importTrelloToPlan } from '@ghostaff/shared/services';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { CheckCircle, FileText, WarningCircle } from '@/components/icons';
import { Button, EmptyState, ErrorText, Notice } from '@/components/ui';
import { usePlanWrite } from '@/lib/hooks/usePlan';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { pickTrelloExport } from '@/lib/pickTrello';
import { UNREACHABLE } from '@/lib/plan';

// «Traer de Trello» (roadmap.md, decision 4 on the open questions): a board comes in once, from its JSON
// export, and its open cards become proposals to review, never tasks straight away. A second import brings
// only the cards not brought before.

const STEPS = ['Abre el tablero en Trello, en el ordenador.', 'Menú (···) › Imprimir, exportar y compartir › Exportar como JSON.', 'Guarda el archivo y elígelo aquí.'];

export default function Trello() {
  const { active } = useActiveOrg();
  const orgId = active?.id ?? null;
  const write = usePlanWrite(orgId);
  const [done, setDone] = useState<TrelloImportResult | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  if (write.unreachable) return <Notice icon={WarningCircle} title={UNREACHABLE.title} body={UNREACHABLE.body} />;

  if (done)
    return (
      <View className="flex-1 justify-center bg-surface px-5">
        <EmptyState
          icon={CheckCircle}
          title={done.proposed === 0 ? 'No había nada nuevo' : done.proposed === 1 ? 'Una tarjeta, lista para revisar' : `${done.proposed} tarjetas, listas para revisar`}
          body={[
            done.proposed ? 'Entran como propuestas: elige cuáles se quedan en el plan.' : null,
            done.already ? (done.already === 1 ? 'Una ya la habías traído antes.' : `${done.already} ya las habías traído antes.`) : null,
          ]
            .filter(Boolean)
            .join(' ')}
          action={
            done.proposed ? (
              <Button testID="plan-trello-review" label="Revisar" onPress={() => router.replace('/plan/propuestas')} />
            ) : (
              <Button label="Volver al plan" variant="secondary" onPress={() => router.back()} />
            )
          }
        />
      </View>
    );

  const pick = async () => {
    setPickError(null);
    write.setError(null);
    let file: Awaited<ReturnType<typeof pickTrelloExport>>;
    try {
      file = await pickTrelloExport();
    } catch {
      setPickError('No hemos podido leer el archivo. Prueba a guardarlo otra vez desde Trello.');
      return;
    }
    if (!file) return;
    if (file.bytes > PLAN_LIMITS.trelloBytes) {
      setPickError(`«${file.name}» pesa demasiado: el límite son ${PLAN_LIMITS.trelloBytes / 1024 / 1024} MB.`);
      return;
    }
    let result: TrelloImportResult | null = null;
    const made = await write.run(async (engine, org) => {
      result = await importTrelloToPlan(engine, org, file.text);
    });
    if (made && result) setDone(result);
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-5 pb-16 pt-4">
      <Text className="text-base leading-[22px] text-ink">Trae las tarjetas abiertas de un tablero. Llegan como propuestas: tú eliges cuáles se quedan.</Text>
      <View className="mt-5 gap-3 rounded-2xl bg-card p-4">
        {STEPS.map((s, i) => (
          <View key={i} className="flex-row gap-3">
            <Text className="w-5 text-[15px] font-semibold text-muted">{i + 1}</Text>
            <Text className="flex-1 text-[15px] leading-[21px] text-ink">{s}</Text>
          </View>
        ))}
      </View>
      <Text className="mt-3 px-1 text-footnote text-muted">Las listas que se llaman «Hecho» o «En curso» entran con ese estado, y las fechas de las tarjetas, como su día.</Text>
      <ErrorText>{pickError ?? write.error}</ErrorText>
      <View className="mt-6">
        <Button testID="plan-trello-pick" label="Elegir el archivo" icon={FileText} onPress={() => void pick()} busy={write.busy} />
      </View>
    </ScrollView>
  );
}
