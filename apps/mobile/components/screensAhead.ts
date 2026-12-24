/**
 * Brings the files of the screens people visit next, on the web, without drawing them or reading their data. Fetched
 * on the first visit instead, React holds the screen back for about 0.3 s, however fast its file came. Apart from the
 * layout that calls it so a test can stand in for it: Jest can't run an `import()`.
 */
export const bringScreensAhead = (): Promise<unknown>[] => [
  import('@/app/(app)/(tabs)/empresa/_layout'),
  import('@/app/(app)/(tabs)/empresa/index'),
  import('@/app/(app)/chat/[agent]'),
  import('@/app/(app)/(tabs)/plan'),
  import('@/app/(app)/(tabs)/decisiones'),
];
