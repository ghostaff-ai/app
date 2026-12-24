import Constants from 'expo-constants';

export type AppEnv = 'dev' | 'beta' | 'prod';

interface Extra {
  APP_ENV?: AppEnv;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  engineUrl?: string;
  google?: GoogleClientIds;
  e2e?: boolean;
  shareGroup?: string;
  legalSite?: string;
}

/** Google sign-in's OAuth client ids for this env (public; see app.config.ts). */
export interface GoogleClientIds {
  webClientId: string;
  iosClientId: string;
}

const extra = (Constants.expoConfig?.extra ?? {}) as Extra;

export const appEnv: AppEnv = extra.APP_ENV ?? 'dev';
export const supabaseUrl = extra.supabaseUrl ?? '';
export const supabaseAnonKey = extra.supabaseAnonKey ?? '';
export const engineUrl = extra.engineUrl ?? '';
export const googleClientIds: GoogleClientIds = extra.google ?? { webClientId: '', iosClientId: '' };
/** The end-to-end tests' build (scripts/e2e/android.sh): the ghosts draw still frames. */
export const isE2E = extra.e2e === true;
/**
 * Whether «Descargar todo» is offered. The link opens by itself, so an environment offers it only once
 * `scripts/setup-env.sh` has kept those links out of its request log (beta: checked 2026-12-23); dev has none.
 */
export const EXPORTS_READY: Record<AppEnv, boolean> = { dev: true, beta: true, prod: false };
export const exportsReady = EXPORTS_READY[appEnv] && !!engineUrl;
/** The iPhone's App Group shared with the share extension (share-sheet.md); empty where there is none. */
export const shareGroup = extra.shareGroup ?? '';
/** Where the privacy policy and the terms are, or null while this environment has no site serving them (app.config.ts). */
export const LEGAL = extra.legalSite ? { privacy: `${extra.legalSite}/privacidad`, terms: `${extra.legalSite}/terminos` } : null;
