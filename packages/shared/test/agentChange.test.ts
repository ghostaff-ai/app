import { describe, expect, it } from 'vitest';
import { changedLines, instructionsVersion } from '../src';

// What an owner reads before approving an agent's new instructions (agent-builder.md, slice 4).

describe('changedLines', () => {
  it('says what goes and what comes, leaving out what stays', () => {
    expect(changedLines('Uno\nDos\nTres', 'Uno\nDos y medio\nTres\nCuatro')).toBe('− Dos\n+ Dos y medio\n+ Cuatro');
  });
  it('counts a repeated line as many times as it goes', () => {
    expect(changedLines('Avisa\nAvisa', 'Avisa')).toBe('− Avisa');
  });
  it('has only new lines when there were none', () => {
    expect(changedLines(null, 'Uno\n\nDos')).toBe('+ Uno\n+ Dos');
  });
  it('says in words what no line shows', () => {
    expect(changedLines('Uno\nDos', 'Dos\nUno')).toBe('Las mismas líneas, en otro orden.');
    expect(changedLines('Uno\nDos', 'Uno\n\nDos')).toBe('Solo cambian los espacios.');
  });
});

describe('instructionsVersion', () => {
  it('is the same for the same text and another for any other', () => {
    expect(instructionsVersion('Uno')).toBe(instructionsVersion('Uno'));
    expect(new Set([null, '', 'Uno', 'uno', 'Uno '].map(instructionsVersion)).size).toBe(5);
  });
});
