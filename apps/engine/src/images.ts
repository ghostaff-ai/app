// Agents make images (docs/plans/ongoing/agent-images.md). `generar_imagen` asks an image model for one picture from a
// description: Google's on Vertex AI in an EU region, as the organisation's own Google Cloud account (cloudAccounts.ts)
// in the project an owner named (image_settings); or, with no project named, OpenAI's with the organisation's own key.
// Nothing here works only with one maker: both sit behind ImageMaker.
//
// Every image takes a place under the organisation's daily cap first (claim_image_generation, one lock per
// organisation), and is kept with how it was made: maker, model, prompt. A chat agent gets it in its chat as a picture;
// a run gets it as a file beside its work (runTools.ts), to use in a collage or put in ~/outbox/.
//
// A collage from real pictures needs no model: a run lays out a page and saves it with chromium (the `diseño` skill).
// The tool says so, so an agent generates only when no picture fits or a person asked for one.

import { randomUUID } from 'node:crypto';
import type { DocumentPart } from '@ghostaff/shared';
import { getImageSettings, type ImageSettings } from '@ghostaff/shared/services';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatAgent } from './chat';
import { FILES_BUCKET, keyName, safeName } from './files';
import { log, nameOnly } from './log';
import { imageSize } from './runOutbox';
import { type AgentTools, step, type ToolSpec } from './tools';

/** Google's image model served in the EU (checked on 2026-12-18: europe-west1 and europe-west4 answer; the Gemini 3 image models are served only globally). */
export const GOOGLE_IMAGE_MODEL = process.env.ENGINE_IMAGE_MODEL || 'gemini-2.5-flash-image';
export const GOOGLE_IMAGE_REGION = 'europe-west4';
/** Its fast model for everyday pictures. «medium» rather than «auto»: about 0.03–0.04 $ an image, and never the dearer grades. */
export const OPENAI_IMAGE_MODEL = 'gpt-image-2.6-flare';
const OPENAI_QUALITY = 'medium';

export const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;
export type Aspect = (typeof ASPECTS)[number];

/** What a photo-like image is asked for in: several times smaller than PNG, which stays for text, logos and transparency. */
export const FORMATS = ['jpg', 'png'] as const;
export type ImageFormat = (typeof FORMATS)[number];
const JPEG_QUALITY = 90;

const MAX_PROMPT = 4000;
const MAX_TITLE = 80;

/** A failure the agent hears, in words it can act on. */
export class ImageRefusal extends Error {}

export interface MadeImage {
  bytes: Uint8Array;
  mediaType: 'image/png' | 'image/jpeg';
}

/** One maker's image model. */
export interface ImageMaker {
  maker: 'google' | 'openai';
  model: string;
  make(prompt: string, aspect: Aspect, format: ImageFormat): Promise<MadeImage>;
}

/** What a maker's HTTP call returns: a status and the parsed body. */
export type HttpCall = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string }) => Promise<{ status: number; data: unknown }>;

export const httpCall: HttpCall = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  return { status: res.status, data };
};

/** Google's model on Vertex AI, as `token` (the organisation's account), in `project`. */
export function googleImageMaker(call: HttpCall, token: string, project: string, model = GOOGLE_IMAGE_MODEL, region = GOOGLE_IMAGE_REGION): ImageMaker {
  return {
    maker: 'google',
    model,
    async make(prompt, aspect, format) {
      const url = `https://${region}-aiplatform.googleapis.com/v1/projects/${project}/locations/${region}/publishers/google/models/${model}:generateContent`;
      const ask = (output: object) =>
        call(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect, ...output } },
          }),
        });
      let res = await ask(format === 'jpg' ? { imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: JPEG_QUALITY } } : {});
      if (res.status === 400 && format === 'jpg') {
        // Google documents the output format for its image models without naming them: one that refuses it still makes its PNG.
        log.warn('engine.images.jpeg.refused', { model });
        res = await ask({});
      }
      if (res.status === 403 || res.status === 401) {
        throw new ImageRefusal(
          `Google no deja a la cuenta de Google Cloud de la organización generar imágenes en el proyecto ${project}. ` +
            'Pide a una persona que le dé el rol «Vertex AI User» (roles/aiplatform.user) en ese proyecto; la dirección de la cuenta está en Conexiones.',
        );
      }
      if (res.status === 404) throw new ImageRefusal(`El proyecto ${project} no existe o no tiene Vertex AI activado. Pide a una persona que lo revise.`);
      if (res.status !== 200) throw new Error(`vertex answered ${res.status}`);
      const parts = ((res.data as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[] })?.candidates?.[0]?.content?.parts ?? []).filter(
        (p) => p.inlineData?.data,
      );
      const image = parts[0]?.inlineData;
      if (!image?.data) throw new ImageRefusal('El modelo no ha devuelto ninguna imagen: suele ser porque la descripción pide algo que no genera. Cámbiala y prueba otra vez.');
      return { bytes: new Uint8Array(Buffer.from(image.data, 'base64')), mediaType: image.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png' };
    },
  };
}

