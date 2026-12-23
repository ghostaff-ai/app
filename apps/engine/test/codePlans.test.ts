import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '@ghostaff/shared';
import { readPlanTask, writePlanTask } from '@ghostaff/shared/record';
import { codePlanOf, codePlanTitle, mirrorChanges, type CodePlan, type MirroredTask } from '../src/codePlans';

// A code repo's plans as tasks of the organisation's plan (plan «Plan sees the work», slice 1): which files are
// plans, what they are called, and which task files the record must create or update to mirror them.

const REPO = 'ghostaff-ai/app';
const TODAY = '2026-12-23';

const plan = (name: string, stage: CodePlan['stage'], title = `Plan ${name}`): CodePlan => ({ plan: name, stage, title, path: `${stage}/${name}.md`, sha: 'abc' });
const task = (name: string, over: Partial<MirroredTask> & { stage?: MirroredTask['source']['stage'] } = {}): MirroredTask => {
  const { stage = 'ready', ...rest } = over;
  return { id: name, title: `Plan ${name}`, state: 'todo', source: { repo: REPO, plan: name, stage }, ...rest };
};
const mirror = (plans: CodePlan[], mirrored: MirroredTask[] = [], taken: string[] = mirrored.map((t) => t.id)) => mirrorChanges(plans, mirrored, new Set(taken), TODAY, REPO);

describe('codePlanOf', () => {
  it('reads a plan of ideas/, ready/ and ongoing/, with soak as ongoing', () => {
    expect(codePlanOf('ideas/x.md')).toEqual({ plan: 'x', stage: 'ideas' });
    expect(codePlanOf('ready/x.md')).toEqual({ plan: 'x', stage: 'ready' });
    expect(codePlanOf('ongoing/x.md')).toEqual({ plan: 'x', stage: 'ongoing' });
    expect(codePlanOf('ongoing/soak/x.md')).toEqual({ plan: 'x', stage: 'ongoing' });
  });

  it('is null for anything else', () => {
    for (const path of ['x.md', 'README.md', 'ready/x.txt', 'ready/.md', 'ready/a/x.md', 'ongoing/soak/a/x.md', 'ready/soak/x.md', 'done/x.md', 'docs/ready/x.md']) {
      expect(codePlanOf(path), path).toBeNull();
    }
  });
});

describe('codePlanTitle', () => {
  it('is the first «# » line', () => {
    expect(codePlanTitle('---\nx: 1\n---\n## Antes\n\n# Plan ve el trabajo  \r\n\n# Otro\n', 'plan-sees')).toBe('Plan ve el trabajo');
  });

  it('is the file name, its dashes made spaces, without a «# » line', () => {
    expect(codePlanTitle('## Solo subtítulos\n#sin-espacio\n', 'plan-tab-v2')).toBe('plan tab v2');
    expect(codePlanTitle('#   \ntexto', 'plan-tab')).toBe('plan tab');
  });

  it('is cut to a task title, never through a character', () => {
    expect(codePlanTitle(`# ${'a'.repeat(300)}`, 'x')).toBe('a'.repeat(PLAN_LIMITS.taskTitle));
    expect(codePlanTitle(`# ${'a'.repeat(PLAN_LIMITS.taskTitle - 1)}😀`, 'x')).toBe('a'.repeat(PLAN_LIMITS.taskTitle - 1));
  });
});

