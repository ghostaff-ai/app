import { DESKTOP_MIN_WIDTH, desktopSection, isDesktopWidth } from '@/lib/layout';

describe('isDesktopWidth', () => {
  it('is a desktop only on the web, from the breakpoint up', () => {
    expect(isDesktopWidth('web', DESKTOP_MIN_WIDTH)).toBe(true);
    expect(isDesktopWidth('web', 1440)).toBe(true);
    expect(isDesktopWidth('web', DESKTOP_MIN_WIDTH - 1)).toBe(false);
  });

  it('keeps the phone layout on native, however wide (a tablet in landscape)', () => {
    expect(isDesktopWidth('ios', 1366)).toBe(false);
    expect(isDesktopWidth('android', 1280)).toBe(false);
  });
});

describe('desktopSection', () => {
  it('puts a chat and every page about an agent under Equipo, with no list beside them: Equipo is the Sede', () => {
    expect(desktopSection('/')).toEqual({ nav: 'equipo', sub: null, list: null, open: null });
    expect(desktopSection('/chat/a1')).toEqual({ nav: 'equipo', sub: 'a1', list: null, open: 'a1' });
    expect(desktopSection('/conversacion/t1')).toEqual({ nav: 'equipo', sub: 't1', list: null, open: 't1' });
    expect(desktopSection('/agente/a1')).toEqual({ nav: 'equipo', sub: 'a1', list: null, open: 'a1' });
    expect(desktopSection('/herramientas/a1').nav).toBe('equipo');
    expect(desktopSection('/tareas-programadas/a1').list).toBeNull();
    expect(desktopSection('/general')).toEqual({ nav: 'equipo', sub: 'general', list: null, open: 'general' });
  });

  it('puts Plan and every page of it (a task, the proposals, a milestone, Trello) under Plan', () => {
    expect(desktopSection('/plan')).toEqual({ nav: 'plan', sub: null, list: null, open: null });
    for (const path of ['/plan/tarea/web-nueva', '/plan/propuestas', '/plan/nueva', '/plan/hito', '/plan/trello']) expect(desktopSection(path).nav).toBe('plan');
  });

  it('gives creating an agent a page of its own, under Equipo', () => {
    expect(desktopSection('/nuevo-agente')).toEqual({ nav: 'equipo', sub: null, list: null, open: null });
  });

  it('leaves Decisiones without a list: the deck stays centred', () => {
    expect(desktopSection('/decisiones')).toEqual({ nav: 'decisiones', sub: null, list: null, open: null });
    expect(desktopSection('/decision/d1').nav).toBe('decisiones');
  });

  it('opens a tray under Decisiones', () => {
    expect(desktopSection('/bandeja/t1')).toEqual({ nav: 'decisiones', sub: 't1', list: null, open: null });
    expect(desktopSection('/programa/p1')).toEqual({ nav: 'decisiones', sub: 'p1', list: null, open: null });
  });

  it('keeps Conexiones’ list beside a connection, not beside the catalogue', () => {
    expect(desktopSection('/empresa/conexiones')).toEqual({ nav: 'empresa', sub: 'tools', list: 'connections', open: null });
    expect(desktopSection('/empresa/conexiones/google')).toEqual({ nav: 'empresa', sub: 'tools', list: 'connections', open: 'google' });
    expect(desktopSection('/empresa/conexiones/ia/anthropic')).toEqual({ nav: 'empresa', sub: 'ai', list: 'connections', open: 'ia' });
    expect(desktopSection('/empresa/conexiones/clave').sub).toBe('tools');
    expect(desktopSection('/empresa/conexiones/anadir')).toEqual({ nav: 'empresa', sub: 'tools', list: null, open: null });
  });

  it('puts each of Empresa’s pages under the section of its page it opens from', () => {
    expect(desktopSection('/empresa')).toEqual({ nav: 'empresa', sub: 'memory', list: null, open: null });
    expect(desktopSection('/empresa', 'cerebro').sub).toBe('memory');
    expect(desktopSection('/empresa', 'nada').sub).toBe('memory');
    expect(desktopSection('/empresa/registro').sub).toBe('memory');
    expect(desktopSection('/empresa/memoria').sub).toBe('memory');
    expect(desktopSection('/memoria/proveedores/gestoria.md')).toMatchObject({ nav: 'empresa', sub: 'memory' });
    expect(desktopSection('/archivos').sub).toBe('memory');
    expect(desktopSection('/cerebro/notas')).toMatchObject({ nav: 'empresa', sub: 'memory' });
    expect(desktopSection('/cerebro/archivo/marketing/organico.md')).toMatchObject({ nav: 'empresa', sub: 'memory' });
    expect(desktopSection('/empresa/claves-lectura').sub).toBe('tools');
    expect(desktopSection('/invitar')).toMatchObject({ nav: 'empresa', sub: 'people' });
    // «Tu cuenta» is no section's; nor is a name an object already has.
    expect(desktopSection('/empresa/cuenta')).toMatchObject({ nav: 'empresa', sub: null });
    expect(desktopSection('/empresa/constructor').sub).toBeNull();
    // An agent's own memory is under the agent, in Equipo.
    expect(desktopSection('/agente/a1/memoria/como-trabajo.md')).toEqual({ nav: 'equipo', sub: 'a1', list: null, open: 'a1' });
  });

  it('marks nothing on a page of no section', () => {
    expect(desktopSection('/organizaciones')).toEqual({ nav: null, sub: null, list: null, open: null });
  });
});