const OPENAI_SIZES: Record<Aspect, string> = { '1:1': '1024x1024', '16:9': '1536x1024', '4:3': '1536x1024', '9:16': '1024x1536', '3:4': '1024x1536' };

/** OpenAI's model, with the organisation's own key. */
export function openAiImageMaker(call: HttpCall, key: string, model = OPENAI_IMAGE_MODEL): ImageMaker {
  return {
    maker: 'openai',
    model,
    async make(prompt, aspect, format) {
      const output = format === 'jpg' ? { output_format: 'jpeg', output_compression: JPEG_QUALITY } : {};
      const res = await call('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, size: OPENAI_SIZES[aspect], quality: OPENAI_QUALITY, n: 1, ...output }),
      });
      if (res.status === 401 || res.status === 403) throw new ImageRefusal('OpenAI no acepta la clave de la organización para generar imágenes. Pide a una persona que la revise en Conexiones.');
      if (res.status === 400) throw new ImageRefusal('OpenAI no ha generado esa imagen: suele ser por lo que pide la descripción. Cámbiala y prueba otra vez.');
      if (res.status !== 200) throw new Error(`openai answered ${res.status}`);
      const b64 = (res.data as { data?: { b64_json?: string }[] })?.data?.[0]?.b64_json;
      if (!b64) throw new Error('openai returned no image');
      return { bytes: new Uint8Array(Buffer.from(b64, 'base64')), mediaType: format === 'jpg' ? 'image/jpeg' : 'image/png' };
    },
  };
}

/** The tables, the organisation's makers and the chat, with the service role. */
export interface ImageStore {
  settings(orgId: string): Promise<ImageSettings>;
  /** A place under today's cap, or null when it is full. */
  claim(orgId: string, agentId: string, maker: ImageMaker, prompt: string): Promise<string | null>;
  finish(id: string, outcome: { storedAt: string } | 'failed'): Promise<void>;
  /** The organisation's OpenAI key, if it connected one. */
  openAiKey(orgId: string): Promise<string | null>;
  /** The image as the agent's picture in `threadId`; returns where it is kept («<bucket>/<path>»). */
  post(agent: ChatAgent, threadId: string, image: MadeImage, title: string): Promise<string>;
}

export interface ImageDeps {
  store: ImageStore;
  /** A token as the organisation's Google Cloud account, or null when it has none. */
  cloudToken(orgId: string): Promise<string | null>;
  call?: HttpCall;
}

/** The maker an organisation's images come from, or why none. */
export async function makerFor(deps: ImageDeps, orgId: string): Promise<ImageMaker> {
  const call = deps.call ?? httpCall;
  const settings = await deps.store.settings(orgId);
  if (settings.project) {
    let token: string | null;
    try {
      token = await deps.cloudToken(orgId);
    } catch (e) {
      log.warn('engine.images.token.failed', { orgId, error: nameOnly(e) });
      token = null;
    }
    if (!token) throw new ImageRefusal('La organización aún no tiene cuenta de Google Cloud en Ghostaff: una persona la crea en Conexiones › Google Cloud.');
    return googleImageMaker(call, token, settings.project);
  }
  const key = await deps.store.openAiKey(orgId);
  if (key) return openAiImageMaker(call, key);
  throw new ImageRefusal(
    'La organización no tiene dónde generar imágenes: falta un proyecto de Google Cloud (pídeselo a Dirección, settings_images) o una cuenta de OpenAI en Conexiones. ' +
      'Mientras, puedes hacer un collage con fotos reales.',
  );
}

export interface ImageRequest {
  prompt: string;
  aspect: Aspect;
  format: ImageFormat;
  title: string;
}

