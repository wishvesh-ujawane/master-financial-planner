// Run with `pnpm --filter @workspace/master-financial-planner test` (Node's built-in test runner).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadPlosSettings,
  maskToken,
  normalizePlosUrl,
  savePlosSettings,
  syncToPlos,
  type PlosSettings,
} from './plos-sync.ts';
import type { PlanData } from './planner-store.ts';

const plan = {
  sampleData: false,
  profile: { age: 30, monthlyIncome: 1, monthlyExpenses: 1 },
  holdings: [],
  assets: [],
  liabilities: [],
  inflows: [],
  outflows: [],
  goals: [],
  assumptions: [],
} as PlanData;
const settings: PlosSettings = {
  url: 'https://plos.example.test',
  token: 'plos_pat_abc123def456_secretsecretsecretsecret',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function harness(responses: Array<Response | Error>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const sleeps: number[] = [];
  const deps = {
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (!next) throw new Error('no more responses');
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch,
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
    timeoutMs: 15_000,
  };
  return { deps, calls, sleeps };
}

test('CREATED: sends the plan with the bearer token and no cookies', async () => {
  const h = harness([json(200, { ok: true, data: { status: 'CREATED', snapshotId: 's1' } })]);
  const result = await syncToPlos(plan, settings, h.deps);
  assert.deepEqual(result, { ok: true, status: 'CREATED', message: 'Synced. Snapshot saved.' });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0]!.url, 'https://plos.example.test/api/ext/v1/ingest/planner');
  const init = h.calls[0]!.init;
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.deepEqual(init.headers, {
    Authorization: `Bearer ${settings.token}`,
    'Content-Type': 'application/json',
  });
  assert.deepEqual(JSON.parse(String(init.body)), plan);
});

test('UNCHANGED: already up to date', async () => {
  const h = harness([json(200, { ok: true, data: { status: 'UNCHANGED' } })]);
  assert.deepEqual(await syncToPlos(plan, settings, h.deps), {
    ok: true,
    status: 'UNCHANGED',
    message: 'Already up to date.',
  });
});

test('401 and 403: reconnect, no retry', async () => {
  for (const status of [401, 403]) {
    const h = harness([json(status, { ok: false, error: { code: 'X', message: 'x' } })]);
    const result = await syncToPlos(plan, settings, h.deps);
    assert.deepEqual(result, {
      ok: false,
      status,
      message: 'Reconnect PLOS: the token is invalid or revoked.',
    });
    assert.equal(h.calls.length, 1);
  }
});

test("422: shows PLOS's message, no retry", async () => {
  const message = "This is the planner's sample data. Enter your own numbers first.";
  const h = harness([json(422, { ok: false, error: { code: 'IMPORT_SAMPLE_DATA', message } })]);
  assert.deepEqual(await syncToPlos(plan, settings, h.deps), { ok: false, status: 422, message });
  assert.equal(h.sleeps.length, 0);
});

test('a network error is retried once after 2 s', async () => {
  const h = harness([new TypeError('Failed to fetch'), json(200, { ok: true, data: { status: 'CREATED' } })]);
  const result = await syncToPlos(plan, settings, h.deps);
  assert.equal(result.ok, true);
  assert.deepEqual(h.sleeps, [2000]);
  assert.equal(h.calls.length, 2);
});

test('two failures (5xx or network) end with the "data is safe" message', async () => {
  const h = harness([json(503, {}), new TypeError('Failed to fetch')]);
  assert.deepEqual(await syncToPlos(plan, settings, h.deps), {
    ok: false,
    status: null,
    message: "Couldn't reach PLOS. Your planner data is safe. Try again later.",
  });
  assert.equal(h.calls.length, 2);
});

test('settings: https only, origin kept, token masked, stored and cleared', () => {
  assert.equal(normalizePlosUrl('https://plos.example.test/board?x=1'), 'https://plos.example.test');
  assert.equal(normalizePlosUrl('http://plos.example.test'), null);
  assert.equal(normalizePlosUrl('not a url'), null);
  assert.equal(maskToken(settings.token), 'plos_pat_…cret');

  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  assert.equal(loadPlosSettings(storage), null);
  savePlosSettings(storage, settings);
  assert.deepEqual(loadPlosSettings(storage), settings);
  savePlosSettings(storage, null);
  assert.equal(loadPlosSettings(storage), null);
});
