// 실제 Supabase에 대고 접근 제어를 검증하고, 제출용 요청·응답 기록(evidence/access-log.md)을 만든다.
// 실행: node tests/access.mjs
// 시험 계정 A·B(같은 무작위 비밀번호)를 새로 만든다. 비밀번호는 메모리에만 있고 파일·화면에 남지 않는다.
// 토큰은 앞 6글자만 남기고 가린다.
import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

const run = randomBytes(3).toString('hex');
const password = `Aa1!${randomBytes(18).toString('base64url')}`;
const log = [];
const failures = [];
let n = 0;

const mask = (t) => (t ? `${t.slice(0, 6)}…생략` : t);
const scrub = (value) => JSON.parse(JSON.stringify(value ?? null, (k, v) => {
  if (k === 'password') return '••••(가림)';
  if (k === 'access_token' || k === 'refresh_token') return mask(v);
  return v;
}));
const short = (v) => {
  const s = JSON.stringify(scrub(v));
  return s.length > 420 ? `${s.slice(0, 420)}… (이하 생략, 전체 ${s.length}자)` : s;
};

async function send(path, { method = 'POST', body, token, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* 본문이 JSON이 아니면 글자 그대로 */ }
  return { status: res.status, data };
}

// 요청 한 건을 기록하고 기대한 상태인지 확인한다.
async function check(label, expect, path, opts = {}, ok = () => true) {
  const res = await send(path, opts);
  const pass = [expect].flat().includes(res.status) && ok(res.data);
  if (!pass) failures.push(`${label}: ${res.status} ${short(res.data)}`);
  const shown = Object.entries({
    ...(opts.token && { Authorization: `Bearer ${mask(opts.token)}` }), ...opts.headers,
  }).map(([k, v]) => `${k}: ${v}`);
  log.push(`#### ${++n}. ${label} ${pass ? '' : '(기대와 다름)'}`, '```http',
    `${opts.method ?? 'POST'} ${path}`, ...shown, opts.body ? JSON.stringify(scrub(opts.body)) : '',
    '', `→ ${res.status} ${short(res.data)}`, '```', '');
  return res.data;
}
const title = (t) => log.push(`## ${t}`, '');
const note = (t) => log.push(t, '');

const rpc = (name) => `/rest/v1/rpc/${name}`;
const email = (who) => `t07-${who}-${run}@pds-test.dev`;
const login = (who, pw = password) => send('/auth/v1/token?grant_type=password', { body: { email: email(who), password: pw } });

async function signUp(who) {
  const res = await send('/auth/v1/signup', { body: { email: email(who), password } });
  if (!res.data.access_token) {
    throw new Error(`시험 계정을 만들지 못했습니다 (${res.status} ${short(res.data)}). Supabase 인증 설정에서 "Confirm email"이 꺼져 있는지 확인하세요.`);
  }
  return { token: res.data.access_token, id: res.data.user.id };
}

async function seed(who) {
  const plan = (await send(rpc('diary_save_plan'), { token: who.token, body: { p_data: { title: `시험 계획 ${run}`, period_start: '2026-01-01', period_end: '2026-01-02', priority: 2, success_criteria: '시험용', estimated_minutes: 30 } } })).data;
  const tasks = [];
  for (const t of ['시험 할 일 1', '시험 할 일 2']) {
    tasks.push((await send(rpc('diary_save_task'), { token: who.token, body: { p_data: { plan_id: plan.id, title: t, priority: 2, estimated_minutes: 10 } } })).data);
  }
  return { plan, tasks };
}

const list = async (who) => (await send(rpc('diary_list'), { token: who.token, body: {} })).data;
const counts = async (who) => Object.fromEntries(Object.entries(await list(who)).map(([k, v]) => [k, v.length]));

const health = await send('/auth/v1/health', { method: 'GET' });
const A = await signUp('a');
const B = await signUp('b');
Object.assign(A, await seed(A));
Object.assign(B, await seed(B));
const claims = JSON.parse(Buffer.from(A.token.split('.')[1], 'base64url'));

log.push('# 접근 제어 검증 기록', '',
  `- 실행 시각: ${new Date().toISOString()}`,
  `- 대상: ${SUPABASE_URL}`,
  `- 인증 서비스: Supabase Auth (${health.data.name ?? 'GoTrue'} ${health.data.version ?? '버전 확인 실패'})`,
  `- 시험 계정: A=${email('a')} (id ${A.id}), B=${email('b')} (id ${B.id}). 비밀번호는 적지 않습니다.`,
  `- 접근 토큰 유효 기간: exp - iat = ${claims.exp - claims.iat}초 (exp ${new Date(claims.exp * 1000).toISOString()})`,
  `- 자료 건수: A ${short(await counts(A))} / B ${short(await counts(B))}`, '');

