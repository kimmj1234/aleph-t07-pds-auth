-- 과제 7: 회원 인증·인가. schema.sql(과제 6)이 적용된 같은 Supabase 프로젝트에 이어서 한 번 실행한다.
-- 과제 6의 public 테이블(공개 데모)은 건드리지 않는다. 로그인 자료는 전부 diary 스키마에 둔다.
-- diary 스키마는 API에 노출하지 않으므로 테이블을 직접 부를 길이 없고, public.diary_* 함수가 유일한 문이다.
-- 함수는 security invoker라서 소유자 판정은 RLS(아래 "own" 정책)가 한다.

create schema diary;
revoke all on schema diary from public;
grant usage on schema diary to authenticated;

create table diary.plans (like public.plans including defaults including constraints including indexes);
create table diary.plan_revisions (like public.plan_revisions including defaults including constraints including indexes);
create table diary.tasks (like public.tasks including defaults including constraints including indexes);
create table diary.executions (like public.executions including defaults including constraints including indexes);
create table diary.completions (like public.completions including defaults including constraints);
create table diary.reviews (like public.reviews including defaults including constraints including indexes);

-- 5일 관찰: 질문·지표·단위·계산 규칙은 한 번 저장하면 바꿀 수 없다(update 권한 없음).
create table diary.observations (
  user_id uuid primary key default auth.uid(),
  question text not null check (char_length(btrim(question)) between 1 and 300),
  metric text not null check (char_length(btrim(metric)) between 1 and 100),
  unit text not null check (char_length(btrim(unit)) between 1 and 20),
  calc_rule text not null check (char_length(btrim(calc_rule)) between 1 and 500),
  missing_rule text not null check (char_length(btrim(missing_rule)) between 1 and 300),
  duplicate_rule text not null check (char_length(btrim(duplicate_rule)) between 1 and 300),
  outlier_rule text not null check (char_length(btrim(outlier_rule)) between 1 and 300),
  rounding_rule text not null check (char_length(btrim(rounding_rule)) between 1 and 300),
  week_start text not null check (week_start in ('월요일', '일요일')),
  plan_rule text not null check (char_length(btrim(plan_rule)) between 1 and 300),
  created_at timestamptz not null default now()
);
create table diary.observation_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  day_no smallint not null check (day_no between 1 and 5),
  day date not null,
  value integer not null check (value between 0 and 100000),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (user_id, day),
  unique (user_id, day_no)
);
create table diary.rule_changes (
  user_id uuid primary key default auth.uid(),
  new_rule text not null check (char_length(btrim(new_rule)) between 1 and 300),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  day1_id uuid not null references diary.observation_days (id) on delete cascade,
  day2_id uuid not null references diary.observation_days (id) on delete cascade,
  changed_at timestamptz not null default now()
);

-- 모든 테이블에 소유자. 계정을 지우면 자료도 함께 지워진다(on delete cascade).
do $$
declare t text;
begin
  foreach t in array array['plans','plan_revisions','tasks','executions','completions','reviews'] loop
    execute format('alter table diary.%I add column user_id uuid not null default auth.uid()', t);
  end loop;
  foreach t in array array['plans','plan_revisions','tasks','executions','completions','reviews','observations','observation_days','rule_changes'] loop
    execute format('alter table diary.%I add foreign key (user_id) references auth.users (id) on delete cascade', t);
    execute format('alter table diary.%I enable row level security', t);
    execute format('create policy own on diary.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create index on diary.%I (user_id)', t);
  end loop;
end $$;

alter table diary.plans add foreign key (source_review_id) references diary.reviews (id) on delete cascade;
alter table diary.reviews add foreign key (plan_id) references diary.plans (id) on delete cascade;
alter table diary.plan_revisions add foreign key (plan_id) references diary.plans (id) on delete cascade;
alter table diary.tasks add foreign key (plan_id) references diary.plans (id) on delete cascade;
alter table diary.executions add foreign key (task_id) references diary.tasks (id) on delete cascade;
alter table diary.completions add foreign key (task_id) references diary.tasks (id) on delete cascade;
alter table diary.completions add primary key (id), add unique (idempotency_key);
create unique index completions_one_active on diary.completions (task_id) where reverted_at is null;
create index on diary.completions (task_id);

grant select on all tables in schema diary to authenticated;
grant insert on diary.plans, diary.tasks, diary.executions, diary.completions, diary.reviews,
  diary.observations, diary.observation_days, diary.rule_changes to authenticated;
grant update on diary.plans, diary.tasks, diary.completions to authenticated;

create trigger plans_touch before update on diary.plans for each row execute function public.touch_updated_at();
create trigger tasks_touch before update on diary.tasks for each row execute function public.touch_updated_at();