describe('mirrorChanges', () => {
  it('creates a task for a ready plan, por hacer', () => {
    expect(mirror([plan('x', 'ready')])).toEqual([{ kind: 'create', id: 'x', file: { title: 'Plan x', state: 'todo', source: { repo: REPO, plan: 'x', stage: 'ready' }, created: TODAY } }]);
  });

  it('creates a task for an ongoing plan, en marcha', () => {
    expect(mirror([plan('x', 'ongoing')])).toEqual([{ kind: 'create', id: 'x', file: { title: 'Plan x', state: 'doing', source: { repo: REPO, plan: 'x', stage: 'ongoing' }, created: TODAY } }]);
  });

  it('creates a file the record reads back', () => {
    const [change] = mirror([plan('x', 'ongoing')]);
    const raw = writePlanTask(null, change!.file);
    expect(raw).toContain('fuente: { repo: ghostaff-ai/app, plan: x, etapa: ongoing }');
    expect(readPlanTask(raw)).toMatchObject({ title: 'Plan x', state: 'doing', created: TODAY });
  });

  it('does not create a task for an idea', () => {
    expect(mirror([plan('x', 'ideas')])).toEqual([]);
  });

  it('changes nothing when nothing differs, whatever state a person left it in', () => {
    expect(mirror([plan('x', 'ready')], [task('x')])).toEqual([]);
    expect(mirror([plan('x', 'ready')], [task('x', { state: 'doing' })])).toEqual([]);
  });

  it('puts a task en marcha when its plan moves to ongoing', () => {
    expect(mirror([plan('x', 'ongoing')], [task('x')])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ongoing' }, state: 'doing' } }]);
  });

  it('never demotes a task en marcha whose plan moves to ready', () => {
    for (const stage of ['ongoing', 'ideas', 'retirado'] as const) {
      expect(mirror([plan('x', 'ready')], [task('x', { stage, state: 'doing' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ready' } } }]);
    }
  });

  it('writes only the title when only the title changed, keeping what the wake set', () => {
    expect(mirror([plan('x', 'ready', 'Nuevo')], [task('x', { state: 'doing' })])).toEqual([{ kind: 'update', id: 'x', file: { title: 'Nuevo' } }]);
    expect(mirror([plan('x', 'ongoing', 'Nuevo')], [task('x', { stage: 'ongoing' })])).toEqual([{ kind: 'update', id: 'x', file: { title: 'Nuevo' } }]);
  });

  it('keeps the state of an idea the plan went back to', () => {
    expect(mirror([plan('x', 'ideas')], [task('x', { stage: 'ongoing', state: 'doing' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ideas' } } }]);
  });

  it('keeps the title of a task whose plan is an idea, which is never read', () => {
    expect(mirror([plan('x', 'ideas', 'x')], [task('x', { stage: 'ideas' })])).toEqual([]);
  });

  it('never changes the state of a done task', () => {
    expect(mirror([plan('x', 'ready')], [task('x', { stage: 'ongoing', state: 'done' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ready' } } }]);
  });

  it('leaves a done task done when its plan moves to ongoing', () => {
    expect(mirror([plan('x', 'ongoing')], [task('x', { stage: 'ready', state: 'done' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ongoing' } } }]);
  });

  it('writes only the stage of a task en marcha whose plan moves from ready to ongoing', () => {
    expect(mirror([plan('x', 'ongoing')], [task('x', { stage: 'ready', state: 'doing' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ongoing' } } }]);
  });

  it('retires a task whose plan is gone, leaving its state', () => {
    expect(mirror([], [task('x', { stage: 'ongoing', state: 'doing' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'retirado' } } }]);
  });

  it('does not retire twice, and brings a plan back when its file returns', () => {
    expect(mirror([], [task('x', { stage: 'retirado' })])).toEqual([]);
    expect(mirror([plan('x', 'ongoing')], [task('x', { stage: 'retirado' })])).toEqual([{ kind: 'update', id: 'x', file: { source: { repo: REPO, plan: 'x', stage: 'ongoing' }, state: 'doing' } }]);
  });

  it('knows a task by its repo and plan, never by its id', () => {
    expect(mirror([plan('x', 'ready')], [task('x', { id: 'otra' })])).toEqual([]);
    const other = task('x', { source: { repo: 'ghostaff-ai/web', plan: 'x', stage: 'ready' } });
    expect(mirror([], [other])).toEqual([]);
    expect(mirror([plan('x', 'ready')], [other])).toMatchObject([{ kind: 'create', id: 'x-2' }]);
  });

  it('gives each new task a free id', () => {
    expect(mirror([plan('x', 'ready'), plan('x-2', 'ready')], [], ['x'])).toMatchObject([
      { id: 'x-2', file: { source: { plan: 'x' } } },
      { id: 'x-2-2', file: { source: { plan: 'x-2' } } },
    ]);
  });

  it('skips a plan whose file name is no record id', () => {
    expect(mirror(['Plan_X', 'diseño', '-x', 'a'.repeat(81)].map((name) => plan(name, 'ready')))).toEqual([]);
  });

  it('takes planIdFor’s id, keeping the file name as the plan', () => {
    const name = 'a'.repeat(80);
    expect(mirror([plan(name, 'ready')])).toMatchObject([{ id: 'a'.repeat(72), file: { source: { plan: name } } }]);
  });

  it('takes the plan furthest along of two with one name', () => {
    for (const plans of [[plan('x', 'ready'), plan('x', 'ongoing')], [plan('x', 'ongoing'), plan('x', 'ready'), plan('x', 'ideas')]]) {
      expect(mirror(plans)).toMatchObject([{ file: { state: 'doing', source: { stage: 'ongoing' } } }]);
      expect(mirror(plans)).toHaveLength(1);
    }
  });

  it('takes the same one of two plans of one name and stage, however they come', () => {
    const top = plan('x', 'ongoing', 'Arriba');
    const soak = { ...plan('x', 'ongoing', 'Soak'), path: 'ongoing/soak/x.md' };
    expect(mirror([top, soak])).toEqual(mirror([soak, top]));
    expect(mirror([top, soak])).toMatchObject([{ file: { title: 'Arriba' } }]);
  });

  it('gives its changes in the order of the plans’ names', () => {
    expect(mirror([plan('c', 'ready'), plan('a', 'ready')], [task('b')]).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});
