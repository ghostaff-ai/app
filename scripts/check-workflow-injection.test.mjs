// node --test scripts/check-workflow-injection.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scan, scanDir } from './check-workflow-injection.mjs';

test('flags an input spliced into a block script, and an event field inline', () => {
  const hits = scan(`jobs:
  a:
    steps:
      - name: Environment
        run: |
          source scripts/env.sh "\${{ inputs.environment }}"
          echo ok
      - run: echo "\${{ github.event.workflow_run.head_commit.message }}"
`);
  assert.deepEqual(
    hits.map((h) => h.line),
    [6, 8],
  );
});

test('leaves env:, with:, trusted contexts and the lines after a block alone', () => {
  const hits = scan(`jobs:
  a:
    name: Deploy \${{ inputs.environment }}
    steps:
      - env:
          ENVIRONMENT: \${{ inputs.environment }}
        run: |
          bash deploy.sh "$ENVIRONMENT"
          [ "\${{ github.event_name }}" = push ] && echo "\${{ steps.env.outputs.ref }} \${{ secrets.T }}"
        with:
          ref: \${{ github.event.workflow_run.head_sha }}
`);
  assert.deepEqual(hits, []);
});

test("this repo's workflows splice nothing from outside into a script", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');
  assert.deepEqual(scanDir(dir), []);
});
