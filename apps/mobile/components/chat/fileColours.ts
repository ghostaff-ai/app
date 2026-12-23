/** A file's kind on its colour, white letters on it: a PDF's red, a sheet's green, a document's blue, grey for the rest. */
export const FILE_COLOURS = { pdf: '#D53E3F', sheet: '#098662', document: '#2278CA', other: '#777670' } as const;

export function fileColour(ext: string): string {
  if (ext === 'PDF') return FILE_COLOURS.pdf;
  if (ext.startsWith('XLS') || ext === 'CSV') return FILE_COLOURS.sheet;
  if (ext.startsWith('DOC')) return FILE_COLOURS.document;
  return FILE_COLOURS.other;
}
