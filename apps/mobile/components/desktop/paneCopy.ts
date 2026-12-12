import { ChatsCircle, LinkSimple, UsersThree } from '@/components/icons';

// The desktop's columns that fold (docs/plans/ongoing/resizable-panes.md), by
// their pane's id: the name and icon their folded strip shows, and the copy of
// the buttons that fold and open them. A new foldable column adds its row here.

export const PANES = {
  desk: { name: 'Metas y datos', icon: UsersThree, fold: 'Plegar metas y datos', open: 'Abrir metas y datos' },
  chat: { name: 'Chat', icon: ChatsCircle, fold: 'Plegar el chat', open: 'Abrir el chat' },
  connections: { name: 'Conexiones', icon: LinkSimple, fold: 'Plegar la lista', open: 'Abrir la lista' },
} as const;

export type FoldablePane = keyof typeof PANES;
