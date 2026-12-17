import { MAIN_AGENT_NAME } from '@ghostaff/shared';
import { router } from 'expo-router';
import { MemoryList } from '@/components/memory/MemoryList';
import { useActiveOrg } from '@/lib/org/ActiveOrgContext';

// «Notas de la empresa», from Cerebro (business-brain.md; agent-memory.md, The screens): what the main
// agent filed from what people dropped in its chat, the latest changed first. Every member sees it; a
// file opens on its own screen (/memoria/[...path]), the same one a reply's link opens.

export default function NotasDeLaEmpresa() {
  const { active } = useActiveOrg();
  return (
    <MemoryList
      source={active ? { orgId: active.id } : null}
      title="Notas de la empresa"
      subtitle={`Lo que ${MAIN_AGENT_NAME} ha guardado. Lo ve todo el equipo.`}
      empty={{ title: 'Aún no hay nada guardado', body: `Cuéntale a ${MAIN_AGENT_NAME} lo que quieras que recuerde, o pásale un enlace o una nota de voz.` }}
      onOpen={(path) => router.push(`/memoria/${path}`)}
    />
  );
}
