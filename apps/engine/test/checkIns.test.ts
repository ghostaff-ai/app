import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHECK_IN_KEYS } from '@ghostaff/shared';
import { describe, expect, it } from 'vitest';
import { checkInLine } from '../src/checkIns';

describe('Dirección’s questions (direccion-goes-after-you.md, check-ins)', () => {
  it('lists the same keys the database allows', () => {
    const sql = readFileSync(fileURLToPath(new URL('../../../supabase/migrations/20261202100000_check_ins.sql', import.meta.url)), 'utf8');
    const allowed = /check_in in \(([^)]+)\)/.exec(sql)![1]!.split(',').map((k) => k.trim().replace(/'/g, ''));
    expect(allowed).toEqual([...CHECK_IN_KEYS]);
  });

  it('tells Dirección to ask, not to do a task, and to say nothing when it was already told today', () => {
    const line = checkInLine('dia', 'Ana', 'martes 1 de diciembre, 21:00');
    expect(line).toContain('«¿Qué has hecho hoy?»');
    expect(line).toContain('a Ana');
    expect(line).toContain('nota de voz');
    expect(line).toContain('SIN NOVEDAD');
  });
});
