// Programme covers (docs/plans/ongoing/agent-images.md, slice 3). When a programme has its first episode, its agent
// makes a cover (the `diseno` skill), posts it in its chat, and asks for it with a decision whose card shows it
// (`medios: [imagen:<name>]`, signed here for the card). Once a person says yes, the agent sets it with
// `poner_portada`. A person changes it later in the app (set_program_cover). The image stays where the agent posted
// it; whoever sees the programme may read it (can_read_document).

import { LINK_SECONDS } from './cardMedia';
import type { ChatAgent } from './chat';
import { FILES_BUCKET } from './files';
import { log } from './log';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type AgentTools, step, type ToolSpec } from './tools';

export const SET_COVER = 'poner_portada';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export interface CoverStore {
  /** The newest image named `name` the agent posted in its chats: where it is kept, or null. */
  agentImage(orgId: string, agentId: string, name: string): Promise<string | null>;
  /** Gives the agent's programme named `program` the cover at `path`; false when it has no such programme. */
  setCover(agent: ChatAgent, program: string, path: string): Promise<boolean>;
  /** A link to the image at `path` that ends in an hour. */
  link(path: string): Promise<string>;
  /** The agent's id from its slug, in its organisation; null when there is none. */
  agentBySlug(orgId: string, slug: string): Promise<string | null>;
}

class CoverRefusal extends Error {}

export interface CoverRequest {
  program: string;
  image: string;
}

export function readCoverRequest(raw: unknown): CoverRequest {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const program = typeof r.programa === 'string' ? r.programa.trim() : '';
  const image = typeof r.imagen === 'string' ? r.imagen.trim().replace(/^imagen:/, '') : '';
  if (!program || program.length > 80) throw new CoverRefusal('`programa` es el nombre del programa, como lo publicas.');
  if (!image || image.length > 200) throw new CoverRefusal('`imagen` es el nombre de la imagen en tu chat (Portada La Mesa.jpg).');
  return { program, image };
}

const SPEC: ToolSpec = {
  name: SET_COVER,
  description:
    'Pone de portada de uno de tus programas de Escuchar una imagen que ya está en tu chat, por su nombre. ' +
    'La primera portada de un programa la pides antes con pedir_decision, con la imagen en la tarjeta (`medios: ["imagen:<nombre>"]`), y la pones solo si te dicen que sí.',
  input_schema: {
    type: 'object',
    properties: {
      programa: { type: 'string', description: 'El nombre del programa, como lo publicas (La Mesa).' },
      imagen: { type: 'string', description: 'El nombre de la imagen en tu chat (Portada La Mesa.jpg).' },
    },
    required: ['programa', 'imagen'],
  },
};

/** What an agent with programmes reads about covers. */
export const coverLines = (): string[] => [
  `Cuando publiques el primer episodio de un programa, haz su portada (skill \`diseno\`), ponla en tu chat y pide con pedir_decision si vale, con \`medios: ["imagen:<nombre>"]\`; si te dicen que sí, ${SET_COVER}.`,
];

/** The tool, in a chat and in a run alike: it changes only Ghostaff, so no approval card. */
export function coverTools(store: CoverStore, agent: ChatAgent): AgentTools {
  return {
    specs: [SPEC],
    accounts: [],
    stepFor: () => step('Poniendo una portada', 'files'),
    writes: (name) => name !== SET_COVER,
    actionFor: () => 'Poner una portada',
    async run(name, input) {
      if (name !== SET_COVER) return { content: `No existe la herramienta ${name}.`, isError: true };
      try {
        const req = readCoverRequest(input);
        const path = await store.agentImage(agent.orgId, agent.id, req.image);
        if (!path) return { content: `No encuentro «${req.image}» en tu chat: usa el nombre que tiene la imagen allí.`, isError: true };
        if (!(await store.setCover(agent, req.program, path))) return { content: `No tienes ningún programa «${req.program}»: usa el nombre con el que publicas sus episodios.`, isError: true };
        return { content: `Hecho: «${req.image}» es la portada de «${req.program}».`, isError: false };
      } catch (e) {
        if (e instanceof CoverRefusal) return { content: e.message, isError: true };
        log.error('engine.covers.tool.failed', { error: e });
        return { content: 'No he podido poner la portada ahora. Dilo tal cual y no digas que está puesta.', isError: true };
      }
    },
  };
}

/** The card's own-image links (cardMedia.ts `ownImage`): the agent by its slug, its newest image by that name. */
export function ownImageLinks(store: CoverStore): (orgId: string, agentSlug: string, name: string) => Promise<string | null> {
  return async (orgId, agentSlug, name) => {
    const agentId = await store.agentBySlug(orgId, agentSlug);
    const path = agentId && (await store.agentImage(orgId, agentId, name));
    return path ? store.link(path) : null;
  };
}

export function supabaseCoverStore(admin: SupabaseClient): CoverStore {
  return {
    async agentImage(orgId, agentId, name) {
      const { data, error } = await admin
        .from('messages')
        .select('parts')
        .eq('org_id', orgId)
        .eq('author_kind', 'agent')
        .eq('author_agent', agentId)
        .is('deleted_at', null)
        .contains('parts', JSON.stringify([{ type: 'document', name }]))
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      const part = ((data?.[0]?.parts ?? []) as { type?: string; name?: string; path?: string; mediaType?: string }[]).find(
        (p) => p.type === 'document' && p.name === name && IMAGE_TYPES.includes(p.mediaType ?? '') && p.path?.startsWith(`${orgId}/`),
      );
      return part?.path ?? null;
    },
    async setCover(agent, program, path) {
      const { data, error } = await admin
        .from('programs')
        .update({ cover: path, updated_at: new Date().toISOString() })
        .eq('agent_id', agent.id)
        .eq('org_id', agent.orgId)
        .eq('key', program.trim().toLowerCase())
        .select('id');
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async link(path) {
      const { data, error } = await admin.storage.from(FILES_BUCKET).createSignedUrl(path, LINK_SECONDS);
      if (error) throw error;
      return data.signedUrl;
    },
    async agentBySlug(orgId, slug) {
      const { data, error } = await admin.from('agents').select('id').eq('org_id', orgId).eq('slug', slug).maybeSingle<{ id: string }>();
      if (error) throw error;
      return data?.id ?? null;
    },
  };
}
