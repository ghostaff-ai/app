import type { Decision } from '@ghostaff/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { FocusCard } from '@/components/decision/FocusCard';
import { useFocusTop } from '@/components/decision/useFocusTop';
import { Loading, Notice } from '@/components/ui';
import { ActionFailed } from '@/lib/answerCard';
import { success } from '@/lib/haptics';
import { useEngine } from '@/lib/hooks/useConnections';
import { type CardKind, inboxChanged, useCard } from '@/lib/hooks/useDecisions';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';
import { answerWithWords } from '@/lib/writeAboutCard';

// An agent's action waiting for an OK, or a block an agent proposes for its photo, on a screen of its
// own, drawn as the deck draws it (empresa-equipo-decision.md, decision 6). Both run at once once
// answered and can't be taken back, so the screen goes back to where it was opened from. Words left in
// the box are posted to the agent first, while the card is still there to quote (card-screen.md, PR 3).

export function CardView({ kind, id }: { kind: CardKind; id: string | undefined }) {
  const { active } = useActiveOrg();
  const { card, error } = useCard(active?.id ?? null, kind, id);
  if (card === undefined) return error ? <Notice title="No hemos podido abrirla" body={error} /> : <Loading />;
  if (card === null) return <Notice title="Ya no está pendiente" body="Se respondió desde otro sitio, o ya no hace falta." />;
  return <Card card={card} />;
}

function Card({ card }: { card: Decision }) {
  const engine = useEngine();
  const top = useFocusTop();
  // An approved action that ran and failed no longer waits: what went wrong stays, the buttons go.
  const [over, setOver] = useState<string | null>(null);

  return (
    <FocusCard
      card={card}
      top={top}
      closed={!!over}
      error={over}
      onClose={() => (router.canGoBack() ? router.back() : router.navigate('/'))}
      onAnswer={async (c, words) => {
        try {
          await answerWithWords(engine, card, c.answer, undefined, words);
        } catch (e) {
          if (e instanceof ActionFailed) {
            setOver(e.message);
            inboxChanged();
            return;
          }
          throw e;
        }
        success();
        inboxChanged();
        router.back();
      }}
    />
  );
}
