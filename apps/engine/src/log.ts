// The engine's one way to log: `log.info/warn/error('engine.<domain>.<action>.<outcome>', attrs)`.
// The line's shape and its redaction are shared with the runner (packages/shared/src/log.ts).

import { createLog } from '@ghostaff/shared/log';

export { describeError, nameOnly, redact, type ErrorInfo, type LogAttrs } from '@ghostaff/shared/log';

export const log = createLog();
