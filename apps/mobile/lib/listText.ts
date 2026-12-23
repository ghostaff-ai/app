/** «Ana», «Ana y Bea», «Ana, Bea y Carlos». By hand: the phone's Hermes has no Intl.ListFormat. */
export const listText = (items: string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`);
