// What the app stores ask of an app whose answers come from an AI (docs/plans/ongoing/public-release.md).

/** The words of «Tus datos y la IA» a person agrees to. Raise it only when who gets their data, or what, changes: everyone is asked again. */
export const AI_CONSENT_VERSION = 1;

/** Why an agent's message is reported to Ghostaff; the database takes no other. */
export const REPORT_REASONS = ['offensive', 'dangerous', 'false', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
