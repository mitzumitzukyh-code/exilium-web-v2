// tests/worker-cron-media.test.js
// Verifica:
// 1. /media/* devuelve 503 (sin 500 ni alerta a Discord) si EXILIUM_MEDIA no existe.
// 2. scheduled() despacha las 4 tareas desde el cron único `* * * * *` en minutos escalonados
//    y mantiene compatibilidad con expresiones legacy.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  syncAllPlayers: vi.fn(async () => ({ message: 'ok' })),
  buildGuildRanking: vi.fn(async () => ({ status: 'done' })),
  runNewsCron: vi.fn(async () => ({ fetched: 0 })),
  tickStateMachine: vi.fn(async () => {}),
  logError: vi.fn(async () => {}),
}));

vi.mock('../worker/players.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, syncAllPlayers: mocks.syncAllPlayers };
});
vi.mock('../worker/guild-ranking.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, buildGuildRanking: mocks.buildGuildRanking };
});
vi.mock('../worker/news-cron.js', () => ({
  runNewsCron: mocks.runNewsCron,
}));
vi.mock('../worker/casino.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, tickStateMachine: mocks.tickStateMachine };
});
vi.mock('../worker/errors.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, logError: mocks.logError };
});

import worker from '../worker/index.js';

function makeCtx() {
  const pending = [];
  return {
    pending,
    waitUntil(promise) {
      pending.push(promise);
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}

function makeEnv(extra = {}) {
  return {
    BLIZZARD_CLIENT_ID: 'test-id',
    BLIZZARD_CLIENT_SECRET: 'test-secret',
    EXILIUM_KV: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
    },
    ...extra,
  };
}

describe('GET /media/* sin R2 EXILIUM_MEDIA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('devuelve 503 claro sin lanzar global_unhandled ni alertar a Discord', async () => {
    const ctx = makeCtx();
    const env = makeEnv();
    const req = new Request('https://api.guild-exilium.com/media/test.mp4');

    const res = await worker.fetch(req, env, ctx);
    await ctx.flush();

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('EXILIUM_MEDIA');
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});

describe('scheduled() con cron unificado', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ejecuta casino y Blizzard en minuto 0 (00:00 UTC), sin juntar ranking ni noticias', async () => {
    const ctx = makeCtx();
    const env = makeEnv();

    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 0, 0) },
      env,
      ctx
    );
    await ctx.flush();

    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.syncAllPlayers).toHaveBeenCalledTimes(1);
    expect(mocks.buildGuildRanking).not.toHaveBeenCalled();
    expect(mocks.runNewsCron).not.toHaveBeenCalled();
  });

  it('ejecuta casino y guild ranking en minuto 2 (00:02 UTC)', async () => {
    const ctx = makeCtx();
    const env = makeEnv();

    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 0, 2) },
      env,
      ctx
    );
    await ctx.flush();

    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.buildGuildRanking).toHaveBeenCalledTimes(1);
    expect(mocks.syncAllPlayers).not.toHaveBeenCalled();
    expect(mocks.runNewsCron).not.toHaveBeenCalled();
  });

  it('ejecuta casino y noticias en 06:04 UTC', async () => {
    const ctx = makeCtx();
    const env = makeEnv();

    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 6, 4) },
      env,
      ctx
    );
    await ctx.flush();

    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.runNewsCron).toHaveBeenCalledTimes(1);
    expect(mocks.syncAllPlayers).not.toHaveBeenCalled();
    expect(mocks.buildGuildRanking).not.toHaveBeenCalled();
  });

  it('no ejecuta noticias en 01:04 UTC ni Blizzard en 01:03 UTC', async () => {
    const ctx1 = makeCtx();
    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 1, 4) },
      makeEnv(),
      ctx1
    );
    await ctx1.flush();
    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.runNewsCron).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const ctx2 = makeCtx();
    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 1, 3) },
      makeEnv(),
      ctx2
    );
    await ctx2.flush();
    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.syncAllPlayers).not.toHaveBeenCalled();
    expect(mocks.buildGuildRanking).not.toHaveBeenCalled();
    expect(mocks.runNewsCron).not.toHaveBeenCalled();
  });

  it('mantiene compatibilidad con cron legacy y captura errores de noticias y KV ranking', async () => {
    mocks.runNewsCron.mockRejectedValueOnce(new Error('rss down'));
    const ctx1 = makeCtx();
    await worker.scheduled(
      { cron: '0 */6 * * *', scheduledTime: Date.UTC(2026, 11, 25, 1, 1) },
      makeEnv(),
      ctx1
    );
    await ctx1.flush();
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(Error), 'cron_news', expect.any(Object));
    expect(mocks.tickStateMachine).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const envFailKv = makeEnv({
      EXILIUM_KV: {
        get: vi.fn(async () => { throw new Error('kv down'); }),
      },
    });
    const ctx2 = makeCtx();
    await worker.scheduled(
      { cron: '*/30 * * * *', scheduledTime: Date.UTC(2026, 11, 25, 1, 1) },
      envFailKv,
      ctx2
    );
    await ctx2.flush();
    expect(mocks.logError).toHaveBeenCalledWith(expect.any(Error), 'cron_guild_ranking', envFailKv);
  });

  it('omite Blizzard sync y guild ranking sin alertar a Discord cuando faltan credenciales', async () => {
    const envNoBlizzard = makeEnv({
      BLIZZARD_CLIENT_ID: undefined,
      BLIZZARD_CLIENT_SECRET: undefined,
    });

    const ctx1 = makeCtx();
    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 0, 0) },
      envNoBlizzard,
      ctx1
    );
    await ctx1.flush();
    expect(mocks.syncAllPlayers).not.toHaveBeenCalled();
    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const ctx2 = makeCtx();
    await worker.scheduled(
      { cron: '* * * * *', scheduledTime: Date.UTC(2026, 11, 25, 0, 2) },
      envNoBlizzard,
      ctx2
    );
    await ctx2.flush();
    expect(mocks.buildGuildRanking).not.toHaveBeenCalled();
    expect(mocks.tickStateMachine).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalled();
  });
});