title('확인 1. 로그인하지 않은 요청');
await check('성공: A가 로그인한 상태로 목록 요청', 200, rpc('diary_list'), { token: A.token, body: {} });
await check('거절: 같은 요청을 로그인 없이', 401, rpc('diary_list'), { body: {} });
await check('거절: 로그인 없이 B의 할 일 한 건 읽기', 401, rpc('diary_read'), { body: { p_kind: 'tasks', p_id: B.tasks[0].id } });
await check('거절: 로그인 없이 쓰기', 401, rpc('diary_save_plan'), { body: { p_data: { title: '몰래' } } });

title('확인 2. 다른 계정 자료 읽기·수정·삭제 (양방향)');
for (const [me, other, an, bn] of [[A, B, 'A', 'B'], [B, A, 'B', 'A']]) {
  const before = await counts(other);
  const beforeRows = JSON.stringify(await list(other));
  note(`### ${an} → ${bn}`);
  await check(`성공: ${an}가 자기 할 일 읽기`, 200, rpc('diary_read'), { token: me.token, body: { p_kind: 'tasks', p_id: me.tasks[0].id } });
  await check(`거절: ${an}가 ${bn}의 할 일 읽기`, 404, rpc('diary_read'), { token: me.token, body: { p_kind: 'tasks', p_id: other.tasks[0].id } });
  await check(`거절: ${an}가 ${bn}의 계획 읽기`, 404, rpc('diary_read'), { token: me.token, body: { p_kind: 'plans', p_id: other.plan.id } });
  const edit = { title: `${an}가 고침`, priority: 1, estimated_minutes: 1 };
  await check(`성공: ${an}가 자기 할 일 수정`, 200, rpc('diary_save_task'), { token: me.token, body: { p_id: me.tasks[0].id, p_data: edit } });
  await check(`거절: ${an}가 ${bn}의 할 일 수정`, 404, rpc('diary_save_task'), { token: me.token, body: { p_id: other.tasks[0].id, p_data: edit } });
  await check(`거절: ${an}가 ${bn}의 할 일 삭제`, 404, rpc('diary_delete_task'), { token: me.token, body: { p_id: other.tasks[0].id } });
  await check(`성공: ${an}가 자기 할 일 삭제`, 200, rpc('diary_delete_task'), { token: me.token, body: { p_id: me.tasks[1].id } });
  await check(`거절: ${an}가 ${bn}의 계획에 할 일 끼워 넣기`, 404, rpc('diary_save_task'), { token: me.token, body: { p_data: { plan_id: other.plan.id, ...edit } } });
  await check(`거절: ${an}가 ${bn}의 할 일 완료 처리`, 404, rpc('diary_complete_task'), { token: me.token, body: { p_task_id: other.tasks[0].id, p_key: randomUUID() } });
  const after = await counts(other);
  const same = JSON.stringify(await list(other)) === beforeRows;
  if (!same) failures.push(`${an}의 시도 뒤 ${bn}의 자료가 달라졌습니다`);
  note(`${bn}의 자료 건수 — 시도 전 ${short(before)} / 시도 후 ${short(after)}. 전체 내용 비교: ${same ? '완전히 같음, 새로 생긴 자료 없음' : '달라짐'}`);
}

title('확인 3. 주소·헤더·본문에 다른 계정을 적어도 내 자료만');
const mine = (data) => Object.values(data).flat().every((r) => r.user_id === A.id);
await check('주소에 B 지정', 200, `${rpc('diary_list')}?p_user_id=${B.id}`, { method: 'GET', token: A.token }, mine);
await check('헤더에 B 지정', 200, rpc('diary_list'), { token: A.token, body: {}, headers: { 'X-User-Id': B.id } }, mine);
await check('본문에 B 지정', 200, rpc('diary_list'), { token: A.token, body: { p_user_id: B.id } }, mine);
const bBefore = await counts(B);
await check('저장 본문에 user_id=B를 넣어도 A의 것으로 저장', 200, rpc('diary_save_task'), { token: A.token, body: { p_data: { plan_id: A.plan.id, title: '소유자 위조 시도', priority: 2, estimated_minutes: 5, user_id: B.id } } }, (r) => r.user_id === A.id);
note(`B의 자료 건수 — 전 ${short(bBefore)} / 후 ${short(await counts(B))}`);
const all = Object.values(await list(A)).flat();
const leaked = all.filter((r) => r.user_id !== A.id).length;
if (leaked) failures.push('A의 목록에 남의 자료가 있습니다');
note(`A의 목록 전체 ${all.length}행의 user_id를 하나씩 확인: A가 아닌 행 ${leaked}개, B의 계획·할 일 ID 포함 ${[B.plan.id, ...B.tasks.map((t) => t.id)].filter((id) => JSON.stringify(all).includes(id)).length}개`);
await check('거절: 로그인한 A가 과제 6의 옛 테이블을 직접 요청', [401, 403], '/rest/v1/plans?select=id', { method: 'GET', token: A.token });

