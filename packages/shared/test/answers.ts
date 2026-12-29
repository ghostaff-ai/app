/** What makes a fake query answer when it is awaited, as the real client's do: `{ select: () => q, then: answers(() => ({ data, error: null })) }`. */
export const answers =
  <T>(give: () => T | Promise<T>) =>
  <R>(done: (value: T) => R, fail?: (e: unknown) => R) =>
    Promise.resolve().then(give).then(done, fail);
