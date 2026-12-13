import { describe, expect, it } from 'vitest';
import { tellsNothing } from '../src/services';

// The one rule for «the agent had nothing to tell»: the engine posts and pushes nothing, the team card shows no words.

describe('tellsNothing', () => {
  it('takes the marker alone, in backticks or bold', () => {
    expect(tellsNothing('SIN NOVEDAD')).toBe(true);
    expect(tellsNothing('`SIN NOVEDAD`')).toBe(true);
    expect(tellsNothing('**SIN NOVEDAD**')).toBe(true);
  });

  it('takes the marker as the last line after the agent’s own narration', () => {
    expect(tellsNothing("Already dated today. Done; the finding doesn't change any pending decision.\n\nSIN NOVEDAD")).toBe(true);
  });

  it('is news when the marker is not on a line of its own at the end', () => {
    expect(tellsNothing('Sin novedad en ventas, pero…')).toBe(false);
    expect(tellsNothing('SIN NOVEDAD en ventas; en caja, dos facturas vencidas.')).toBe(false);
    expect(tellsNothing('')).toBe(false);
  });
});
