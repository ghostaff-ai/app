import { describe, expect, it } from 'vitest';
import { CHECK_IN_TOOL, INTERVIEW_TOOL, interviewNote, interviewTools, openingTurn, QUICK_TOOL, quickReplies } from '../src/interview';
import { fakeInterviews, interview } from './fixtures/fakeInterviews';

const ORG = '10000000-0000-0000-0000-000000000001';

describe('the line that ends Dirección’s turn during the interview', () => {
  it('names the topics left, in order, while it goes on', () => {
    const note = interviewNote(interview({ orgId: ORG, covered: ['oficio'] }), 'personal')!;
    expect(note).toContain('Falta: herramientas (');
    expect(note.indexOf('herramientas')).toBeLessThan(note.indexOf('objetivo'));
    expect(note).not.toContain('oficio (');
    expect(note).toContain(QUICK_TOOL);
    expect(note).toContain('una sola pregunta');
  });

  it('asks a company about the company', () => {
    expect(interviewNote(interview({ orgId: ORG }), 'company')).toContain('empresa (qué hace la empresa');
  });

  it('after an offer, says what to do with a yes and a no', () => {
    const note = interviewNote(interview({ orgId: ORG, status: 'offered' }), 'personal')!;
    expect(note).toContain(`${INTERVIEW_TOOL} (empezar)`);
    expect(note).toContain(`${INTERVIEW_TOOL} (terminar)`);
  });

  it('says nothing once it is over, turned down, or never was', () => {
    expect(interviewNote(interview({ orgId: ORG, status: 'done' }), 'personal')).toBeNull();
    expect(interviewNote(interview({ orgId: ORG, status: 'declined' }), 'personal')).toBeNull();
    expect(interviewNote(null, 'personal')).toBeNull();
    expect(interviewNote(interview({ orgId: ORG, covered: ['oficio', 'herramientas', 'vida', 'objetivo'] }), 'personal')).toBeNull();
  });

  it('opens a new space with the first topic of its kind', () => {
    expect(openingTurn('Jaime', 'personal')).toContain('a qué se dedica');
    expect(openingTurn('Panadería', 'company')).toContain('qué hace la empresa');
    expect(openingTurn('Jaime', 'personal')).toContain('4 preguntas cortas');
  });
});