create function diary.keep_plan_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into diary.plan_revisions (plan_id, user_id, revision, snapshot)
  select new.id, new.user_id, coalesce(max(revision), 0) + 1, to_jsonb(new)
  from diary.plan_revisions where plan_id = new.id;
  return null;
end $$;
create trigger plans_revision after insert or update on diary.plans for each row execute function diary.keep_plan_revision();

-- 날짜·일차·시각은 서버가 정한다. 3일차는 규칙을 바꾼 뒤에만 남길 수 있다.
create function diary.stamp_day() returns trigger language plpgsql set search_path = '' as $$
begin
  new.day := (now() at time zone 'Asia/Seoul')::date;
  new.created_at := now();
  select count(*) + 1 into new.day_no from diary.observation_days where user_id = new.user_id;
  if not exists (select 1 from diary.observations where user_id = new.user_id) then
    raise sqlstate 'PT409' using message = '먼저 관찰을 시작하세요.';
  end if;
  if exists (select 1 from diary.observation_days where user_id = new.user_id and day = new.day) then
    raise sqlstate 'PT409' using message = '오늘 기록은 이미 남겼습니다.';
  end if;
  if new.day_no > 5 then
    raise sqlstate 'PT409' using message = '5일 기록을 모두 남겼습니다.';
  end if;
  if new.day_no = 3 and not exists (select 1 from diary.rule_changes where user_id = new.user_id) then
    raise sqlstate 'PT409' using message = '3일차 전에 계획 규칙을 한 번 바꾸세요.';
  end if;
  return new;
end $$;
create trigger days_stamp before insert on diary.observation_days for each row execute function diary.stamp_day();

create function diary.stamp_rule_change() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from diary.observation_days where user_id = new.user_id) <> 2 then
    raise sqlstate 'PT409' using message = '규칙은 2일차를 남긴 뒤, 3일차를 남기기 전에만 바꿀 수 있습니다.';
  end if;
  select id into new.day1_id from diary.observation_days where user_id = new.user_id and day_no = 1;
  select id into new.day2_id from diary.observation_days where user_id = new.user_id and day_no = 2;
  new.changed_at := now();
  return new;
end $$;
create trigger rule_stamp before insert on diary.rule_changes for each row execute function diary.stamp_rule_change();

------------------------------------------------------------------ API (public.diary_*)

-- 남의 것과 없는 것을 구분하지 않고 404.
create function diary.not_found() returns void language plpgsql set search_path = '' as $$
begin
  raise sqlstate 'PT404' using message = '그런 자료가 없습니다.';
end $$;

-- p_user_id는 받아도 쓰지 않는다. 누구의 자료인지는 토큰만 정한다.
create function public.diary_list(p_user_id uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'plans', coalesce((select jsonb_agg(t) from diary.plans t), '[]'),
    'plan_revisions', coalesce((select jsonb_agg(t) from diary.plan_revisions t), '[]'),
    'tasks', coalesce((select jsonb_agg(t) from diary.tasks t), '[]'),
    'executions', coalesce((select jsonb_agg(t) from diary.executions t), '[]'),
    'completions', coalesce((select jsonb_agg(t) from diary.completions t), '[]'),
    'reviews', coalesce((select jsonb_agg(t) from diary.reviews t), '[]'),
    'observations', coalesce((select jsonb_agg(t) from diary.observations t), '[]'),
    'observation_days', coalesce((select jsonb_agg(t order by t.day_no) from diary.observation_days t), '[]'),
    'rule_changes', coalesce((select jsonb_agg(t) from diary.rule_changes t), '[]'));
$$;

