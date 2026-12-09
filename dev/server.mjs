// 화면 확인 전용 모의 서버. Supabase Auth와 diary_* 함수를 메모리에서 흉내 낸다.
// 보안 검증용이 아니다. 접근 제어 검증은 실제 DB에 tests/access.mjs를 돌린다. 배포본은 사용하지 않는다.
// 실행: node dev/server.mjs  →  http://localhost:4607
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const root = new URL('..', import.meta.url);
const PORT = 4607;
const users = new Map(); // email → { password }
const sessions = new Map(); // access token → email
const stores = new Map(); // email → 자료
const now = () => new Date().toISOString();
const empty = () => Object.fromEntries(['plans', 'plan_revisions', 'tasks', 'executions', 'completions', 'reviews', 'observations', 'observation_days', 'rule_changes'].map((t) => [t, []]));
const fail = (status, message, extra) => { throw Object.assign(new Error(message), { status, extra }); };

function issue(email) {
  const token = `local-${randomUUID()}`;
  sessions.set(token, email);
  return { access_token: token, refresh_token: token, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { email } };
}

function auth(path, body, email) {
  if (path === 'signup') {
    if (users.has(body.email)) fail(422, 'exists', { error_code: 'user_already_exists' });
    users.set(body.email, { password: body.password });
    stores.set(body.email, empty());
    return issue(body.email);
  }
  if (path === 'token') {
    if (body.refresh_token) return sessions.has(body.refresh_token) ? issue(sessions.get(body.refresh_token)) : fail(400, 'gone');
    if (users.get(body.email)?.password !== body.password) fail(400, 'bad', { error_code: 'invalid_credentials' });
    return issue(body.email);
  }
  if (!email) fail(401, 'no session');
  if (path === 'logout') { for (const [t, e] of sessions) if (e === email) sessions.delete(t); return {}; }
  users.get(email).password = body.password;
  return {};
}

function rpc(name, a, email) {
  const db = stores.get(email);
  const find = (t, id) => db[t].find((r) => r.id === id) ?? fail(404, '그런 자료가 없습니다.');
  const add = (t, row) => { const r = { id: randomUUID(), created_at: now(), ...row }; db[t].push(r); return r; };
  const revise = (p) => add('plan_revisions', { plan_id: p.id, recorded_at: now(), snapshot: { ...p }, revision: db.plan_revisions.filter((r) => r.plan_id === p.id).length + 1 });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  switch (name) {
    case 'diary_list': return db;
    case 'diary_save_plan': {
      const p = a.p_id ? Object.assign(find('plans', a.p_id), a.p_data) : add('plans', a.p_data);
      revise(p);
      return p;
    }
    case 'diary_save_task': return a.p_id ? Object.assign(find('tasks', a.p_id), a.p_data) : add('tasks', { deleted_at: null, ...a.p_data });
    case 'diary_delete_task': return Object.assign(find('tasks', a.p_id), { deleted_at: now() });
    case 'diary_add_execution': return add('executions', a.p_data);
    case 'diary_add_review': return add('reviews', a.p_data);
    case 'diary_complete_task':
      if (!db.completions.some((c) => c.task_id === a.p_task_id && !c.reverted_at)) add('completions', { task_id: a.p_task_id, completed_at: now(), reverted_at: null });
      return true;
    case 'diary_reopen_task': for (const c of db.completions) if (c.task_id === a.p_task_id) c.reverted_at ??= now(); return true;
    case 'diary_start_observation': return add('observations', a.p_data);
    case 'diary_add_day': {
      if (db.observation_days.some((d) => d.day === today)) fail(409, '오늘 기록은 이미 남겼습니다.');
      return add('observation_days', { day_no: db.observation_days.length + 1, day: today, value: a.p_value, note: a.p_note });
    }
    case 'diary_change_rule': return add('rule_changes', { new_rule: a.p_rule, reason: a.p_reason, changed_at: now(), day1_id: db.observation_days[0].id, day2_id: db.observation_days[1].id });
    case 'diary_delete_account': users.delete(email); stores.delete(email); return null;
    default: return fail(404, 'no function');
  }
}

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (code, type, data) => res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(data);
  try {
    const email = sessions.get(req.headers.authorization?.slice(7));
    if (/^\/(auth|rest)\//.test(url.pathname)) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      const name = url.pathname.split('/').pop();
      if (url.pathname.startsWith('/auth/')) return send(200, 'application/json', JSON.stringify(auth(name, body, email)));
      if (!email || !stores.has(email)) fail(401, 'no session');
      return send(200, 'application/json', JSON.stringify(rpc(name, body, email)));
    }
    if (url.pathname === '/config.js') return send(200, 'text/javascript', `export const SUPABASE_URL='';export const SUPABASE_KEY='local';`);
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!/^[\w-]+\.(html|js|css)$/.test(file)) return send(404, 'text/plain', 'not found');
    return send(200, TYPES[file.split('.').pop()], await readFile(new URL(file, root)));
  } catch (e) {
    return send(e.status ?? 400, 'application/json', JSON.stringify({ message: e.message, ...e.extra }));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}`));
