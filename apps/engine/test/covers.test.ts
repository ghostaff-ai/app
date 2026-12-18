// Programme covers (covers.ts) against a fake store: the tool sets the agent's own programme's cover from an image
// in its chat by name, refuses what it can't find, and a card's `imagen:` link goes to the agent named on it.
// covers.db.test.ts holds the store to the real tables.

import { describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import { type CoverStore, coverTools, ownImageLinks, SET_COVER } from '../src/covers';

const ORG = '10000000-0000-0000-0000-000000000001';
const agent: ChatAgent = { id: '20000000-0000-0000-0000-000000000001', orgId: ORG, name: 'Productor', ghost: 'base', department: 'marketing' };

function store(o: { images?: Record<string, string>; programs?: string[] } = {}) {
  const set: [string, string][] = [];
  const s: CoverStore = {
    agentImage: async (_org, agentId, name) => (agentId === agent.id ? (o.images ?? { 'Portada.png': `${ORG}/t/m/Portada.png` })[name] ?? null : null),
    setCover: async (_a, program, path) => ((o.programs ?? ['la mesa']).includes(program.trim().toLowerCase()) ? (set.push([program, path]), true) : false),
    link: async (path) => `https://firmado/${path}`,
    agentBySlug: async (_org, slug) => (slug === 'productor' ? agent.id : null),
  };
  return { s, set };
}

describe('poner_portada', () => {
  it('sets the agent’s programme’s cover to the image in its chat by that name, with or without imagen:', async () => {
    const { s, set } = store();
    const tools = coverTools(s, agent);
    expect(tools.writes(SET_COVER, {})).toBe(false);
    expect(await tools.run(SET_COVER, { programa: 'La Mesa', imagen: 'imagen:Portada.png' })).toEqual({ content: 'Hecho: «Portada.png» es la portada de «La Mesa».', isError: false });
    expect(set).toEqual([['La Mesa', `${ORG}/t/m/Portada.png`]]);
  });

  it('refuses an image it can’t find, a programme it doesn’t have, and missing fields, setting nothing', async () => {
    const { s, set } = store();
    const tools = coverTools(s, agent);
    expect(await tools.run(SET_COVER, { programa: 'La Mesa', imagen: 'Otra.png' })).toMatchObject({ isError: true, content: expect.stringContaining('No encuentro') });
    expect(await tools.run(SET_COVER, { programa: 'Otro', imagen: 'Portada.png' })).toMatchObject({ isError: true, content: expect.stringContaining('ningún programa') });
    expect(await tools.run(SET_COVER, { imagen: 'Portada.png' })).toMatchObject({ isError: true });
    expect(set).toEqual([]);
  });

  it('a store that throws tells the agent it failed, never what it threw', async () => {
    const { s } = store();
    s.setCover = async () => {
      throw new Error('secret detail');
    };
    const out = await coverTools(s, agent).run(SET_COVER, { programa: 'La Mesa', imagen: 'Portada.png' });
    expect(out.isError).toBe(true);
    expect(out.content).not.toContain('secret');
  });
});

describe('a card’s own image', () => {
  it('links the newest image of the agent named on the card, and nothing for another or an unknown one', async () => {
    const { s } = store();
    const link = ownImageLinks(s);
    expect(await link(ORG, 'productor', 'Portada.png')).toBe(`https://firmado/${ORG}/t/m/Portada.png`);
    expect(await link(ORG, 'productor', 'Nada.png')).toBeNull();
    expect(await link(ORG, 'legal', 'Portada.png')).toBeNull();
  });
});
