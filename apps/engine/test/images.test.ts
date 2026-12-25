// Generated images (images.ts, agent-images.md) against fakes of the store and the makers' HTTP: which maker an
// organisation gets, the cap, a failure freeing its place, what each maker is asked and how its answer is read, and the
// tools in a chat and in a run. images.db.test.ts holds the store to the real tables.

import { describe, expect, it } from 'vitest';
import type { ChatAgent } from '../src/chat';
import {
  generate,
  GENERATE_IMAGE,
  googleImageMaker,
  type HttpCall,
  type ImageDeps,
  ImageRefusal,
  imageTools,
  type MadeImage,
  makerFor,
  openAiImageMaker,
  readImageRequest,
  runImageTools,
} from '../src/images';

const ORG = '10000000-0000-0000-0000-000000000001';
const agent: ChatAgent = { id: '20000000-0000-0000-0000-000000000001', orgId: ORG, name: 'Productor', ghost: 'base', department: 'marketing' };
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
const b64 = Buffer.from(PNG).toString('base64');

interface Seen {
  claims: { maker: string; model: string; prompt: string }[];
  finished: [string, unknown][];
  posted: { threadId: string; title: string; image: MadeImage }[];
  calls: { url: string; headers: Record<string, string>; body: unknown }[];
}

const googleAnswer = (mimeType: string) => ({ status: 200, data: { candidates: [{ content: { parts: [{ inlineData: { mimeType, data: b64 } }] } }] } });

function deps(o: { project?: string | null; cap?: number; used?: number; key?: string | null; token?: string | null; answer?: { status: number; data: unknown } } = {}) {
  const seen: Seen = { claims: [], finished: [], posted: [], calls: [] };
  let used = o.used ?? 0;
  const cap = o.cap ?? 20;
  const call: HttpCall = async (url, init) => {
    seen.calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return o.answer ?? (url.includes('openai') ? { status: 200, data: { data: [{ b64_json: b64 }] } } : { status: 200, data: { candidates: [{ content: { parts: [{ text: 'aquí' }, { inlineData: { mimeType: 'image/png', data: b64 } }] } }] } });
  };
  const d: ImageDeps = {
    call,
    cloudToken: async () => (o.token === undefined ? 'tok' : o.token),
    store: {
      settings: async () => ({ project: o.project === undefined ? 'ordago-agents' : o.project, dailyCap: cap }),
      async claim(_org, _agent, maker, prompt) {
        if (used >= cap) return null;
        used++;
        seen.claims.push({ maker: maker.maker, model: maker.model, prompt });
        return `claim-${used}`;
      },
      async finish(id, outcome) {
        seen.finished.push([id, outcome]);
        if (outcome === 'failed') used--;
      },
      openAiKey: async () => o.key ?? null,
      async post(_agent, threadId, image, title) {
        seen.posted.push({ threadId, title, image });
        return `documents/${ORG}/${threadId}/x.png`;
      },
    },
  };
  return { d, seen };
}

describe('which maker an organisation gets', () => {
  it('Google in the project an owner named, as the organisation’s account', async () => {
    const { d } = deps();
    const maker = await makerFor(d, ORG);
    expect([maker.maker, maker.model]).toEqual(['google', 'gemini-2.5-flash-image']);
  });

  it('with no project, its own OpenAI key', async () => {
    const { d } = deps({ project: null, key: 'sk-x' });
    expect((await makerFor(d, ORG)).maker).toBe('openai');
  });

  it('neither: a refusal that says what to set up, and offers a collage meanwhile', async () => {
    const { d } = deps({ project: null });
    await expect(makerFor(d, ORG)).rejects.toThrow(/settings_images[\s\S]*collage/);
  });

  it('a project but no Google Cloud account yet: a refusal, never another maker', async () => {
    const { d } = deps({ token: null, key: 'sk-x' });
    await expect(makerFor(d, ORG)).rejects.toBeInstanceOf(ImageRefusal);
  });
});

