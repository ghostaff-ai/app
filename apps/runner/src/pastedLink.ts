// «Pegar enlace»: the link a portal mails («Confirma tu correo») has to open in the agent's browser, where the sign-in
// is under way, not in the phone's. Only one of a site already open there is taken: this finishes what the agent asked
// for, it is not an address bar.

import { MAX_LINK } from '@ghostaff/shared';
import { getDomain } from 'tldts';

/** The site of an https address: its registrable domain (`empresa.co.uk`), each customer's own on a shared host; null for any other. */
function siteOf(url: string): string | null {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  return parsed?.protocol === 'https:' ? getDomain(parsed.hostname, { allowPrivateDomains: true }) : null;
}

/** The address to open for what the person pasted, or null when it is not a link of a site in `open`, the windows' URLs. */
export function linkToOpen(pasted: string, open: string[]): string | null {
  const link = pasted.trim();
  if (link.length > MAX_LINK) return null;
  const site = siteOf(link);
  return site !== null && open.some((url) => siteOf(url) === site) ? new URL(link).href : null;
}
