import { describe, expect, it } from 'vitest';
import { readTrelloExport, trelloListState } from '../src/record/trello';
import BOARD from './fixtures/trello-board.json';

// A Trello board's export into the plan's proposals (docs/plans/ongoing/roadmap.md, PR 1).

describe('readTrelloExport', () => {
  it('reads the open cards of open lists, in the board’s order, each with the state its list gives', () => {
    const board = readTrelloExport(BOARD);
    expect(board.name).toBe('Ghostaff — Roadmap');
    expect(board.cards.map((c) => [c.title, c.state])).toEqual([
      ['Hablar por audios', 'todo'],
      ['Permisos de escritura en chats', 'todo'],
      ['Ficha de Google Play', 'doing'],
      ['Login con Google', 'done'],
    ]);
  });

  it('keeps the card’s id, its description, its first known member and its due date as a Madrid day', () => {
    const [audios, permisos, ficha, login] = readTrelloExport(BOARD).cards;
    expect(audios).toEqual({
      card: '8c0000000000000000000001',
      title: 'Hablar por audios',
      state: 'todo',
      // 23:30 UTC on the 31st is already New Year's Day in Madrid.
      due: '2027-01-01',
      notes: 'Que los agentes entiendan las notas de voz.',
      person: 'Álvaro Pérez',
      lastActivity: '2026-12-02',
    });
    expect(permisos).toMatchObject({ due: null, notes: null, person: null });
    // A member the export doesn't list is passed over for the next.
    expect(ficha!.person).toBe('Jaime Rubio');
    expect(login!.lastActivity).toBe('2026-11-20');
  });

  it('cuts a title and a description to the plan’s limits', () => {
    const long = { lists: [{ id: 'l', name: 'Ideas' }], cards: [{ id: 'c1', idList: 'l', name: 'x'.repeat(300), desc: 'y'.repeat(3000) }] };
    const [card] = readTrelloExport(long).cards;
    expect(card!.title).toHaveLength(200);
    expect(card!.title.endsWith('…')).toBe(true);
    expect(card!.notes).toHaveLength(2000);
  });

  it('refuses what isn’t a board’s export, saying where to get one', () => {
    expect(() => readTrelloExport({ cards: [] })).toThrow(/Exportar como JSON/);
    expect(() => readTrelloExport([])).toThrow(/Trello/);
    expect(() => readTrelloExport(null)).toThrow(/Trello/);
  });
});

describe('trelloListState', () => {
  it('reads done and doing in Spanish and English, accents and case aside; the rest is to do', () => {
    expect(['Hecho', 'HECHAS', 'Done', 'Terminado', 'Completadas', 'Cerrado'].map(trelloListState)).toEqual(Array(6).fill('done'));
    expect(['En curso', 'Haciendo', 'Doing', 'En marcha', 'In progress', 'WIP'].map(trelloListState)).toEqual(Array(6).fill('doing'));
    expect(['Ideas', 'Backlog', 'Lista de cosas', 'Por hacer', 'Hechizos'].map(trelloListState)).toEqual(Array(5).fill('todo'));
  });
});