describe('generating under the cap', () => {
  const req = { prompt: 'Una portada morada', aspect: '1:1' as const, format: 'png' as const, title: 'Portada' };

  it('claims a place with the maker and prompt, makes it, keeps it, and marks it done where it is kept', async () => {
    const { d, seen } = deps();
    const image = await generate(d, agent, req, async () => 'documents/a/b.png');
    expect(image.bytes).toEqual(PNG);
    expect(seen.claims).toEqual([{ maker: 'google', model: 'gemini-2.5-flash-image', prompt: 'Una portada morada' }]);
    expect(seen.finished).toEqual([['claim-1', { storedAt: 'documents/a/b.png' }]]);
  });

  it('past the day’s cap: refused, and the maker never asked', async () => {
    const { d, seen } = deps({ cap: 2, used: 2 });
    await expect(generate(d, agent, req, async () => 'x')).rejects.toThrow(/las 2 imágenes/);
    expect(seen.calls).toEqual([]);
  });

  it('a maker that fails frees the place, and the failure is not hidden', async () => {
    const { d, seen } = deps({ cap: 1, answer: { status: 500, data: {} } });
    await expect(generate(d, agent, req, async () => 'x')).rejects.toThrow('vertex answered 500');
    expect(seen.finished).toEqual([['claim-1', 'failed']]);
    // The place is free again.
    const ok = deps({ cap: 1 });
    await expect(generate(ok.d, agent, req, async () => 'x')).resolves.toBeTruthy();
  });

  it('marking it done failing still hands the image over: it exists, and its place stays taken', async () => {
    const { d, seen } = deps();
    d.store.finish = async (id, outcome) => {
      seen.finished.push([id, outcome]);
      throw new Error('db down');
    };
    await expect(generate(d, agent, req, async () => 'documents/a.png')).resolves.toMatchObject({ bytes: PNG });
    expect(seen.finished).toEqual([['claim-1', { storedAt: 'documents/a.png' }]]);
  });

  it('keeping it failing frees the place too', async () => {
    const { d, seen } = deps();
    await expect(
      generate(d, agent, req, async () => {
        throw new Error('bucket down');
      }),
    ).rejects.toThrow('bucket down');
    expect(seen.finished).toEqual([['claim-1', 'failed']]);
  });
});

describe('what each maker is asked', () => {
  it('Google: the EU region, the project, the aspect, as the account’s token', async () => {
    const { d, seen } = deps();
    const maker = googleImageMaker(d.call!, 'tok', 'ordago-agents');
    const out = await maker.make('Un gato', '9:16', 'png');
    expect(out).toEqual({ bytes: PNG, mediaType: 'image/png' });
    expect(seen.calls[0]!.url).toBe('https://europe-west4-aiplatform.googleapis.com/v1/projects/ordago-agents/locations/europe-west4/publishers/google/models/gemini-2.5-flash-image:generateContent');
    expect(seen.calls[0]!.headers.Authorization).toBe('Bearer tok');
    expect(seen.calls[0]!.body).toMatchObject({ contents: [{ parts: [{ text: 'Un gato' }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '9:16' } } });
    expect(seen.calls[0]!.body).not.toHaveProperty('generationConfig.imageConfig.imageOutputOptions');
  });

  it('Google asked for a jpg: JPEG in the request, and what it answers with is what it is', async () => {
    const { d, seen } = deps({ answer: googleAnswer('image/jpeg') });
    expect((await googleImageMaker(d.call!, 'tok', 'ordago-agents').make('Un gato', '1:1', 'jpg')).mediaType).toBe('image/jpeg');
    expect(seen.calls[0]!.body).toMatchObject({ generationConfig: { imageConfig: { aspectRatio: '1:1', imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: 90 } } } });
    // A model that ignores the format still hands over a PNG named as one.
    expect((await googleImageMaker(deps().d.call!, 'tok', 'ordago-agents').make('Un gato', '1:1', 'jpg')).mediaType).toBe('image/png');
  });

  it('a Google model that refuses the format is asked once more without it, and a PNG request never twice', async () => {
    const { d, seen } = deps();
    const refusing: HttpCall = async (url, init) => {
      const res = await d.call!(url, init);
      return init.body.includes('imageOutputOptions') ? { status: 400, data: {} } : res;
    };
    expect((await googleImageMaker(refusing, 'tok', 'p').make('Un gato', '1:1', 'jpg')).mediaType).toBe('image/png');
    expect(seen.calls).toHaveLength(2);
    const bad = deps({ answer: { status: 400, data: {} } });
    await expect(googleImageMaker(bad.d.call!, 'tok', 'p').make('Un gato', '1:1', 'png')).rejects.toThrow('vertex answered 400');
    expect(bad.seen.calls).toHaveLength(1);
  });

  it('Google refusing the account: the agent hears which role to ask for', async () => {
    const { d } = deps({ answer: { status: 403, data: {} } });
    await expect(googleImageMaker(d.call!, 'tok', 'ordago-agents').make('x', '1:1', 'png')).rejects.toThrow(/roles\/aiplatform.user/);
  });

  it('Google answering with no image: a refusal to reword it', async () => {
    const { d } = deps({ answer: { status: 200, data: { candidates: [{ content: { parts: [{ text: 'no' }] } }] } } });
    await expect(googleImageMaker(d.call!, 'tok', 'p-1234').make('x', '1:1', 'png')).rejects.toBeInstanceOf(ImageRefusal);
  });

  it('OpenAI: its model and a size for the aspect, with the organisation’s key', async () => {
    const { d, seen } = deps();
    await openAiImageMaker(d.call!, 'sk-x').make('Un perro', '16:9', 'png');
    expect(seen.calls[0]!.headers.Authorization).toBe('Bearer sk-x');
    expect(seen.calls[0]!.body).toEqual({ model: 'gpt-image-2.6-flare', prompt: 'Un perro', size: '1536x1024', quality: 'medium', n: 1 });
  });

  it('OpenAI asked for a jpg: JPEG in the request and in what comes back', async () => {
    const { d, seen } = deps();
    expect(await openAiImageMaker(d.call!, 'sk-x').make('Un perro', '1:1', 'jpg')).toEqual({ bytes: PNG, mediaType: 'image/jpeg' });
    expect(seen.calls[0]!.body).toMatchObject({ output_format: 'jpeg', output_compression: 90 });
  });
});