export function readImageRequest(raw: unknown): ImageRequest {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const prompt = typeof r.descripcion === 'string' ? r.descripcion.trim() : '';
  if (!prompt) throw new ImageRefusal('Falta `descripcion`: lo que debe tener la imagen.');
  if (prompt.length > MAX_PROMPT) throw new ImageRefusal(`\`descripcion\` pasa de ${MAX_PROMPT} caracteres.`);
  const aspect = (r.proporcion ?? '1:1') as Aspect;
  if (!ASPECTS.includes(aspect)) throw new ImageRefusal(`\`proporcion\` es una de ${ASPECTS.join(', ')}.`);
  const format = (r.formato ?? 'png') as ImageFormat;
  if (!FORMATS.includes(format)) throw new ImageRefusal(`\`formato\` es uno de ${FORMATS.join(', ')}.`);
  const title = typeof r.titulo === 'string' && r.titulo.trim() ? r.titulo.trim().replace(/[\\/]/g, '-').slice(0, MAX_TITLE) : 'Imagen';
  return { prompt, aspect, format, title };
}

/** Makes one image under the cap; `keep` stores it and says where. The place is freed when it fails. */
export async function generate(deps: ImageDeps, agent: ChatAgent, req: ImageRequest, keep: (image: MadeImage) => Promise<string>): Promise<MadeImage> {
  const maker = await makerFor(deps, agent.orgId);
  const id = await deps.store.claim(agent.orgId, agent.id, maker, req.prompt);
  if (!id) {
    const { dailyCap } = await deps.store.settings(agent.orgId);
    throw new ImageRefusal(`La organización ya ha generado hoy las ${dailyCap} imágenes que permite al día. Haz un collage con fotos reales, o déjalo para mañana.`);
  }
  let image: MadeImage;
  let storedAt: string;
  try {
    image = await maker.make(req.prompt, req.aspect, req.format);
    storedAt = await keep(image);
  } catch (e) {
    await deps.store.finish(id, 'failed').catch((f: unknown) => log.error('engine.images.finish.failed', { id, error: nameOnly(f) }));
    throw e;
  }
  // The image exists and is kept: a provenance row left «claimed» still counts under the cap, so it is logged, not undone.
  await deps.store.finish(id, { storedAt }).catch((f: unknown) => log.error('engine.images.finish.failed', { id, error: nameOnly(f) }));
  return image;
}

export const GENERATE_IMAGE = 'generar_imagen';

const SPEC: ToolSpec = {
  name: GENERATE_IMAGE,
  description:
    'Genera una imagen nueva con un modelo de imágenes, a partir de una descripción. Cuesta dinero y la organización tiene un máximo al día: ' +
    'si hay fotos reales que sirvan (de la organización, del registro), haz antes un collage con ellas; genera cuando ninguna sirve o te lo piden. ' +
    'Describe la imagen entera: qué sale, el estilo, los colores de la marca, y el texto exacto si debe llevarlo.',
  input_schema: {
    type: 'object',
    properties: {
      descripcion: { type: 'string', description: 'Lo que debe tener la imagen, con detalle.' },
      proporcion: { type: 'string', enum: [...ASPECTS], description: 'Ancho:alto. 1:1 para una portada, 9:16 para una historia, 16:9 para una cabecera.' },
      formato: {
        type: 'string',
        enum: [...FORMATS],
        description: 'jpg para una portada, una foto o una ilustración: pesa mucho menos y se ve antes. png solo si es un logo, es solo texto o necesita fondo transparente.',
      },
      titulo: { type: 'string', description: 'Un nombre corto para la imagen (Portada La Mesa).' },
    },
    required: ['descripcion', 'formato'],
  },
};

/** What an agent reads about images. */
export const imageLines = (): string[] => [
  `Para una imagen (una portada, una pieza), primero mira si hay fotos reales que sirvan y haz un collage con ellas; si no, ${GENERATE_IMAGE} genera una, con un máximo al día por organización.`,
];

const fileName = (title: string, image: MadeImage) => `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'imagen'}.${image.mediaType === 'image/jpeg' ? 'jpg' : 'png'}`;

/** The name a posted image has in the chat. */
const postedName = (title: string, image: MadeImage) => safeName(fileName(title, image));

const failure = (e: unknown): { content: string; isError: true } => {
  if (e instanceof ImageRefusal) return { content: e.message, isError: true };
  log.error('engine.images.tool.failed', { error: nameOnly(e) });
  return { content: 'No he podido generar la imagen ahora. Dilo tal cual y no digas que está hecha.', isError: true };
};