create function public.diary_read(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare r jsonb;
begin
  if p_kind in ('plans', 'tasks', 'executions', 'reviews') then
    execute format('select to_jsonb(t) from diary.%I t where id = $1', p_kind) into r using p_id;
  end if;
  if r is null then perform diary.not_found(); end if;
  return r;
end $$;

create function public.diary_save_plan(p_data jsonb, p_id uuid default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare n diary.plans := jsonb_populate_record(null::diary.plans, p_data); r diary.plans;
begin
  if p_id is null then
    if n.source_review_id is not null and not exists (select 1 from diary.reviews where id = n.source_review_id) then
      perform diary.not_found();
    end if;
    insert into diary.plans (title, period_start, period_end, priority, success_criteria, estimated_minutes, source_review_id)
    values (n.title, n.period_start, n.period_end, n.priority, n.success_criteria, n.estimated_minutes, n.source_review_id)
    returning * into r;
  else
    update diary.plans set title = n.title, period_start = n.period_start, period_end = n.period_end,
      priority = n.priority, success_criteria = n.success_criteria, estimated_minutes = n.estimated_minutes
    where id = p_id returning * into r;
    if not found then perform diary.not_found(); end if;
  end if;
  return to_jsonb(r);
end $$;

create function public.diary_save_task(p_data jsonb, p_id uuid default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare n diary.tasks := jsonb_populate_record(null::diary.tasks, p_data); r diary.tasks;
begin
  if p_id is null then
    if not exists (select 1 from diary.plans where id = n.plan_id) then perform diary.not_found(); end if;
    insert into diary.tasks (plan_id, title, due_date, priority, tags, estimated_minutes)
    values (n.plan_id, n.title, n.due_date, n.priority, coalesce(n.tags, '{}'), n.estimated_minutes)
    returning * into r;
  else
    update diary.tasks set title = n.title, due_date = n.due_date, priority = n.priority,
      tags = coalesce(n.tags, '{}'), estimated_minutes = n.estimated_minutes
    where id = p_id returning * into r;
    if not found then perform diary.not_found(); end if;
  end if;
  return to_jsonb(r);
end $$;

create function public.diary_delete_task(p_id uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r diary.tasks;
begin
  update diary.tasks set deleted_at = now() where id = p_id returning * into r;
  if not found then perform diary.not_found(); end if;
  return to_jsonb(r);
end $$;

create function public.diary_add_execution(p_data jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare n diary.executions := jsonb_populate_record(null::diary.executions, p_data); r diary.executions;
begin
  if not exists (select 1 from diary.tasks where id = n.task_id) then perform diary.not_found(); end if;
  insert into diary.executions (task_id, started_at, ended_at, actual_minutes, blocker)
  values (n.task_id, n.started_at, n.ended_at, n.actual_minutes, n.blocker) returning * into r;
  return to_jsonb(r);
end $$;

create function public.diary_add_review(p_data jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare n diary.reviews := jsonb_populate_record(null::diary.reviews, p_data); r diary.reviews;
begin
  if not exists (select 1 from diary.plans where id = n.plan_id) then perform diary.not_found(); end if;
  insert into diary.reviews (plan_id, improvement, metrics) values (n.plan_id, n.improvement, n.metrics) returning * into r;
  return to_jsonb(r);
end $$;

create function public.diary_complete_task(p_task_id uuid, p_key uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from diary.tasks where id = p_task_id and deleted_at is null) then perform diary.not_found(); end if;
  insert into diary.completions (task_id, idempotency_key) values (p_task_id, p_key) on conflict do nothing;
  return (select to_jsonb(c) from diary.completions c where task_id = p_task_id and reverted_at is null);
end $$;

create function public.diary_reopen_task(p_task_id uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from diary.tasks where id = p_task_id) then perform diary.not_found(); end if;
  update diary.completions set reverted_at = now() where task_id = p_task_id and reverted_at is null;
  return 'true'::jsonb;
end $$;

create function public.diary_start_observation(p_data jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare n diary.observations := jsonb_populate_record(null::diary.observations, p_data); r diary.observations;
begin
  insert into diary.observations (question, metric, unit, calc_rule, missing_rule, duplicate_rule, outlier_rule, rounding_rule, week_start, plan_rule)
  values (n.question, n.metric, n.unit, n.calc_rule, n.missing_rule, n.duplicate_rule, n.outlier_rule, n.rounding_rule, n.week_start, n.plan_rule)
  returning * into r;
  return to_jsonb(r);
end $$;

create function public.diary_add_day(p_value integer, p_note text default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r diary.observation_days;
begin
  insert into diary.observation_days (value, note) values (p_value, p_note) returning * into r;
  return to_jsonb(r);
end $$;

create function public.diary_change_rule(p_rule text, p_reason text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare r diary.rule_changes;
begin
  insert into diary.rule_changes (new_rule, reason) values (p_rule, p_reason) returning * into r;
  return to_jsonb(r);
end $$;

-- 자기 계정만 지운다. 인자가 없다.
create function public.diary_delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

-- 로그아웃·비밀번호 변경으로 사라진 세션의 토큰은 만료 전이라도 모든 API 요청에서 401.
create function public.diary_check_session() returns void
language plpgsql security definer set search_path = '' as $$
declare claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if claims ->> 'role' = 'authenticated' and not exists (
    select 1 from auth.sessions s
    where s.id = (claims ->> 'session_id')::uuid and s.user_id = (claims ->> 'sub')::uuid
      and (s.not_after is null or s.not_after > now())
  ) then
    raise sqlstate 'PT401' using message = '세션이 끝났습니다. 다시 로그인하세요.';
  end if;
end $$;

revoke execute on all functions in schema diary from public;
grant execute on function diary.not_found() to authenticated;

-- Supabase는 public 함수에 anon 실행권을 기본으로 주므로 하나씩 거둔다.
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname like 'diary\_%' loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- 요청 전 검사는 모든 역할에서 불린다 (anon이면 아무것도 하지 않는다).
grant execute on function public.diary_check_session() to anon;

alter role authenticator set pgrst.db_pre_request = 'public.diary_check_session';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