describe('the request', () => {
  it('needs a description, takes a known aspect, and a title without slashes', () => {
    expect(() => readImageRequest({})).toThrow(ImageRefusal);
    expect(() => readImageRequest({ descripcion: 'x', proporcion: '2:1' })).toThrow(ImageRefusal);
    expect(() => readImageRequest({ descripcion: 'x'.repeat(4001) })).toThrow(ImageRefusal);
    expect(readImageRequest({ descripcion: ' Una portada ', titulo: 'La/Mesa' })).toEqual({ prompt: 'Una portada', aspect: '1:1', format: 'png', title: 'La-Mesa' });
    expect(readImageRequest({ descripcion: 'x', formato: 'jpg' }).format).toBe('jpg');
    expect(() => readImageRequest({ descripcion: 'x', formato: 'gif' })).toThrow(/formato/);
  });
});

describe('the tools', () => {
  it('in a chat, the image lands in the conversation, and a refusal is the agent’s to read', async () => {
    const { d, seen } = deps();
    const tools = imageTools(d, agent, 'thread-1');
    expect(tools.writes(GENERATE_IMAGE, {})).toBe(false);
    const out = await tools.run(GENERATE_IMAGE, { descripcion: 'Portada de La Mesa', titulo: 'Portada La Mesa' });
    expect(out).toEqual({ content: 'Hecha: «Portada La Mesa.png» está en esta conversación.', isError: false });
    expect(seen.posted.map((p) => [p.threadId, p.title])).toEqual([['thread-1', 'Portada La Mesa']]);
    expect(await tools.run(GENERATE_IMAGE, {})).toMatchObject({ isError: true, content: expect.stringContaining('descripcion') });
  });

  it('a jpg is a jpg by name, in the chat and in a run: an agent sets a cover by that name', async () => {
    const answer = googleAnswer('image/jpeg');
    const input = { descripcion: 'x', titulo: 'Portada', formato: 'jpg' };
    const chat = deps({ answer });
    expect((await imageTools(chat.d, agent, 't').run(GENERATE_IMAGE, input)).content).toContain('«Portada.jpg»');
    expect(chat.seen.posted[0]!.image.mediaType).toBe('image/jpeg');
    expect(await runImageTools(deps({ answer }).d, agent, 'run-1').run(GENERATE_IMAGE, input)).toMatchObject({ file: { name: 'Portada.jpg' } });
  });

  it('a maker that throws tells the agent it failed, never what it threw', async () => {
    const { d } = deps({ answer: { status: 500, data: { error: 'secret detail' } } });
    const out = await imageTools(d, agent, 't').run(GENERATE_IMAGE, { descripcion: 'x' });
    expect(out.isError).toBe(true);
    expect(out.content).not.toContain('500');
  });

  it('in a run, the image is handed over as a file and nothing is posted', async () => {
    const { d, seen } = deps();
    const out = await runImageTools(d, agent, 'run-1').run(GENERATE_IMAGE, { descripcion: 'x', titulo: 'Portada' });
    expect(out).toMatchObject({ isError: false, file: { name: 'Portada.png', bytes: PNG } });
    expect(seen.posted).toEqual([]);
    expect(seen.finished).toEqual([['claim-1', { storedAt: 'run run-1: Portada.png' }]]);
  });
});