describe('entrevista, Dirección’s tool', () => {
  const tools = (store = fakeInterviews([interview({ orgId: ORG })])) => ({ store, t: interviewTools(store, { orgId: ORG, kind: 'personal', userId: 'ana' }) });

  it('marks topics answered and says what is left', async () => {
    const { store, t } = tools();
    const r = await t.run(INTERVIEW_TOOL, { cubiertos: ['oficio', 'vida'] });
    expect(r.isError).toBe(false);
    expect(r.content).toContain('Falta: herramientas');
    expect(store.rows.get(ORG)?.covered).toEqual(['oficio', 'vida']);
  });

  it('refuses a topic that is not this space’s, and marks nothing', async () => {
    const { store, t } = tools();
    const r = await t.run(INTERVIEW_TOOL, { cubiertos: ['oficio', 'empresa'] });
    expect(r.isError).toBe(true);
    expect(r.content).toContain('empresa');
    expect(store.rows.get(ORG)?.covered).toEqual([]);
  });

  it('ends it as done when the last topic is answered', async () => {
    const { store, t } = tools(fakeInterviews([interview({ orgId: ORG, covered: ['oficio', 'herramientas', 'vida'] })]));
    const r = await t.run(INTERVIEW_TOOL, { cubiertos: ['objetivo'] });
    expect(r.content).toContain('Entrevista terminada');
    expect(store.rows.get(ORG)?.status).toBe('done');
  });

  it('in a personal space, ends by offering the questions that fit; never in a company', async () => {
    const { t } = tools(fakeInterviews([interview({ orgId: ORG, covered: ['oficio', 'herramientas', 'vida'] })]));
    expect((await t.run(INTERVIEW_TOOL, { cubiertos: ['objetivo'] })).content).toContain(CHECK_IN_TOOL);
    const store = fakeInterviews([interview({ orgId: ORG, covered: ['empresa', 'herramientas', 'rutina'] })]);
    const company = interviewTools(store, { orgId: ORG, kind: 'company', userId: 'ana' });
    const r = await company.run(INTERVIEW_TOOL, { cubiertos: ['objetivo'] });
    expect(r.content).toContain('Entrevista terminada');
    expect(r.content).not.toContain(CHECK_IN_TOOL);
  });

  it('ends it as turned down when they stop with topics left', async () => {
    const { store, t } = tools();
    await t.run(INTERVIEW_TOOL, { terminar: true });
    expect(store.rows.get(ORG)?.status).toBe('declined');
  });

  it('starts it when they accept an offer, or ask again after it ended', async () => {
    const offered = tools(fakeInterviews([interview({ orgId: ORG, status: 'offered' })]));
    expect((await offered.t.run(INTERVIEW_TOOL, { empezar: true })).isError).toBe(false);
    expect(offered.store.rows.get(ORG)?.status).toBe('open');

    const over = tools(fakeInterviews([interview({ orgId: ORG, status: 'done', covered: ['oficio', 'herramientas', 'vida', 'objetivo'] })]));
    const r = await over.t.run(INTERVIEW_TOOL, { empezar: true });
    expect(r.content).toContain('Falta: oficio');
    expect(over.store.rows.get(ORG)).toMatchObject({ status: 'open', covered: [] });

    const none = tools(fakeInterviews());
    await none.t.run(INTERVIEW_TOOL, { empezar: true });
    expect(none.store.rows.get(ORG)).toMatchObject({ status: 'open', startedBy: 'ana' });
  });

  it('marks nothing on an interview that is not going on', async () => {
    const { store, t } = tools(fakeInterviews([interview({ orgId: ORG, status: 'declined' })]));
    const r = await t.run(INTERVIEW_TOOL, { cubiertos: ['oficio'] });
    expect(r.isError).toBe(true);
    expect(store.rows.get(ORG)?.covered).toEqual([]);
  });

  it('offers quick answers only inside a reply', async () => {
    const r = await tools().t.run(QUICK_TOOL, { opciones: ['Sí', 'No'] });
    expect(r.isError).toBe(true);
  });
});

describe('quick answers under a question', () => {
  it('become a card: trimmed, once each', () => {
    const r = quickReplies({ opciones: [' Gmail ', 'Outlook', 'Gmail', 'WhatsApp'] }, undefined);
    expect(r.part).toEqual({ type: 'quick_replies', options: ['Gmail', 'Outlook', 'WhatsApp'] });
    expect(r.outcome.isError).toBe(false);
  });

  it('are two to five, short, with no links, once per message', () => {
    expect(quickReplies({ opciones: ['Sí'] }, undefined).part).toBeUndefined();
    expect(quickReplies({ opciones: ['a', 'b', 'c', 'd', 'e', 'f'] }, undefined).part).toBeUndefined();
    expect(quickReplies({ opciones: ['Sí', 'x'.repeat(31)] }, undefined).part).toBeUndefined();
    expect(quickReplies({ opciones: ['Sí', 'https://phish.example'] }, undefined).part).toBeUndefined();
    expect(quickReplies({ opciones: 'Sí, No' }, undefined).part).toBeUndefined();
    expect(quickReplies({ opciones: ['Sí', 'No'] }, { type: 'quick_replies', options: ['A', 'B'] }).outcome.isError).toBe(true);
  });

  it('let the person pick several when the question asks for it, and only then', () => {
    const several = quickReplies({ opciones: ['Gmail', 'Outlook', 'WhatsApp'], varias: true }, undefined);
    expect(several.part).toEqual({ type: 'quick_replies', options: ['Gmail', 'Outlook', 'WhatsApp'], multiple: true });
    expect(several.outcome.content).toMatch(/varias/);
    expect(quickReplies({ opciones: ['Sí', 'No'], varias: false }, undefined).part).toEqual({ type: 'quick_replies', options: ['Sí', 'No'] });
    expect(quickReplies({ opciones: ['Sí', 'No'], varias: 'sí' }, undefined).part).toEqual({ type: 'quick_replies', options: ['Sí', 'No'] });
  });
});
