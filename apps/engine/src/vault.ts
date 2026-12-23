// The vault: where an organisation's keys live, apart from everything else
// (invariant 3). In production it is Secret Manager in the engine's own Google
// Cloud project, every secret replicated only in the EU (invariant 2). Locally,
// without Google Cloud, an in-memory vault stands in and forgets on restart.

import { createHash } from 'node:crypto';
import type { GoogleAuth } from 'google-auth-library';

export interface Vault {
  /** Creates the secret if needed and makes `value` its only live version. */
  put(name: string, value: string, labels: Record<string, string>): Promise<void>;
  /** The live value, or null if there is none. */
  get(name: string): Promise<string | null>;
  /** Deletes the secret and every version of it. Missing is fine. */
  remove(name: string): Promise<void>;
}

/** Secret IDs allow letters, digits, `-` and `_`. One per AI connection (an organisation may have several). */
export function aiSecretName(orgId: string, connectionId: string): string {
  return `org-${orgId}-ai-${connectionId}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * Before 2026-11-22 an organisation had one AI connection per provider, and
 * its secret was named after the provider. Connections from then still read it.
 */
export function legacyAiSecretName(orgId: string, provider: string): string {
  return `org-${orgId}-ai-${provider}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/** An AI connection's key or token: under its own id, else under the name it had before several were allowed. */
export async function readAiSecret(vault: Pick<Vault, 'get'>, orgId: string, connection: { id: string; provider: string }): Promise<string | null> {
  return (await vault.get(aiSecretName(orgId, connection.id))) ?? (await vault.get(legacyAiSecretName(orgId, connection.provider)));
}

/** An outside account's token (Google…), one per organisation and provider. */
export function accountSecretName(orgId: string, provider: string): string {
  return `org-${orgId}-account-${provider}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * A mailbox's password (mailboxes.ts), the JSON `{ password }`. Named after the address, so connecting it
 * again replaces it with no lookup first; hashed, because an address's `.`, `@` and `+` are not allowed here.
 */
export function mailboxSecretName(orgId: string, address: string): string {
  const id = createHash('sha256').update(address.trim().toLowerCase()).digest('hex').slice(0, 16);
  return `org-${orgId}-mailbox-${id}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * A bank's PSD2 session (banks.ts), the JSON `{ sessionId, accounts: [{ uid, label, currency, ibanLast4, kind }], validUntil }`.
 * Named after the bank, so connecting it again replaces it; hashed, as a bank's name has spaces.
 */
export function bankSecretName(orgId: string, bank: string): string {
  const id = createHash('sha256').update(bank.trim().toLowerCase()).digest('hex').slice(0, 16);
  return `org-${orgId}-bank-${id}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * A broker signed in with the person's own login (brokers.ts), the JSON `{ phone, pin, deviceId, cookies }`.
 * One per organisation and provider; hashed like the others, so a provider's name never shapes the secret's id.
 */
export function loginSecretName(orgId: string, provider: string): string {
  const id = createHash('sha256').update(provider.trim().toLowerCase()).digest('hex').slice(0, 16);
  return `org-${orgId}-login-${id}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * A login waiting for the person's approval (brokers.ts), the JSON `{ phone, pin, deviceId, processId, cookies }`,
 * named after its pending id (`connection_attempts.state`), hashed; gone once it is confirmed, expired or replaced.
 */
export function pendingLoginSecretName(orgId: string, pendingId: string): string {
  const id = createHash('sha256').update(pendingId).digest('hex').slice(0, 16);
  return `org-${orgId}-login-pending-${id}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * A guided access's credential (guidedAccounts.ts), one per guide: the JSON
 * `{ username?, password? | token? | key? }`, from the moment its check passes.
 */
export function guidedSecretName(orgId: string, guideId: string): string {
  return `org-${orgId}-guided-${guideId}`.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * An organisation's secret that agents on our runner get as variables (agents.secrets), written by
 * `org set-secret` (apps/sync): its name lives in shared, as both write or read it.
 */
export { agentSecretName } from '@ghostaff/shared/record';

/** A member's value for one of those secrets, waiting for an owner (orgSecrets.ts): a name no run reads. */
export { pendingSecretName } from '@ghostaff/shared/record';

export class MemoryVault implements Vault, VaultListing {
  readonly secrets = new Map<string, { value: string; labels: Record<string, string> }>();
  async put(name: string, value: string, labels: Record<string, string>) {
    this.secrets.set(name, { value, labels });
  }
  async get(name: string) {
    return this.secrets.get(name)?.value ?? null;
  }
  async namesOf(orgId: string) {
    return [...this.secrets.keys()].filter((n) => n.startsWith(orgSecretPrefix(orgId)));
  }
  async remove(name: string) {
    this.secrets.delete(name);
  }
}

const API = 'https://secretmanager.googleapis.com/v1';

const statusOf = (e: unknown) =>
  (e as { status?: number; response?: { status?: number } }).status ?? (e as { response?: { status?: number } }).response?.status;

/** What a closed organisation's deletion asks of the vault (purge.ts). */
export interface VaultListing {
  /** The names of every secret of an organisation, those no row leads to any more included. */
  namesOf(orgId: string): Promise<string[]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Its secrets' names start with this; the whole id, so one organisation's is never the start of another's. */
export function orgSecretPrefix(orgId: string): string {
  if (!UUID.test(orgId)) throw new Error('not an organisation id');
  return `org-${orgId}-`;
}

export class SecretManagerVault implements Vault, VaultListing {
  constructor(
    private readonly auth: GoogleAuth,
    private readonly project: string,
    /** Where the secrets are stored: one EU region, never automatic replication. */
    private readonly location: string,
  ) {}

  private async request<T>(method: string, path: string, data?: unknown): Promise<T> {
    const client = await this.auth.getClient();
    const res = await client.request<T>({ url: `${API}/${path}`, method: method as 'GET', data });
    return res.data;
  }

  private secretPath(name: string) {
    return `projects/${this.project}/secrets/${name}`;
  }

  async put(name: string, value: string, labels: Record<string, string>) {
    try {
      await this.request('POST', `projects/${this.project}/secrets?secretId=${name}`, {
        replication: { userManaged: { replicas: [{ location: this.location }] } },
        labels,
      });
    } catch (e) {
      if (statusOf(e) !== 409) throw e; // 409: it exists already, a reconnect.
    }
    const added = await this.request<{ name: string }>('POST', `${this.secretPath(name)}:addVersion`, {
      payload: { data: Buffer.from(value, 'utf8').toString('base64') },
    });
    // Only the new key stays live: destroy the versions before it.
    const { versions = [] } = await this.request<{ versions?: { name: string }[] }>(
      'GET',
      `${this.secretPath(name)}/versions?filter=${encodeURIComponent('state:ENABLED')}`,
    );
    for (const v of versions) {
      if (v.name !== added.name) await this.request('POST', `${v.name}:destroy`, {});
    }
  }

  async get(name: string) {
    try {
      const res = await this.request<{ payload: { data: string } }>('GET', `${this.secretPath(name)}/versions/latest:access`);
      return Buffer.from(res.payload.data, 'base64').toString('utf8');
    } catch (e) {
      if (statusOf(e) === 404) return null;
      throw e;
    }
  }

  async namesOf(orgId: string) {
    const prefix = orgSecretPrefix(orgId);
    const found: string[] = [];
    let page = '';
    do {
      const res = await this.request<{ secrets?: { name: string; labels?: Record<string, string> }[]; nextPageToken?: string }>(
        'GET',
        `projects/${this.project}/secrets?pageSize=500&filter=${encodeURIComponent(`name:${prefix} OR labels.org_id=${orgId}`)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`,
      );
      // The filter only narrows the list: what is deleted is decided here, exactly.
      for (const s of res.secrets ?? []) {
        const name = s.name.split('/').pop()!;
        if (name.startsWith(prefix) || s.labels?.org_id === orgId) found.push(name);
      }
      page = res.nextPageToken ?? '';
    } while (page);
    return found;
  }

  async remove(name: string) {
    try {
      await this.request('DELETE', this.secretPath(name));
    } catch (e) {
      if (statusOf(e) !== 404) throw e;
    }
  }
}
