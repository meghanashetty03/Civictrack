import { seed, snapshot, scores, audit, mutate, PEOPLE, WARDS, CATEGORIES, AppError } from './domain.mjs';
import { isDbConfigured } from './db.mjs';
import { getActorFromRequest, registerCitizen, loginUser } from './auth.mjs';
import {
  getFullState,
  createComplaintInDb,
  updateComplaintStatusInDb,
  verifyComplaintInDb
} from './repository.mjs';
import { verifyStatusLogChain } from './audit.mjs';
import { recalculateAllWardScores } from './scoring.mjs';

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...headers
    }
  });

export async function transact(repo, fn) {
  for (let i = 0; i < 6; i++) {
    const row = await repo.read();
    const s = JSON.parse(row.body);
    const result = await fn(s);
    if (await repo.cas(row.version, JSON.stringify(s))) return result;
  }
  throw new AppError('Another update arrived. Please try again.', 409);
}

export async function initialize(repo) {
  if (repo) {
    await repo.init(JSON.stringify(await seed()));
  }
}

export async function nightly(repo = null) {
  if (repo) {
    return transact(repo, s => snapshot(s));
  }
  if (isDbConfigured()) {
    return recalculateAllWardScores({ actorId: 'scheduler' });
  }
}

export async function api(request, repo = null) {
  try {
    const url = new URL(request.url);
    const path = url.pathname;

    // Cross-origin write check
    if (request.method === 'POST' && request.headers.get('origin') && request.headers.get('origin') !== url.origin) {
      throw new AppError('Cross-origin writes are not allowed.', 403);
    }

    // Determine current authenticated actor:
    // 1. From JWT cookie or header
    let actor = getActorFromRequest(request);

    // 2. Fallback to legacy cookie for domain test compatibility
    if (!actor) {
      const legacyId = request.headers.get('cookie')?.match(/(?:^|; )civic_persona=([^;]+)/)?.[1];
      actor = PEOPLE.find(p => p.id === legacyId) || null;
    }

    // --- Authentication Endpoints ---

    // Public Signup (strictly role = "citizen")
    if (path === '/api/auth/signup' && request.method === 'POST') {
      const body = await request.json();
      const { user, token } = await registerCitizen(body);
      const res = json({ user, token });
      res.headers.set(
        'set-cookie',
        `civic_token=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${url.protocol === 'https:' ? '; Secure' : ''}`
      );
      return res;
    }

    // Login with Email & Password
    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json();
      const { user, token } = await loginUser(body);
      const res = json({ user, token });
      res.headers.set(
        'set-cookie',
        `civic_token=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${url.protocol === 'https:' ? '; Secure' : ''}`
      );
      return res;
    }

    // Logout
    if (path === '/api/auth/logout' && request.method === 'POST') {
      const res = json({ ok: true });
      res.headers.set(
        'set-cookie',
        `civic_token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${url.protocol === 'https:' ? '; Secure' : ''}`
      );
      return res;
    }

    // Current User Me
    if (path === '/api/auth/me' && request.method === 'GET') {
      return json({ user: actor });
    }

    // Demo persona / session endpoint (kept for backward compatibility & testing)
    if (path === '/api/session' && request.method === 'POST') {
      const body = await request.json();
      const person = PEOPLE.find(p => p.id === body.id);
      if (body.id !== null && !person) throw new AppError('Unknown demo identity.');
      const res = json({ actor: person || null });
      res.headers.set(
        'set-cookie',
        `civic_persona=${person?.id || ''}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${url.protocol === 'https:' ? '; Secure' : ''}`
      );
      return res;
    }

    // --- State Endpoint ---
    if (request.method === 'GET' && path === '/api/state') {
      // Memory / legacy repo for tests
      if (repo) {
        await nightly(repo);
        const s = JSON.parse((await repo.read()).body);
        const latest = s.snapshots.at(-1);
        const current = scores(s).map(w => ({
          ...w,
          liveScore: w.score,
          score: latest.scores.find(x => x.ward === w.id)?.score ?? 0
        }));
        return json({
          actor,
          people: PEOPLE,
          wards: current,
          categories: CATEGORIES,
          complaints: s.complaints,
          snapshots: s.snapshots,
          lastScoreAt: latest.at,
          demo: true
        });
      }

      if (isDbConfigured()) {
        const fullState = await getFullState(actor);
        return json(fullState);
      }
    }

    // --- Audit Endpoint ---
    if (path === '/api/audit' && request.method === 'GET') {
      if (repo) {
        const s = JSON.parse((await repo.read()).body);
        return json({ ...await audit(s), events: s.events });
      }

      if (isDbConfigured()) {
        const auditResult = await verifyStatusLogChain();
        return json(auditResult);
      }
    }

    // --- Recalculate Scores Endpoint (Admin-only or scheduled) ---
    if (path === '/api/recalculate' || path === '/api/scores/recalculate') {
      if (request.method !== 'POST') throw new AppError('Method not allowed.', 405);
      if (!actor || (actor.role !== 'admin' && actor.role !== 'staff')) {
        throw new AppError('Only administrators and ward officers can run scoring.', 403);
      }

      if (repo) {
        const result = await transact(repo, s => mutate(s, 'recalculate', {}, actor));
        return json(result, 200);
      }

      if (isDbConfigured()) {
        const results = await recalculateAllWardScores({ actorId: String(actor.id) });
        return json({ ok: true, scores: results }, 200);
      }
    }

    // --- Mutations (Report, Status, Verify) ---
    if (request.method === 'POST' && ['/api/report', '/api/status', '/api/verify'].includes(path)) {
      if (Number(request.headers.get('content-length') || 0) > 1100000) {
        throw new AppError('Upload is too large.', 413);
      }
      const raw = await request.text();
      if (raw.length > 1100000) throw new AppError('Upload is too large.', 413);
      const body = JSON.parse(raw);

      if (repo) {
        const result = await transact(repo, s => mutate(s, path.slice(5), body, actor));
        return json(result, 200);
      }

      if (isDbConfigured()) {
        if (!actor) throw new AppError('Authentication required to perform this action.', 401);

        if (path === '/api/report') {
          const res = await createComplaintInDb({ ...body, actor });
          return json(res, 200);
        }
        if (path === '/api/status') {
          const res = await updateComplaintStatusInDb({ ...body, actor });
          return json(res, 200);
        }
        if (path === '/api/verify') {
          const res = await verifyComplaintInDb({ ...body, actor });
          return json(res, 200);
        }
      }
    }

    throw new AppError('Endpoint not found.', 404);
  } catch (e) {
    if (e instanceof SyntaxError) return json({ error: 'Invalid JSON request.' }, 400);
    if (!(e instanceof AppError)) console.error(e);
    return json({ error: e instanceof AppError ? e.message : 'Server error. Please try again.' }, e.status || 500);
  }
}