/** The tool in a chat: the image lands in the conversation as the agent's picture. */
export function imageTools(deps: ImageDeps, agent: ChatAgent, threadId: string): AgentTools {
  return {
    specs: [SPEC],
    accounts: [],
    stepFor: () => step('Generando una imagen', 'files'),
    // It changes nothing outside Ghostaff, and the cap is the database's: no approval card.
    writes: (name) => name !== GENERATE_IMAGE,
    actionFor: () => 'Generar una imagen',
    async run(name, input) {
      if (name !== GENERATE_IMAGE) return { content: `No existe la herramienta ${name}.`, isError: true };
      try {
        const req = readImageRequest(input);
        const image = await generate(deps, agent, req, (made) => deps.store.post(agent, threadId, made, req.title));
        // With its extension: that is the name a card (`imagen:<nombre>`) and poner_portada find it by.
        return { content: `Hecha: «${postedName(req.title, image)}» está en esta conversación.`, isError: false };
      } catch (e) {
        return failure(e);
      }
    },
  };
}

/** The tool in a run: the image is handed to the run as a file, which the run posts through its outbox if it wants it seen. */
export function runImageTools(deps: ImageDeps, agent: ChatAgent, runId: string): AgentTools {
  return {
    specs: [SPEC],
    accounts: ['generar_imagen: imágenes nuevas desde una descripción, con un máximo al día'],
    stepFor: () => step('Generando una imagen', 'files'),
    writes: (name) => name !== GENERATE_IMAGE,
    actionFor: () => 'Generar una imagen',
    async run(name, input) {
      if (name !== GENERATE_IMAGE) return { content: `No existe la herramienta ${name}.`, isError: true };
      try {
        const req = readImageRequest(input);
        let name = '';
        const image = await generate(deps, agent, req, async (made) => {
          name = fileName(req.title, made);
          return `run ${runId}: ${name}`;
        });
        return { content: `Hecha: «${req.title}». Para enseñarla, cópiala a ~/outbox/.`, isError: false, file: { name, bytes: image.bytes } };
      } catch (e) {
        return failure(e);
      }
    },
  };
}

export function supabaseImageStore(admin: SupabaseClient, readOpenAiKey: (orgId: string) => Promise<string | null>, opts: { afterAgentWrite?: () => void } = {}): ImageStore {
  return {
    settings: (orgId) => getImageSettings(admin, orgId),
    async claim(orgId, agentId, maker, prompt) {
      const { data, error } = await admin.rpc('claim_image_generation', {
        target_org: orgId,
        target_agent: agentId,
        image_maker: maker.maker,
        image_model: maker.model,
        image_prompt: prompt,
        image_sources: [],
      });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    async finish(id, outcome) {
      const patch = outcome === 'failed' ? { state: 'failed' } : { state: 'done', stored_at: outcome.storedAt };
      const { error } = await admin
        .from('image_generations')
        .update({ ...patch, finished_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    },
    openAiKey: readOpenAiKey,
    async post(agent, threadId, image, title) {
      const id = randomUUID();
      const name = fileName(title, image);
      const path = `${agent.orgId}/${threadId}/${id}/${keyName(name)}`;
      const { error: up } = await admin.storage.from(FILES_BUCKET).upload(path, image.bytes, { contentType: image.mediaType, upsert: false });
      if (up) throw up;
      const size = imageSize(image.bytes, image.mediaType);
      const part: DocumentPart = { type: 'document', path, mediaType: image.mediaType, name: postedName(title, image), size: image.bytes.byteLength, ...(size ?? {}) };
      const now = new Date().toISOString();
      const { error } = await admin.from('messages').insert({
        id,
        thread_id: threadId,
        org_id: agent.orgId,
        author_kind: 'agent',
        author_agent: agent.id,
        author_name: agent.name,
        parts: [part],
        state: 'done',
        ping: 'informa',
        finished_at: now,
      });
      if (error) {
        await admin.storage.from(FILES_BUCKET).remove([path]).catch(() => {});
        throw error;
      }
      const { error: touched } = await admin.from('threads').update({ last_message_at: now }).eq('id', threadId);
      if (touched) log.error('engine.chat.thread.touch.failed', { threadId, error: touched });
      opts.afterAgentWrite?.();
      return `${FILES_BUCKET}/${path}`;
    },
  };
}
