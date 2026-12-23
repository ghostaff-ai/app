// The pre-receive hook of one organisation's record in our record store
// (docs/plans/ongoing/record-store.md, decision 3): what each agent may push, checked by Forgejo
// itself, by pusher, so it holds even when an agent gets past the runner's guard. The engine writes it
// whole whenever the organisation's agents change; a person never edits it.
//
// The rules (docs/plans/ongoing/agent-memory.md):
// - the engine, Forgejo's admin, writes anything: it writes for people, after their OK;
// - no agent changes an `AGENTS.md`, nor a `CLAUDE.md`, which is read before it, nor Claude Code's settings, whose
//   hooks would run in other agents' jobs: instructions change only through an owner;
// - a folder with rules is never a link or a file, which would stand in for what the rules guard;
// - `memoria/empresa/` only the main agent may push there, once it runs on our runner (today it is a
//   chat agent, so no agent can: people change it from Ghostaff);
// - in `memoria/agentes/`, each agent only its own folder, and never its `lecciones.md`: a lesson has a person
//   behind it (learning-from-finished-work.md, decision 6);
// - people's widget settings, `agentes/<slug>/foto-ajustes.yaml`, no agent: Ghostaff writes them for people (widget-look.md);
// - an agent's photo, `agentes/<slug>/foto.yaml`, its trays, `agentes/<slug>/bandejas/`, and its
//   collections, `agentes/<slug>/colecciones/`, only that agent (agent-photo.md, sede-and-trays.md);
// - `externos/` no agent: who the organisation works with is added or confirmed by a person
//   (external-parties.md, decision 1); an agent proposes one with a settings tool;
// - `plan/` no agent: people change the plan from the app and agents through the engine's tools, and the
//   engine commits for both, signed (roadmap.md, «The record: plan/»);
// - only `main`, never deleted;
// - no name git writes between quotes (one with a quote, a backslash or a control character): it would match no rule.
//
// - an agent given company paths (agents.company_paths, browser-on-the-runner.md) writes those of
//   memoria/empresa/ too: a folder (ending in `/`) and everything under it, or that one file;
//
// POSIX sh: Forgejo's image is Alpine (busybox). Forgejo gives the pusher as GITEA_PUSHER_NAME.

import { LESSONS_FILE } from '@ghostaff/shared';
import { parseCompanyPaths } from '@ghostaff/shared/record';

export interface HookAgent {
  /** Its Forgejo user (forgejo.ts agentUsername). */
  username: string;
  /** Its folder under memoria/agentes/. */
  slug: string;
  /** Keeps the company's memory (memoria/empresa/). */
  writesCompany: boolean;
  /** What of memoria/empresa/ it writes when it does not keep it all (agents.company_paths). */
  companyPaths?: string[];
}

const SAFE_USER = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const SAFE_SLUG = /^[a-z][a-z0-9_-]{0,40}$/; // agents.slug's own check

export function preReceiveHook(adminUser: string, agents: HookAgent[]): string {
  if (!SAFE_USER.test(adminUser)) throw new Error(`unsafe admin username: ${adminUser}`);
  const cases = agents.map((a) => {
    if (!SAFE_USER.test(a.username) || !SAFE_SLUG.test(a.slug)) throw new Error(`unsafe agent in the record's hook: ${a.username} ${a.slug}`);
    // Validated paths hold no space, quote or glob: safe inside single quotes and split on spaces.
    const paths = parseCompanyPaths(a.companyPaths);
    return `  ${a.username}) own=${a.slug}; company=${a.writesCompany ? 'yes' : 'no'}; cpaths='${paths.join(' ')}' ;;`;
  });
  return `#!/bin/sh
# Written by the Ghostaff engine (apps/engine/src/recordHook.ts); it rewrites this file whole.
zero=0000000000000000000000000000000000000000
unread="no se ha podido leer qué cambia este push."
deny() { echo "Registro: $1" >&2; exit 1; }
company_ok() {
  for p in $cpaths; do
    case "$p" in
      */) case "$1" in "memoria/empresa/$p"*) return 0 ;; esac ;;
      *) [ "$1" = "memoria/empresa/$p" ] && return 0 ;;
    esac
  done
  return 1
}
case "$GITEA_PUSHER_NAME" in
  ${adminUser}) exit 0 ;;
${cases.join('\n')}
  *) deny "no puedes escribir en este registro." ;;
esac
while read -r old new ref; do
  [ "$ref" = "refs/heads/main" ] || deny "solo se escribe en main ($ref)."
  [ "$new" = "$zero" ] && deny "main no se borra."
  if [ "$old" = "$zero" ]; then
    changed=$(git -c core.quotePath=false ls-tree -r --name-only "$new") || deny "$unread"
  else
    changed=$(git -c core.quotePath=false diff --no-renames --name-only "$old" "$new") || deny "$unread"
  fi
  printf '%s\\n' "$changed" | while IFS= read -r f; do
    case "$f" in
      '') ;;
      '"'*) deny "el nombre de un fichero no lleva comillas dobles, barras invertidas, tabuladores ni saltos de línea ($f)." ;;
      AGENTS.md|*/AGENTS.md|CLAUDE.md|*/CLAUDE.md|CLAUDE.local.md|*/CLAUDE.local.md) deny "las instrucciones ($f) solo las cambia una persona desde Ghostaff. Propón el cambio en tu respuesta." ;;
      memoria|plan|externos|agentes|agentes/*/bandejas|agentes/*/colecciones) deny "$f es una carpeta del registro: no puede ser un enlace ni un fichero." ;;
      .claude|.claude/settings*|*/.claude|*/.claude/settings*) deny "los ajustes de los agentes ($f) no se cambian desde el registro." ;;
      memoria/empresa/*) [ "$company" = yes ] || company_ok "$f" || deny "la memoria de la empresa ($f) la cambian las personas desde Ghostaff." ;;
      agentes/*/foto-ajustes.yaml) deny "lo que el equipo cambia de los widgets ($f) lo escribe Ghostaff: léelo, pero no lo cambies." ;;
      agentes/"$own"/foto.yaml) ;;
      agentes/*/foto.yaml) deny "esa foto ($f) es de otro agente." ;;
      agentes/"$own"/bandejas/*) ;;
      agentes/*/bandejas/*) deny "esa bandeja ($f) es de otro agente." ;;
      agentes/"$own"/colecciones/*) ;;
      agentes/*/colecciones/*) deny "esa colección ($f) es de otro agente." ;;
      memoria/agentes/"$own"/${LESSONS_FILE}) deny "las lecciones ($f) salen de lo que te corrigen las personas: no las cambias tú. Si te piden olvidar una, dilo en tu respuesta." ;;
      memoria/agentes/"$own"/*) ;;
      memoria/agentes/*) deny "esa memoria ($f) es de otro agente." ;;
      memoria/*) deny "en memoria/ solo escribes en memoria/agentes/$own/ ($f)." ;;
      externos/*) deny "con quién trabaja la organización ($f) lo añade o confirma una persona desde Ghostaff. Propónlo en tu respuesta." ;;
      plan/*) deny "el plan ($f) se cambia desde Ghostaff: propón tareas e hitos, o pon al día las tuyas, con tus herramientas del plan." ;;
    esac
  done || exit 1
done
exit 0
`;
}