title('확인 4. 로그아웃·비밀번호 변경 뒤 같은 값은 거절');
const s1 = (await login('a')).data;
await check('성공: 로그아웃 전', 200, rpc('diary_list'), { token: s1.access_token, body: {} });
await check('로그아웃', 204, '/auth/v1/logout?scope=global', { token: s1.access_token });
await check('거절: 로그아웃 뒤, 같은 주소·같은 방식·같은 토큰', 401, rpc('diary_list'), { token: s1.access_token, body: {} });
await check('거절: 로그아웃 뒤 갱신 토큰', 400, '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s1.refresh_token } });
const old = (await login('a')).data;
const current = (await login('a')).data;
const newPassword = `${password}-2`;
await check('성공: 비밀번호 변경 전의 토큰', 200, rpc('diary_list'), { token: old.access_token, body: {} });
await check('비밀번호 변경', 200, '/auth/v1/user', { method: 'PUT', token: current.access_token, body: { password: newPassword } }, () => true);
await check('앱과 같이 전체 로그아웃', 204, '/auth/v1/logout?scope=global', { token: current.access_token });
await check('거절: 변경 전에 발급한 토큰', 401, rpc('diary_list'), { token: old.access_token, body: {} });
await check('거절: 변경에 쓴 토큰', 401, rpc('diary_list'), { token: current.access_token, body: {} });

title('확인 5. 로그인·가입');
await check('성공: 맞는 비밀번호로 로그인', 200, '/auth/v1/token?grant_type=password', { body: { email: email('a'), password: newPassword } });
const wrong = await check('거절: 아이디는 맞고 비밀번호만 틀림', 400, '/auth/v1/token?grant_type=password', { body: { email: email('a'), password: `${password}x` } });
const none = await check('거절: 없는 아이디', 400, '/auth/v1/token?grant_type=password', { body: { email: email('nobody'), password } });
const sameAnswer = JSON.stringify(wrong) === JSON.stringify(none);
if (!sameAnswer) failures.push('두 로그인 실패 응답이 다릅니다');
note(`두 거절 응답 본문 비교: ${sameAnswer ? '완전히 같음' : '다름'}`);
await check('거절: 같은 이메일로 두 번째 가입', 422, '/auth/v1/signup', { body: { email: email('b'), password } });

// 저장값 비교(같은 비밀번호, 다른 해시)는 A·B가 같은 비밀번호여야 하므로 되돌린다.
const back = (await login('a', newPassword)).data;
await check('A의 비밀번호를 B와 같은 처음 값으로 되돌림', 200, '/auth/v1/user', { method: 'PUT', token: back.access_token, body: { password } });

title('부록. 5일 관찰의 순서 강제와 계정 삭제');
const C = await signUp('c');
await seed(C);
const obs = { question: '시험', metric: '시험', unit: '개', calc_rule: '시험', missing_rule: '시험', duplicate_rule: '시험', outlier_rule: '시험', rounding_rule: '시험', week_start: '월요일', plan_rule: '시험' };
await check('성공: 관찰 시작', 200, rpc('diary_start_observation'), { token: C.token, body: { p_data: obs } });
await check('성공: 1일차', 200, rpc('diary_add_day'), { token: C.token, body: { p_value: 1 } });
await check('거절: 같은 날짜에 두 번째 기록', 409, rpc('diary_add_day'), { token: C.token, body: { p_value: 2 } });
await check('거절: 2일차 전에 규칙 변경', 409, rpc('diary_change_rule'), { token: C.token, body: { p_rule: '시험', p_reason: '시험' } });
note(`계정 C의 삭제 전 자료: ${short(await counts(C))}`);
await check('계정 삭제', [200, 204], rpc('diary_delete_account'), { token: C.token, body: {} });
await check('거절: 삭제한 계정의 토큰', 401, rpc('diary_list'), { token: C.token, body: {} });
await check('거절: 삭제한 계정으로 로그인', 400, '/auth/v1/token?grant_type=password', { body: { email: email('c'), password } });
note(`계정 C id: ${C.id} (DB에 남은 행이 없는지는 SQL로 따로 확인)`);

const text = `${log.join('\n')}\n`;
if (text.includes(password)) throw new Error('기록에 비밀번호 원문이 섞였습니다. 파일을 쓰지 않습니다.');
await mkdir(new URL('../evidence', import.meta.url), { recursive: true });
await writeFile(new URL('../evidence/access-log.md', import.meta.url), text);
console.log(`요청 ${n}건 기록: evidence/access-log.md`);
console.log(failures.length ? `기대와 다른 결과 ${failures.length}건:\n- ${failures.join('\n- ')}` : '모두 기대한 대로입니다.');
process.exitCode = failures.length ? 1 : 0;
