// "Sync to PLOS" (PLOS API §8.1–§8.3). Opt-in: the owner pastes the PLOS address and
// an access token once; the plan is sent only when they press Sync.
import type { PlanData } from './planner-store.ts';

export const PLOS_SETTINGS_KEY = 'goodmeasure-plos-sync-v1';
export const SYNC_TIMEOUT_MS = 15_000;
export const RETRY_DELAY_MS = 2_000;
const TOKEN_PATTERN = /^plos_pat_[a-z0-9]+_\S{20,}$/;

export type PlosSettings = {
  url: string;
  token: string;
  lastSyncAt?: string;
  lastMessage?: string;
};

export type SyncResult =
  | { ok: true; status: 'CREATED' | 'UNCHANGED'; message: string }
  | { ok: false; status: number | null; message: string };

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Deps = {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  timeoutMs: number;
};

const OFFLINE = "Couldn't reach PLOS. Your planner data is safe. Try again later.";
const RECONNECT = 'Reconnect PLOS: the token is invalid or revoked.';

/** `https://plos.example.com` (no path); returns null when it isn't a valid https address. */
export function normalizePlosUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const isPlosToken = (value: string) => TOKEN_PATTERN.test(value.trim());

/** Shows only the start and the last 4 characters of a token. */
export function maskToken(token: string): string {
  return token.length <= 14 ? '••••' : `${token.slice(0, 9)}…${token.slice(-4)}`;
}

export function loadPlosSettings(storage: StorageLike): PlosSettings | null {
  try {
    const raw = storage.getItem(PLOS_SETTINGS_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PlosSettings>;
    return typeof value.url === 'string' && typeof value.token === 'string' ? (value as PlosSettings) : null;
  } catch {
    return null;
  }
}

export function savePlosSettings(storage: StorageLike, settings: PlosSettings | null): void {
  if (settings) storage.setItem(PLOS_SETTINGS_KEY, JSON.stringify(settings));
  else storage.removeItem(PLOS_SETTINGS_KEY);
}

async function errorMessage(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown } };
    return typeof body.error?.message === 'string' ? body.error.message : null;
  } catch {
    return null;
  }
}

async function attempt(plan: PlanData, settings: PlosSettings, deps: Deps): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  try {
    return await deps.fetch(`${settings.url}/api/ext/v1/ingest/planner`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(plan),
      signal: controller.signal,
      credentials: 'omit',
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends the plan exactly as backed up. A network error or a 5xx gets one retry
 * after 2 s; a 4xx is never retried. Repeat syncs are safe: PLOS ignores
 * content identical to its latest snapshot.
 */
export async function syncToPlos(
  plan: PlanData,
  settings: PlosSettings,
  deps: Deps = {
    fetch: (...args) => fetch(...args),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    timeoutMs: SYNC_TIMEOUT_MS,
  },
): Promise<SyncResult> {
  let res: Response | null = null;
  for (let tries = 0; tries < 2; tries += 1) {
    if (tries > 0) await deps.sleep(RETRY_DELAY_MS);
    try {
      res = await attempt(plan, settings, deps);
    } catch {
      res = null;
      continue;
    }
    if (res.status < 500) break;
  }
  if (!res || res.status >= 500) return { ok: false, status: res?.status ?? null, message: OFFLINE };
  if (res.ok) {
    const body = (await res.json().catch(() => null)) as { data?: { status?: string } } | null;
    const status = body?.data?.status === 'UNCHANGED' ? 'UNCHANGED' : 'CREATED';
    return {
      ok: true,
      status,
      message: status === 'CREATED' ? 'Synced. Snapshot saved.' : 'Already up to date.',
    };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, message: RECONNECT };
  return {
    ok: false,
    status: res.status,
    message: (await errorMessage(res)) ?? `PLOS couldn't take this sync (error ${res.status}).`,
  };
}
