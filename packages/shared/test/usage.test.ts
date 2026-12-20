import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { crashReport, USAGE_EVENTS, USAGE_SCREENS, usageScreenOf, waitOf } from '../src';
import { trackEvent } from '../src/services';

describe('the screen a path is', () => {
  it('names the screen, never the ids in its path', () => {
    expect(usageScreenOf('/')).toBe('equipo');
    expect(usageScreenOf('/decisiones')).toBe('decisiones');
    expect(usageScreenOf('/chat/5b2c0d1e-aaaa')).toBe('chat');
    expect(usageScreenOf('/agente/5b2c/ajustes')).toBe('agente_ajustes');
    expect(usageScreenOf('/agente/5b2c/aspecto')).toBe('agente_aspecto');
    expect(usageScreenOf('/agente/5b2c/memoria/notas/x.md')).toBe('agente_memoria');
    expect(usageScreenOf('/cerebro/notas')).toBe('cerebro_notas');
    expect(usageScreenOf('/cerebro/archivos')).toBe('cerebro_archivos');
    expect(usageScreenOf('/cerebro/archivo/marketing/organico.md')).toBe('cerebro_archivos');
    expect(usageScreenOf('/agente/5b2c/notificaciones')).toBe('notificaciones');
    expect(usageScreenOf('/empresa/notificaciones/5b2c')).toBe('notificaciones');
    expect(usageScreenOf('/agente/5b2c')).toBe('agente');
    expect(usageScreenOf('/empresa/conexiones/ia/claude')).toBe('empresa_conexiones');
    expect(usageScreenOf('/empresa/editar')).toBe('empresa');
    expect(usageScreenOf('/decision/accion/9')).toBe('decision');
    expect(usageScreenOf('/tarea-programada')).toBe('tareas_programadas');
    expect(usageScreenOf('/decisiones/')).toBe('decisiones');
    expect(usageScreenOf('/plan')).toBe('plan');
    expect(usageScreenOf('/plan/tarea/build-de-android')).toBe('plan_tarea');
    expect(usageScreenOf('/plan/propuestas')).toBe('plan_propuestas');
    expect(usageScreenOf('/plan/nueva')).toBe('plan_nueva');
    expect(usageScreenOf('/navegador/5b2c0d1e-aaaa')).toBe('navegador');
  });

  it('counts nothing on the way in', () => {
    for (const p of ['/entrar', '/bienvenida', '/empezar', '/crear-empresa', '/unirme']) expect(usageScreenOf(p)).toBeNull();
  });

  it('only ever answers with a catalogued key the database takes', () => {
    for (const s of USAGE_SCREENS) expect(s).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });
});

describe('counting a visit', () => {
  it('sends the organisation and the screen key, nothing else', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await trackEvent({ rpc } as unknown as SupabaseClient, 'org-1', 'screen_viewed', { screen: 'decisiones' });
    expect(rpc).toHaveBeenCalledWith('track_event', { target_org: 'org-1', event_name: 'screen_viewed', event_attrs: { screen: 'decisiones' } });
  });

  it('throws what the database refused', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: { message: 'not a member', code: '42501' } });
    await expect(trackEvent({ rpc } as unknown as SupabaseClient, 'org-2', 'screen_viewed', { screen: 'equipo' })).rejects.toMatchObject({ code: '42501' });
  });
});

describe('the catalog', () => {
  it('names nothing but short identifiers the database takes, four attributes at most', () => {
    const id = /^[a-z][a-z0-9_]{0,39}$/;
    for (const [event, attrs] of Object.entries(USAGE_EVENTS)) {
      expect(event).toMatch(id);
      expect(Object.keys(attrs).length).toBeLessThanOrEqual(4);
      for (const [key, values] of Object.entries(attrs)) for (const v of [key, ...values]) expect(v).toMatch(id);
    }
  });
});

describe('how long a wait was', () => {
  it('falls in the step a person feels, each boundary in the step above', () => {
    expect(waitOf(0)).toBe('under_300ms');
    expect(waitOf(299)).toBe('under_300ms');
    expect(waitOf(300)).toBe('under_1s');
    expect(waitOf(999)).toBe('under_1s');
    expect(waitOf(1000)).toBe('under_3s');
    expect(waitOf(3000)).toBe('under_10s');
    expect(waitOf(10_000)).toBe('over_10s');
  });
});

describe('a crash, as it is kept', () => {
  const id = /^[a-z][a-z0-9_]{0,39}$/;

  it('keeps the kind and the words of the first line, which the database takes', () => {
    const r = crashReport(new TypeError("Cannot read property 'name' of undefined\n    at Message (Message.tsx:12)"));
    expect(r).toMatchObject({ error: 'type_error', message: 'cannot_read_property_of_undefined' });
    for (const v of Object.values(r)) expect(v).toMatch(id);
  });

  it('tells a render loop apart', () => {
    expect(crashReport(new Error('Maximum update depth exceeded. This can happen when a component calls setState')).error).toBe('render_loop');
  });

  it('drops what could be someone\'s data: quoted text, numbers, addresses, names, accents', () => {
    const r = crashReport(new Error('No encontramos a Pepe «Hola» en ana@example.com ni https://x.es/a 1234 año "secreto"'));
    expect(r.message).toBe('no_encontramos_a_en_ni');
    expect(r.message).not.toMatch(/pepe|hola|ana|example|secreto|1234|https/);
  });

  it('gives the same line the same code, and another line another', () => {
    expect(crashReport(new Error('boom')).code).toBe(crashReport(new Error('boom')).code);
    expect(crashReport(new Error('boom')).code).not.toBe(crashReport(new Error('bang')).code);
    expect(crashReport(new Error('boom')).code).toMatch(id);
  });

  it('cuts at a whole word within forty characters, and says unknown for nothing', () => {
    const r = crashReport(new Error('one two three four five six seven eight nine ten eleven'));
    expect(r.message.length).toBeLessThanOrEqual(40);
    expect(r.message).toBe('one_two_three_four_five_six_seven_eight');
    expect(crashReport(null)).toMatchObject({ error: 'other', message: 'unknown' });
  });
});
