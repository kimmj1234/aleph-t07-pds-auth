// Supabase Auth(GoTrue) REST 호출과 세션 보관. 비밀번호는 요청 본문으로만 보내고 어디에도 저장하지 않는다.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const STORE = 'pds7.session';
let session = JSON.parse(localStorage.getItem(STORE) || 'null');

export const currentEmail = () => session?.email ?? null;
export class SignedOut extends Error {}

function keep(data) {
  session = data && {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at,
    email: data.user.email,
  };
  if (session) localStorage.setItem(STORE, JSON.stringify(session));
  else localStorage.removeItem(STORE);
}

function call(path, body, token, method = 'POST') {
  return fetch(`${SUPABASE_URL}${path}`, {
    method,
    cache: 'no-store',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
}

// 아이디가 없을 때와 비밀번호가 틀렸을 때는 서버가 같은 오류(invalid_credentials)를 준다.
const MESSAGES = {
  invalid_credentials: '이메일 또는 비밀번호가 맞지 않습니다.',
  user_already_exists: '이미 가입된 이메일입니다. 로그인해 주세요.',
  email_exists: '이미 가입된 이메일입니다. 로그인해 주세요.',
  weak_password: '비밀번호가 너무 약합니다. 8자 이상으로 더 길게 만들어 주세요.',
  same_password: '지금 쓰는 비밀번호와 다르게 입력해 주세요.',
  over_request_rate_limit: '요청이 너무 잦습니다. 잠시 뒤에 다시 시도하세요.',
};

async function authError(res) {
  const body = await res.json().catch(() => ({}));
  return new Error(MESSAGES[body.error_code] ?? `요청이 거절됐습니다 (${res.status}).`);
}

export async function signUp(email, password) {
  const res = await call('/auth/v1/signup', { email, password });
  if (!res.ok) throw await authError(res);
  const data = await res.json();
  if (!data.access_token) throw new Error('가입은 됐지만 바로 로그인되지 않았습니다. 로그인해 주세요.');
  keep(data);
}

export async function signIn(email, password) {
  const res = await call('/auth/v1/token?grant_type=password', { email, password });
  if (!res.ok) throw await authError(res);
  keep(await res.json());
}

let refreshing;
function refresh() {
  // 갱신 토큰은 한 번만 쓸 수 있으므로 동시에 두 번 보내지 않는다.
  refreshing ??= (async () => {
    const res = await call('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token });
    if (!res.ok) {
      keep(null);
      throw new SignedOut('세션이 끝났습니다. 다시 로그인하세요.');
    }
    keep(await res.json());
  })().finally(() => { refreshing = null; });
  return refreshing;
}

const expiring = () => session.expires_at * 1000 < Date.now() + 30000;

// 로그인한 사람의 요청. 접근 토큰이 만료됐거나 거절되면 한 번만 갱신해 보고, 안 되면 SignedOut.
export async function rpc(name, args = {}) {
  if (!session) throw new SignedOut('로그인이 필요합니다.');
  if (expiring()) await refresh();
  let res = await call(`/rest/v1/rpc/${name}`, args, session.access_token);
  if (res.status === 401 && session) {
    await refresh();
    res = await call(`/rest/v1/rpc/${name}`, args, session.access_token);
  }
  if (res.status === 401) {
    keep(null);
    throw new SignedOut('세션이 끝났습니다. 다시 로그인하세요.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error([404, 409].includes(res.status) && body.message
      ? body.message
      : `서버가 요청을 거절했습니다 (${res.status}). 입력값을 확인하고 다시 시도하세요.`);
  }
  return res.status === 204 ? null : res.json();
}

// scope=global: 이 계정의 모든 세션을 서버에서 지운다. 지워진 세션의 토큰은 API가 401로 거절한다.
export async function signOut() {
  if (session) {
    if (expiring()) await refresh().catch(() => {});
    if (session) {
      const res = await call('/auth/v1/logout?scope=global', undefined, session.access_token);
      // 서버가 못 지웠으면 로그아웃했다고 말하지 않는다.
      if (!res.ok && res.status !== 401 && res.status !== 403) throw new Error('로그아웃하지 못했습니다. 다시 시도해 주세요.');
    }
  }
  keep(null);
}

export async function changePassword(password) {
  await rpc('diary_list'); // 세션이 살아 있는지 먼저 확인(필요하면 갱신)
  const res = await call('/auth/v1/user', { password }, session.access_token, 'PUT');
  if (!res.ok) throw await authError(res);
  await signOut(); // 이전에 발급한 값은 모두 못 쓰게 하고 새 비밀번호로 다시 로그인
}

export async function deleteAccount() {
  await rpc('diary_delete_account');
  keep(null);
}
