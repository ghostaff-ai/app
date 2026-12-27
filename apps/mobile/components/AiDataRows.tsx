import type { Connection } from '@ghostaff/shared';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { ChatCircleDots, Microphone, Sparkle } from '@/components/icons';
import { ListRow, ListSection, RowIcon } from '@/components/ui';
import { whoGetsIt } from '@/lib/aiConsent';

// What of a person's goes to an AI and to whose: what they agree to in «Tus datos y la IA» (app/(app)/datos-ia.tsx) and
// read again where they can take it back (empresa/permiso-ia.tsx). Change who gets the data, or what, and raise
// AI_CONSENT_VERSION.

/** `items`: the connections of the space they are in; `loaded` once read. */
export function AiDataRows({ items, loaded }: { items: readonly Connection[]; loaded: boolean }) {
  const { now, others } = whoGetsIt(items);
  return (
    <ListSection flush footer={now.length && others ? `Tu espacio, u otro en el que entres, puede usar también ${others}.` : undefined}>
      <ListRow
        leading={<RowIcon icon={ChatCircleDots} />}
        title="Qué se manda"
        below={<Said>Tu nombre, lo que escribes y las fotos, los documentos y los datos de cuentas conectadas que hagan falta</Said>}
      />
      <ListRow
        testID="ai-consent-who"
        leading={<RowIcon icon={Sparkle} />}
        title="A quién"
        below={loaded ? <Said>{now.length ? now.map((w) => `${w.name}, ${w.where}`).join('. ') : `A la IA que conecte tu espacio: ${others}`}</Said> : null}
      />
      <ListRow leading={<RowIcon icon={Microphone} />} title="Tus notas de voz" below={<Said>Las pasa a texto Google, en la Unión Europea</Said>} />
    </ListSection>
  );
}

/** What a row says, whole however long it is or big the letters are: a row's subtitle is cut at two lines. */
export function Said({ children }: { children: ReactNode }) {
  return <Text className="mt-0.5 text-footnote text-muted">{children}</Text>;
}
