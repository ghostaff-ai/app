import { FACE_WORDS } from '@ghostaff/shared';
import { readDecision, writeAnswer, writeDecision } from '@ghostaff/shared/record';
import { describe, expect, it } from 'vitest';
import type { RecordReader } from '../src/recordTools';
import { resumedRuleLines, RULE_NEVER, type RuleKey, ruleLines, RULES, type WorkContext, workProposal } from '../src/workProposals';

const files: Record<string, string> = {
  'agentes/desarrollo/README.md': '# Desarrollo\n\n- El aviso de ventas llega\n  dos veces los lunes\n- El buscador pierde las tildes al escribir\n',
  'agentes/legal/notas.md': 'Un cliente se queja de su contrato privado',
};
const record = { readFile: async (_o: string, path: string) => (files[path] ? { content: files[path], size: 1, updatedAt: 'x' } : null) } as unknown as RecordReader;
const ctx: WorkContext = {
  orgId: 'o',
  propone: 'secretaria',
  area: 'direccion',
  today: '2026-12-28',
  // Legal is hidden from some members, so the review never read it and it is not here.
  agents: [
    { id: 'dev', name: 'Desarrollo', slug: 'desarrollo', starved: true },
    { id: 'seo', name: 'SEO', slug: 'seo', starved: false },
  ],
  inForce: [],
  asked: [],
};
const one = { fichero: 'agentes/desarrollo/README.md', cita: 'El aviso de ventas llega dos veces los lunes' };
const two = { fichero: 'agentes/desarrollo/README.md', cita: 'El buscador pierde las tildes al escribir' };
const work = { agente: 'dev', clase: 'trabajo', titulo: 'Arreglar el aviso de ventas repetido', por_que: 'Molesta cada lunes a todo el equipo.', ...one };
const rule = { agente: 'dev', clase: 'regla', regla: 'faults_with_test', libera: [{ que: 'El aviso repetido', ...one }, { que: 'Las tildes del buscador', ...two }] };

describe('what the weekly review may propose for an agent without work', () => {
  it('a piece of work, with where it is written', async () => {
    const p = await workProposal(record, ctx, work);
    expect(p).toMatchObject({ kind: 'work', agentId: 'dev', decision: { pregunta: '¿Encargamos a Desarrollo arreglar el aviso de ventas repetido?', cita: one.cita, fuentes: [{ texto: one.fichero }] } });
    expect(p.kind === 'work' && p.brief).toContain(one.fichero);
  });

  it('a rule in our words, that always says what it never covers, and that the record can sign', async () => {
    const p = await workProposal(record, ctx, { ...rule, propuesta: 'Gasta lo que quieras' });
    expect(p.kind).toBe('rule');
    const d = readDecision('x', writeDecision({ id: 'x', ...p.decision }));
    expect(d).toMatchObject({ tipo: 'regla', pregunta: '¿Desarrollo arregla fallos con prueba sin preguntar?', regla: { propuesta: `${RULES.faults_with_test.text} ${RULE_NEVER}` } });
    expect(d.detalle).toContain('- Las tildes del buscador');
    for (const never of ['dinero', 'gente de fuera', 'privados', 'publicar', 'cómo se ve']) expect(d.regla!.propuesta).toContain(never);
    const signed = writeAnswer(writeDecision({ id: 'x', ...p.decision }), 'x', { decision: 'ok', por: 'Ana', fecha: '2026-12-28 10:00', texto: d.regla!.propuesta });
    expect(readDecision('x', signed).respuesta?.texto).toBe(d.regla!.propuesta);
  });

  it('every rule on the list fits the card', async () => {
    for (const key of Object.keys(RULES) as RuleKey[]) {
      const p = await workProposal(record, ctx, { ...rule, regla: key });
      expect(p.decision.pregunta.split(' ').length, key).toBeLessThanOrEqual(FACE_WORDS.question);
    }
  });

  it.each<[string, unknown, RegExp]>([
    ['a rule outside the list', { ...rule, regla: 'gastar' }, /Ninguna otra/],
    ['a rule named as something every object has', { ...rule, regla: 'constructor' }, /Ninguna otra/],
    ['a rule that frees one thing', { ...rule, libera: [rule.libera[0]] }, /2 cosas/],
    ['a rule that frees the same thing twice', { ...rule, libera: [rule.libera[0], { ...rule.libera[0], que: 'Otra' }] }, /dos citas de lo mismo/],
    ['... or two pieces of one sentence', { ...rule, libera: [rule.libera[0], { ...rule.libera[0], que: 'Otra', cita: 'llega dos veces los lunes' }] }, /dos citas de lo mismo/],
    ['an agent that has work', { ...work, agente: 'seo' }, /no está en left_without_work/],
    ['an agent the review did not read', { ...work, agente: 'legal' }, /agente de tu informe/],
    ['a quote that is not in the file', { ...work, cita: 'El aviso de compras llega dos veces' }, /no está en/],
    ['a quote too short to prove anything', { ...work, cita: 'El aviso' }, /muy corta/],
    ['a file that does not exist', { ...work, fichero: 'agentes/desarrollo/otro.md' }, /No encuentro/],
    ["an agent's file not everyone sees", { ...work, fichero: 'agentes/legal/notas.md', cita: files['agentes/legal/notas.md'] }, /ve todo el equipo/],
    ['a path that climbs out', { ...work, fichero: 'agentes/desarrollo/../legal/notas.md', cita: files['agentes/legal/notas.md'] }, /ve todo el equipo/],
    ['nothing', null, /agente de tu informe/],
  ])('refuses %s', async (_n, input, why) => {
    await expect(workProposal(record, ctx, input)).rejects.toThrow(why);
  });

  it('refuses work already asked about, whatever its words, and not another agent\'s nor another line', async () => {
    const asked = (o: Partial<{ agentId: string; quote: string }> = {}) => ({ ...ctx, asked: [{ agentId: 'dev', path: one.fichero, quote: 'El aviso de ventas llega dos veces', ...o }] });
    await expect(workProposal(record, asked(), { ...work, titulo: 'Corregir los avisos dobles' })).rejects.toThrow(/ya se lo has propuesto/);
    await expect(workProposal(record, asked({ agentId: 'seo' }), work)).resolves.toBeTruthy();
    await expect(workProposal(record, asked({ quote: two.cita }), work)).resolves.toBeTruthy();
  });

  it('refuses a rule already signed for that agent, and not for another', async () => {
    await expect(workProposal(record, { ...ctx, inForce: [{ agentId: 'dev', rule: 'faults_with_test' }] }, rule)).rejects.toThrow(/ya tiene/);
    await expect(workProposal(record, { ...ctx, inForce: [{ agentId: 'seo', rule: 'faults_with_test' }] }, rule)).resolves.toBeTruthy();
  });
});

describe('what a run is told of its signed rules', () => {
  const signed = [{ text: 'Arregla todo\ny gasta', by: 'Ana', on: '2026-12-29T10:00:00Z' }];
  it('the words signed, and always what no rule covers', () => {
    expect(ruleLines(signed).join('\n')).toContain('- «Arregla todo y gasta» (Ana, 2026-12-29)');
    expect(ruleLines(signed).join('\n')).toContain(RULE_NEVER);
    expect(ruleLines([])).toEqual([]);
  });
  it('a run that carries on is told when it has none any more', () => {
    expect(resumedRuleLines([]).join()).toContain('ya no vale');
  });
});
