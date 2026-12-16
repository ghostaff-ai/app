import { ChartLineUp, ChatsCircle, LinkSimple } from '@/components/icons';

// The desktop's columns that fold (docs/plans/ongoing/resizable-panes.md), by
// their pane's id: the name and icon their folded strip shows, and the copy of
// the buttons that fold and open them. A new foldable column adds its row here.

export const PANES = {
  desk: { name: 'Widgets', icon: ChartLineUp, fold: 'Plegar los widgets', open: 'Abrir los widgets' },
  chat: { name: 'Chat', icon: ChatsCircle, fold: 'Plegar el chat', open: 'Abrir el chat' },
  connections: { name: 'Conexiones', icon: LinkSimple, fold: 'Plegar la lista', open: 'Abrir la lista' },
} as const;

export type FoldablePane = keyof typeof PANES;
