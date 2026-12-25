import type { AsyncEntry } from '@napi-rs/keyring';
import { aiConnection, aiSettings, type AiSettings } from './idea';
import { Refusal } from './projects';
import { hash } from './topic';

export type CredentialStore = Pick<AsyncEntry, 'getPassword' | 'setPassword' | 'deleteCredential'>;

export function createConnection(workspace: string, store?: CredentialStore) {
  let active: AiSettings | null = null;
  let remembered = false;
  let busy = false;
  const scope = hash(workspace).slice(0, 24);

  async function vault<T>(action: (entry: CredentialStore) => Promise<T>) {
    try {
      // Do not fall back to a non-persistent Linux kernel keyring.
      store ??= new (await import('@napi-rs/keyring')).AsyncEntry('Kraken Isles Course Studio', scope, {
        linux: { store: 'secret-service' },
      });
      return await action(store);
    } catch {
      throw new Refusal(
        503,
        'The system credential store is unavailable. Unlock it or use session-only settings.',
      );
    }
  }

  const info = () => active && { endpoint: active.endpoint, model: active.model };
  async function update(method: string, input: Record<string, unknown>) {
    if (busy) throw new Refusal(409, 'AI settings are being updated. Try again.');
    busy = true;
    try {
      if (method === 'DELETE') {
        if (remembered || input.forget === true) await vault((entry) => entry.deleteCredential());
        active = null;
        remembered = false;
      } else if (method === 'POST') {
        if (active) return { ai: info(), remembered };
        const { endpoint, model } = aiConnection(input);
        const saved = await vault((entry) => entry.getPassword());
        if (!saved) throw new Refusal(404, 'No saved API key was found. Enter it in AI settings.');
        // Bind the key to the exact URL. Browser preferences alone cannot redirect it.
        const record: unknown = JSON.parse(saved);
        if (
          !record ||
          typeof record !== 'object' ||
          !('endpoint' in record) ||
          record.endpoint !== endpoint ||
          !('key' in record)
        )
          throw new Refusal(
            409,
            'The saved key does not match this endpoint. Enter a new key in AI settings.',
          );
        active = aiSettings({ endpoint, model, key: record.key });
        remembered = true;
      } else {
        const { endpoint, model } = aiConnection(input);
        const next = !input.key && active?.endpoint === endpoint ? { ...active, model } : aiSettings(input);
        if (input.remember === true) {
          await vault((entry) => entry.setPassword(JSON.stringify({ endpoint, key: next.key })));
        } else if (remembered) {
          await vault((entry) => entry.deleteCredential());
        }
        active = next;
        remembered = input.remember === true;
      }
      return { ai: info(), remembered };
    } catch (error) {
      if (error instanceof Refusal) throw error;
      if (error instanceof SyntaxError)
        throw new Refusal(400, 'The saved connection cannot be read. Enter a new API key.');
      throw new Refusal(400, error instanceof Error ? error.message : 'Check your AI settings.');
    } finally {
      busy = false;
    }
  }
  return {
    scope,
    info,
    update,
    get active() {
      return active;
    },
    get remembered() {
      return remembered;
    },
  };
}
