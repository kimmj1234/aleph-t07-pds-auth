import * as A from './auth.js';
import * as L from './logic.js';

const $ = (s) => document.querySelector(s);
const PRIORITY = { 1: '높음', 2: '보통', 3: '낮음' };
let db = {};
let planId = new URLSearchParams(location.search).get('plan');
let evidenceKey = null;

// 사용자 입력은 항상 텍스트 노드로만 들어간다 (innerHTML을 쓰지 않음).
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== false && c != null));
  return el;
}

const rpc = A.rpc;

async function load() {
  db = await rpc('diary_list');
  render();
}

function fail(err) {
  if (err instanceof A.SignedOut) {
    showGate(err.message);
    return;
  }
  const box = $('#error');
  box.hidden = false;
  box.textContent = err instanceof TypeError ? '서버에 연결하지 못했습니다. 네트워크를 확인하고 새로고침하세요.' : err.message;
}

// 저장 → 다시 읽기. 성공해야만 토스트를 띄운다.
async function save(request, message) {
  try {
    await request();
    $('#error').hidden = true;
    await load();
    if (message) toast(message);
    return true;
  } catch (err) {
    fail(err);
    return err;
  }
}

let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

const when = (iso) => new Intl.DateTimeFormat('ko-KR', {
  timeZone: L.TZ, month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(iso));

const plan = () => db.plans.find((p) => p.id === planId);
const stats = () => L.review({ planId, tasks: db.tasks, executions: db.executions, completions: db.completions });
const taskById = (id) => db.tasks.find((t) => t.id === id);

function defaultPlan() {
  // 실행 기록이 가장 최근인 계획, 없으면 가장 최근에 만든 계획
  const lastRun = [...db.executions].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return (lastRun && taskById(lastRun.task_id)?.plan_id)
    || [...db.plans].sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.id;
}

function render() {
  if (!plan()) planId = defaultPlan();
  renderCover();
  renderWatch();
  const has = !!plan();
  for (const s of document.querySelectorAll('.plan-only')) s.hidden = !has;
  if (!has) return;
  renderPlan();
  renderTasks();
  renderRuns();
  renderSee();
}

/* ---------- 표지: 예상과 실제의 어긋남 ---------- */
function bar(label, value, max, kind) {
  const fill = h('i', { class: kind });
  fill.style.setProperty('--w', max && value ? Math.max(value / max, 0.04) : 0);
  return h('div', { class: 'bar' }, h('span', {}, label), h('div', { class: 'track' }, fill), h('b', {}, L.minutes(value)));
}

function renderCover() {
  $('#plan-tabs').replaceChildren(...[...db.plans]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((p) => h('button', {
      type: 'button', class: 'pill', 'aria-pressed': String(p.id === planId),
      onclick: () => { planId = p.id; evidenceKey = null; history.replaceState(null, '', `?plan=${p.id}`); render(); },
    }, p.title)));

  const p = plan();
  if (!p) {
    $('#cover-title').textContent = '첫 계획을 세워 보세요';
    $('#cover-sub').textContent = '지금 실제로 하고 있는 일 하나를 고르면 됩니다.';
    $('#drift').replaceChildren();
    return;
  }
  const r = stats();
  $('#cover-title').textContent = p.title;
  $('#cover-sub').textContent = `${p.period_start}부터 ${p.period_end}까지, 할 일 ${r.planned.length}개 중 ${r.done.length}개 완료`;
  const max = Math.max(r.estimated, r.actual);
  const verdict = !r.runs.length ? '실행 기록이 아직 없습니다'
    : r.diff === 0 ? '할 일 예상 합과 실제가 같습니다'
      : `실제가 할 일 예상 합보다 ${L.minutes(Math.abs(r.diff))} ${r.diff > 0 ? '깁니다' : '짧습니다'}`
        + (r.estimated ? ` (예상 합의 ${Math.round((r.actual / r.estimated) * 100)}%)` : '');
  $('#drift').replaceChildren(
    h('p', { class: 'verdict' }, verdict),
    bar('할 일 예상 합', r.estimated, max, 'est'),
    bar('실제', r.actual, max, 'act'),
  );
}

/* ---------- 계획 ---------- */
const FIELD_LABEL = { title: '제목', period_start: '시작일', period_end: '종료일', priority: '우선순위', success_criteria: '성공 기준', estimated_minutes: '예상 시간' };
const show = (key, v) => (key === 'priority' ? PRIORITY[v] : key === 'estimated_minutes' ? L.minutes(v) : v);

function renderPlan() {
  const p = plan();
  const source = db.reviews.find((r) => r.id === p.source_review_id);
  const fact = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  $('#plan-facts').replaceChildren(...[
    source && h('p', { class: 'sticky' }, h('span', {}, '지난 회고에서 가져온 개선점'), source.improvement),
    h('dl', { class: 'facts' },
      fact('기간', `${p.period_start} ~ ${p.period_end}`),
      fact('우선순위', PRIORITY[p.priority]),
      fact('성공 기준', p.success_criteria),
      fact('예상 시간', `${L.minutes(p.estimated_minutes)} (${p.estimated_minutes}분)`),
      fact('계획 ID', h('code', {}, p.id))),
  ].filter(Boolean));

  const revs = db.plan_revisions.filter((r) => r.plan_id === p.id).sort((a, b) => b.revision - a.revision);
  $('#revisions').replaceChildren(...revs.map((rev, i) => {
    const before = revs[i + 1]?.snapshot;
    const lines = Object.keys(FIELD_LABEL)
      .filter((k) => !before || before[k] !== rev.snapshot[k])
      .map((k) => h('li', {}, h('span', {}, FIELD_LABEL[k]),
        h('div', {}, before ? [h('del', {}, show(k, before[k])), h('ins', {}, show(k, rev.snapshot[k]))] : show(k, rev.snapshot[k]))));
    return h('li', { class: i === 0 ? 'now' : '' },
      h('time', {}, when(rev.recorded_at)),
      h('strong', {}, before ? `${rev.revision - 1}번째 수정` : '최초 계획'),
      h('ul', { class: 'changes' }, lines));
  }));
}

/* ---------- 실행 ---------- */
function renderTasks() {
  const form = $('#filters');
  const r = stats();
  const tags = [...new Set(r.planned.flatMap((t) => t.tags))].sort();
  const chosen = form.tag.value;
  form.tag.replaceChildren(h('option', { value: '' }, '전체'), ...tags.map((t) => h('option', { value: t }, t)));
  form.tag.value = tags.includes(chosen) ? chosen : '';

  const f = Object.fromEntries(new FormData(form));
  const list = L.sortTasks(L.filterTasks(r.planned, db.completions, f), f.sort);
  $('#sort-note').textContent = `${list.length}개 표시, 정렬 기준: ${L.sortRule(f.sort)}`;

  const ul = $('#tasks');
  if (!list.length) {
    ul.replaceChildren(h('li', { class: 'empty' }, r.planned.length ? '조건에 맞는 할 일이 없습니다. 검색어나 필터를 바꿔 보세요.' : '할 일을 하나 추가하면 여기에 나타납니다.'));
    return;
  }
  ul.replaceChildren(...list.map((t) => taskRow(t, r)));
}

function taskRow(t, r) {
  const done = L.activeCompletion(db.completions, t.id);
  const mine = db.completions.filter((c) => c.task_id === t.id);
  const spent = r.runs.filter((e) => e.task_id === t.id).reduce((n, e) => n + e.actual_minutes, 0);
  const late = r.late.includes(t);
  const key = crypto.randomUUID(); // 같은 버튼을 연달아 눌러도 같은 키 → 서버에서 1건
  const check = h('button', {
    type: 'button', class: 'check', 'aria-pressed': String(!!done),
    'aria-label': done ? `${t.title}: 완료됨` : `${t.title}: 완료 처리`,
    onclick: () => { if (!done) save(() => rpc('diary_complete_task', { p_task_id: t.id, p_key: key }), '완료로 표시했습니다'); },
  });
  const max = Math.max(t.estimated_minutes, spent) || 1;
  const gauge = h('div', { class: 'gauge', role: 'img', 'aria-label': `예상 ${L.minutes(t.estimated_minutes)}, 실제 ${L.minutes(spent)}` }, h('i', { class: 'est' }), h('i', { class: 'act' }));
  gauge.children[0].style.setProperty('--w', t.estimated_minutes / max);
  gauge.children[1].style.setProperty('--w', spent / max);

  let armed = false;
  const del = h('button', {
    type: 'button', class: 'link danger',
    onclick: (e) => {
      if (!armed) {
        armed = true;
        e.target.textContent = '한 번 더 눌러 삭제';
        setTimeout(() => { armed = false; e.target.textContent = '삭제'; }, 3000);
        return;
      }
      save(() => rpc('diary_delete_task', { p_id: t.id }), '삭제했습니다');
    },
  }, '삭제');

  return h('li', { id: `task-${t.id}`, class: `task p${t.priority}${done ? ' done' : ''}`, tabindex: '-1' },
    check,
    h('div', { class: 'body' },
      h('p', { class: 'title' }, t.title),
      h('p', { class: 'meta' },
        h('span', { class: 'prio' }, `우선순위 ${PRIORITY[t.priority]}`),
        t.due_date && h('span', { class: late ? 'late' : '' }, `마감 ${t.due_date}${late ? ' 지남' : ''}`),
        t.tags.map((tag) => h('span', { class: 'tag' }, `#${tag}`)),
        mine.length > 0 && h('span', {}, `완료 기록 ${done ? 1 : 0}건${mine.length > (done ? 1 : 0) ? `, 취소 ${mine.length - (done ? 1 : 0)}건` : ''}`))),
    h('div', { class: 'time' }, gauge, h('p', {}, `${L.minutes(spent)} / ${L.minutes(t.estimated_minutes)}`)),
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'link', onclick: () => runDialog(t.id) }, '시간 기록'),
      done && h('button', { type: 'button', class: 'link', onclick: () => save(() => rpc('diary_reopen_task', { p_task_id: t.id }), '진행 중으로 되돌렸습니다') }, '완료 취소'),
      h('button', { type: 'button', class: 'link', onclick: () => taskDialog(t) }, '수정'),
      del));
}

function runItem(e) {
  return h('li', { id: `run-${e.id}`, tabindex: '-1' },
    h('time', {}, `${when(e.started_at)}부터 ${when(e.ended_at)}까지`),
    h('strong', {}, taskById(e.task_id)?.title ?? '(알 수 없는 할 일)'),
    h('p', {}, `실제 ${L.minutes(e.actual_minutes)}`),
    e.blocker && h('p', { class: 'blocker' }, `막힘: ${e.blocker}`),
    h('button', { type: 'button', class: 'link', onclick: () => goTask(e.task_id) }, '연결된 할 일 보기'));
}

function renderRuns() {
  const runs = [...stats().runs].sort((a, b) => b.started_at.localeCompare(a.started_at));
  $('#runs').replaceChildren(...(runs.length ? runs.map(runItem) : [h('li', {}, '할 일의 "시간 기록"을 누르면 여기에 쌓입니다.')]));
}

function flash(el) {
  el.scrollIntoView({ block: 'center' });
  el.focus({ preventScroll: true });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

function goTask(id) {
  const form = $('#filters');
  form.q.value = '';
  form.status.value = 'all';
  form.priority.value = '';
  form.tag.value = '';
  renderTasks();
  const el = document.getElementById(`task-${id}`);
  if (el) flash(el);
}

/* ---------- 회고 ---------- */
function metricDefs(r) {
  const taskLine = (t, extra) => h('li', {},
    h('span', {}, t.title), h('em', {}, extra(t)),
    h('button', { type: 'button', class: 'link', onclick: () => goTask(t.id) }, '기록 보기'));
  const spent = (t) => r.runs.filter((e) => e.task_id === t.id).reduce((n, e) => n + e.actual_minutes, 0);
  return [
    ['planned', '계획한 일', `${r.planned.length}개`, '삭제하지 않은 할 일', () => r.planned.map((t) => taskLine(t, () => `우선순위 ${PRIORITY[t.priority]}`))],
    ['done', '완료', `${r.done.length}개`, '지금 완료 상태', () => r.done.map((t) => taskLine(t, () => `완료 ${when(L.activeCompletion(db.completions, t.id).completed_at)}`))],
    ['late', '지연', `${r.late.length}개`, '미완료이고 마감일이 오늘 전', () => r.late.map((t) => taskLine(t, () => `마감 ${t.due_date}`))],
    ['blocked', '막힘', `${r.blocked.length}개`, '막힘 사유가 있는 할 일', () => r.blocked.map((t) => taskLine(t, () => r.runs.filter((e) => e.task_id === t.id && e.blocker?.trim()).map((e) => e.blocker).join(' / ')))],
    ['estimated', '예상 시간', L.minutes(r.estimated), '할 일 예상 시간의 합', () => r.planned.map((t) => taskLine(t, () => L.minutes(t.estimated_minutes)))],
    ['actual', '실제 시간', L.minutes(r.actual), '실행 기록의 합', () => r.runs.map((e) => h('li', {},
      h('span', {}, taskById(e.task_id).title), h('em', {}, `${when(e.started_at)}, ${L.minutes(e.actual_minutes)}`),
      h('button', { type: 'button', class: 'link', onclick: () => flash(document.querySelector(`#runs #run-${CSS.escape(e.id)}`)) }, '기록 보기')))],
    ['diff', '차이', `${r.diff > 0 ? '+' : ''}${L.minutes(r.diff)}`, '실제에서 예상을 뺀 값', () => r.planned.map((t) => taskLine(t, () => `${L.minutes(spent(t))} - ${L.minutes(t.estimated_minutes)} = ${L.minutes(spent(t) - t.estimated_minutes)}`))],
  ];
}

function renderSee() {
  const r = stats();
  const defs = metricDefs(r);
  $('#metrics').replaceChildren(...defs.map(([key, label, value, hint]) => {
    const button = h('button', {
      type: 'button', class: `metric m-${key}`, 'aria-expanded': String(evidenceKey === key), 'aria-controls': 'evidence',
      onclick: () => {
        evidenceKey = evidenceKey === key ? null : key;
        renderSee();
        $(`.m-${key}`).focus({ preventScroll: true });
        if (evidenceKey) $('#evidence').scrollIntoView({ block: 'nearest' });
      },
    }, h('span', {}, label), h('b', {}, value), h('small', {}, hint));
    return button;
  }));

  const box = $('#evidence');
  const def = defs.find(([key]) => key === evidenceKey);
  box.hidden = !def;
  if (def) {
    const items = def[4]();
    box.replaceChildren(
      h('h3', {}, `${def[1]} ${def[2]}의 근거`),
      items.length ? h('ul', {}, items) : h('p', {}, '해당하는 기록이 없습니다.'));
  }

  const mine = db.reviews.filter((v) => v.plan_id === planId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  $('#reviews').replaceChildren(...mine.map((v) => {
    const next = db.plans.find((p) => p.source_review_id === v.id);
    return h('li', {},
      h('p', { class: 'title' }, v.improvement),
      h('p', { class: 'meta' }, h('span', {}, when(v.created_at)), h('span', {}, `당시 ${v.metrics.done}/${v.metrics.planned} 완료, 차이 ${L.minutes(v.metrics.diff)}`)),
      next
        ? h('button', { type: 'button', class: 'link', onclick: () => { planId = next.id; evidenceKey = null; render(); window.scrollTo({ top: 0 }); } }, `반영한 계획 열기: ${next.title}`)
        : h('button', { type: 'button', class: 'btn small', onclick: () => planDialog(null, v) }, '이 개선점으로 다음 계획 만들기'));
  }));
}

/* ---------- 입력 창 ---------- */
let submit;
const dialog = $('#dialog');

function openDialog(title, fields, onSubmit, saveLabel = '저장') {
  $('#dialog-title').textContent = title;
  $('#dialog-save').textContent = saveLabel;
  $('#dialog-save').hidden = !onSubmit;
  $('#dialog-fields').replaceChildren(...fields);
  $('#dialog-error').hidden = true;
  submit = onSubmit;
  dialog.showModal();
}

$('#dialog-cancel').addEventListener('click', () => dialog.close());
$('#dialog-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('#dialog-save');
  button.disabled = true;
  const result = await submit(Object.fromEntries(new FormData(e.target)));
  button.disabled = false;
  if (result === true) dialog.close();
  else {
    $('#dialog-error').hidden = false;
    $('#dialog-error').textContent = result.message;
  }
});

const field = (label, props, wide) => {
  const { options, value = '', tag = 'input', ...rest } = props;
  const el = options
    ? h('select', rest, options.map(([v, text]) => h('option', { value: v }, text)))
    : h(tag, rest);
  el.value = value;
  return h('label', { class: wide ? 'wide' : '' }, h('span', {}, label), el);
};
const priorityField = (value) => field('우선순위', { name: 'priority', value, options: Object.entries(PRIORITY) });
const minutesField = (label, name, value) => field(label, { name, value, type: 'number', min: 0, max: 100000, required: true, inputmode: 'numeric' });

function planDialog(p, fromReview) {
  const today = L.seoulDate();
  openDialog(p ? '계획 고치기' : '새 계획', [
    fromReview && h('p', { class: 'sticky wide' }, h('span', {}, '반영할 개선점'), fromReview.improvement),
    field('제목', { name: 'title', value: p?.title, required: true, maxlength: 200 }, true),
    field('시작일', { name: 'period_start', type: 'date', value: p?.period_start ?? today, required: true }),
    field('종료일', { name: 'period_end', type: 'date', value: p?.period_end ?? today, required: true }),
    priorityField(p?.priority ?? 2),
    minutesField('예상 시간(분)', 'estimated_minutes', p?.estimated_minutes ?? 60),
    field('성공 기준', { tag: 'textarea', name: 'success_criteria', value: p?.success_criteria, required: true, maxlength: 1000, rows: 3 }, true),
  ].filter(Boolean), (d) => {
    if (d.period_end < d.period_start) return Promise.resolve(new Error('종료일이 시작일보다 빠릅니다.'));
    const body = { ...d, priority: Number(d.priority), estimated_minutes: Number(d.estimated_minutes) };
    if (p) return save(() => rpc('diary_save_plan', { p_data: body, p_id: p.id }), '고쳤습니다. 이전 내용은 수정 이력에 있습니다');
    return save(async () => {
      const row = await rpc('diary_save_plan', { p_data: { ...body, source_review_id: fromReview?.id ?? null } });
      planId = row.id;
      history.replaceState(null, '', `?plan=${row.id}`);
    }, '계획을 만들었습니다');
  });
}

function taskDialog(t) {
  openDialog(t ? '할 일 수정' : '할 일 추가', [
    field('할 일', { name: 'title', value: t?.title, required: true, maxlength: 200 }, true),
    field('마감일', { name: 'due_date', type: 'date', value: t ? t.due_date ?? '' : plan().period_end }),
    priorityField(t?.priority ?? 2),
    minutesField('예상 시간(분)', 'estimated_minutes', t?.estimated_minutes ?? 30),
    field('태그(쉼표로 구분)', { name: 'tags', value: t?.tags.join(', '), maxlength: 300 }),
  ], (d) => {
    const body = { title: d.title, due_date: d.due_date || null, priority: Number(d.priority), estimated_minutes: Number(d.estimated_minutes), tags: L.parseTags(d.tags) };
    return t
      ? save(() => rpc('diary_save_task', { p_data: body, p_id: t.id }), '수정했습니다')
      : save(() => rpc('diary_save_task', { p_data: { ...body, plan_id: planId } }), '할 일을 추가했습니다');
  });
}

function runDialog(taskId) {
  const now = new Date();
  const start = field('시작 시각', { name: 'start', type: 'datetime-local', required: true, value: L.isoToSeoulInput(new Date(now - 30 * 60000).toISOString()) });
  const end = field('종료 시각', { name: 'end', type: 'datetime-local', required: true, value: L.isoToSeoulInput(now.toISOString()) });
  const actual = minutesField('실제 소요 시간(분)', 'actual_minutes', 30);
  const recalc = () => {
    const d = (new Date(end.lastChild.value) - new Date(start.lastChild.value)) / 60000;
    if (d >= 0) actual.lastChild.value = d;
  };
  start.addEventListener('change', recalc);
  end.addEventListener('change', recalc);
  openDialog('실행 기록', [
    h('p', { class: 'wide dialog-sub' }, taskById(taskId).title),
    start, end, actual,
    field('막힘 사유(없으면 비움)', { name: 'blocker', maxlength: 500 }, true),
  ], (d) => {
    if (d.end < d.start) return Promise.resolve(new Error('종료 시각이 시작 시각보다 빠릅니다.'));
    return save(() => rpc('diary_add_execution', {
      p_data: { task_id: taskId, started_at: L.seoulToISO(d.start), ended_at: L.seoulToISO(d.end), actual_minutes: Number(d.actual_minutes), blocker: d.blocker.trim() || null },
    }), '실행 기록을 저장했습니다');
  });
}

/* ---------- 연결 ---------- */
$('#new-plan').addEventListener('click', () => planDialog());
$('#edit-plan').addEventListener('click', () => planDialog(plan()));
$('#new-task').addEventListener('click', () => taskDialog());

const filters = $('#filters');
filters.sort.replaceChildren(...Object.entries(L.SORTS).map(([v, s]) => h('option', { value: v }, s.label)));
filters.addEventListener('input', renderTasks);
filters.addEventListener('submit', (e) => e.preventDefault());

$('#improve').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const r = stats();
  const metrics = { planned: r.planned.length, done: r.done.length, late: r.late.length, blocked: r.blocked.length, estimated: r.estimated, actual: r.actual, diff: r.diff };
  const ok = await save(() => rpc('diary_add_review', { p_data: { plan_id: planId, improvement: form.improvement.value.trim(), metrics } }), '회고를 저장했습니다');
  if (ok === true) form.reset();
});

$('#export').addEventListener('click', async () => {
  try {
    await load();
    const data = { exported_at: new Date().toISOString(), schema: 'contracts/pds-schema-v3.json', account: A.currentEmail(), timezone: L.TZ, duration_unit: 'minutes', ...db };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: `pds-diary-${L.seoulDate()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('파일 하나로 내보냈습니다');
  } catch (err) {
    fail(err);
  }
});

/* ---------- 5일 관찰 ---------- */
const RULE_DEFAULTS = {
  missing_rule: '기록하지 않은 날짜는 0으로 채우지 않고 빼며, 기록한 날 5개만 센다',
  duplicate_rule: '한 날짜에는 한 건만 저장하고, 두 번째 저장은 서버가 거절한다',
  outlier_rule: '크거나 작은 값도 지우지 않고 그대로 계산하며, 이유를 메모에 적는다',
  rounding_rule: '평균은 소수 첫째 자리까지 반올림한다',
};
const RULE_LABEL = {
  metric: '지표', unit: '단위', calc_rule: '계산 규칙', missing_rule: '빠진 값', duplicate_rule: '겹친 값',
  outlier_rule: '튀는 값', rounding_rule: '반올림', week_start: '한 주의 시작', plan_rule: '처음 계획 규칙',
};

function watchForm(cls, fields, buttonText, onSubmit) {
  return h('form', {
    class: cls,
    onsubmit: async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      await onSubmit(Object.fromEntries(new FormData(e.target)));
      button.disabled = false;
    },
  }, fields, h('button', { class: 'btn' }, buttonText));
}

function startForm() {
  const text = (label, name, placeholder, max, value) => field(label, { name, placeholder, value, required: true, maxlength: max }, true);
  return watchForm('fields watch-start', [
    h('p', { class: 'wide lead' }, '1일차를 남기기 전에 아래를 정합니다. 저장하면 바꿀 수 없습니다.'),
    text('답하려는 질문 한 문장', 'question', '예: 할 일을 5개까지만 잡으면 더 많이 끝낼까?', 300),
    field('지표', { name: 'metric', placeholder: '예: 하루에 완료한 할 일 수', required: true, maxlength: 100 }),
    field('단위', { name: 'unit', placeholder: '예: 개, 분', required: true, maxlength: 20 }),
    text('계산 규칙', 'calc_rule', '예: 그날 완료한 할 일을 센다. 합계는 일별 값의 합, 평균은 합계 ÷ 일수', 500),
    text('지금의 계획 규칙', 'plan_rule', '예: 할 일을 생각나는 대로 모두 적는다', 300),
    text('빠진 값', 'missing_rule', '', 300, RULE_DEFAULTS.missing_rule),
    text('겹친 값', 'duplicate_rule', '', 300, RULE_DEFAULTS.duplicate_rule),
    text('튀는 값', 'outlier_rule', '', 300, RULE_DEFAULTS.outlier_rule),
    text('반올림', 'rounding_rule', '', 300, RULE_DEFAULTS.rounding_rule),
    field('한 주의 시작', { name: 'week_start', value: '월요일', options: [['월요일', '월요일'], ['일요일', '일요일']] }),
  ], '관찰 시작', (d) => save(() => rpc('diary_start_observation', { p_data: d }), '관찰을 시작했습니다'));
}

function renderWatch() {
  const box = $('#watch-body');
  const o = db.observations[0];
  if (!o) {
    if (!box.querySelector('.watch-start')) box.replaceChildren(startForm());
    return;
  }
  const days = db.observation_days;
  const change = db.rule_changes[0];
  const today = L.seoulDate();
  const recordedToday = days.some((d) => d.day === today);

  const stamps = h('ol', { class: 'stamps' }, [1, 2, 3, 4, 5].map((n) => {
    const d = days.find((x) => x.day_no === n);
    return h('li', { class: `${d ? 'filled' : n === days.length + 1 ? 'next' : ''}${n === 3 ? ' after-change' : ''}` },
      h('span', {}, `${n}일차`),
      h('b', {}, d ? String(d.value) : ''),
      h('small', {}, d ? `${d.day} ${when(d.created_at).split(' ').pop()}` : '비어 있음'),
      d?.note && h('em', {}, d.note));
  }));

  const ruleNote = change
    ? h('div', { class: 'rule-note' },
      h('p', {}, h('span', {}, '바꾼 규칙'), change.new_rule),
      h('p', {}, h('span', {}, '이유'), change.reason),
      h('p', { class: 'meta' }, h('span', {}, `${when(change.changed_at)}에 변경`), h('span', {}, '1일차·2일차 기록 뒤, 3일차 앞'), h('code', {}, `1일차 ${change.day1_id.slice(0, 8)} / 2일차 ${change.day2_id.slice(0, 8)}`)))
    : null;

  let action = null;
  if (days.length === 2 && !change) {
    action = watchForm('watch-act change', [
      h('h3', {}, '3일차 전에 계획 규칙을 하나만 바꾸세요'),
      h('p', { class: 'meta' }, `지금 규칙: ${o.plan_rule}`),
      field('새 규칙', { name: 'rule', required: true, maxlength: 300 }, true),
      field('바꾸는 이유', { name: 'reason', required: true, maxlength: 500 }, true),
    ], '규칙 바꾸기', (d) => save(() => rpc('diary_change_rule', { p_rule: d.rule, p_reason: d.reason }), '규칙을 바꿨습니다'));
  } else if (days.length < 5 && !recordedToday) {
    const doneToday = db.completions.filter((c) => !c.reverted_at && L.seoulDate(new Date(c.completed_at)) === today).length;
    const spentToday = db.executions.filter((e) => L.seoulDate(new Date(e.started_at)) === today).reduce((n, e) => n + e.actual_minutes, 0);
    action = watchForm('watch-act', [
      h('h3', {}, `${days.length + 1}일차 기록, ${today}`),
      h('p', { class: 'meta' }, `다이어리에 남은 오늘 기록: 완료 ${doneToday}개, 실행 ${L.minutes(spentToday)}`),
      field(`${o.metric} (${o.unit})`, { name: 'value', type: 'number', min: 0, max: 100000, required: true, inputmode: 'numeric' }),
      field('메모(선택)', { name: 'note', maxlength: 500 }),
    ], '오늘 값 남기기', (d) => save(() => rpc('diary_add_day', { p_value: Number(d.value), p_note: d.note.trim() || null }), '오늘 기록을 남겼습니다'));
  } else {
    action = h('p', { class: 'watch-act done-msg' }, days.length === 5 ? '5일 기록을 모두 남겼습니다.' : '오늘 기록은 남겼습니다. 다음 기록은 내일 이후에 남길 수 있습니다.');
  }

  const s = L.observe(days);
  const num = (v) => (v == null ? '-' : String(v));
  const row = (label, x) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, `${x.count}일`), h('td', {}, `${num(x.total)} ${o.unit}`), h('td', {}, x.average == null ? '-' : `${x.average} ${o.unit}`));
  const table = h('table', { class: 'compare' },
    h('caption', {}, `${o.metric}: 합계와 평균`),
    h('thead', {}, h('tr', {}, ['구간', '일수', '합계', '평균'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, row('규칙 바꾸기 전 (1·2일차)', s.before), row('바꾼 뒤 (3~5일차)', s.after), row('5일 전체', s.all)),
  );
  const hand = days.length ? h('p', { class: 'hand' }, `손으로 확인: ${days.map((d) => d.value).join(' + ')} = ${s.all.total}, ${s.all.total} ÷ ${s.all.count} = ${s.all.average}`) : null;

  box.replaceChildren(...[
    h('p', { class: 'question' }, o.question),
    stamps, ruleNote, action, table, hand,
    h('details', { class: 'rules' }, h('summary', {}, '고정한 지표와 계산 규칙'),
      h('dl', { class: 'facts' }, Object.entries(RULE_LABEL).map(([k, label]) => [h('dt', {}, label), h('dd', {}, o[k])]))),
  ].filter(Boolean));
}

/* ---------- 문: 로그인, 가입, 계정 ---------- */
const authForm = $('#auth');
let mode = 'in';

function setMode(next) {
  mode = next;
  const up = mode === 'up';
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('#confirm-field').hidden = !up;
  $('#pw-hint').hidden = !up;
  authForm.password.autocomplete = up ? 'new-password' : 'current-password';
  $('#auth-submit').textContent = up ? '가입하고 열기' : '로그인';
  $('#auth-error').hidden = true;
}

function authFail(message) {
  $('#auth-error').hidden = false;
  $('#auth-error').textContent = message;
}

// 로그아웃하면 화면에 남은 자료까지 지운 뒤 문을 닫는다.
function showGate(message) {
  db = {};
  planId = null;
  evidenceKey = null;
  if (dialog.open) dialog.close();
  for (const id of ['plan-tabs', 'cover-title', 'cover-sub', 'drift', 'plan-facts', 'revisions', 'tasks', 'runs', 'metrics', 'evidence', 'reviews', 'watch-body', 'who', 'error', 'dialog-fields']) $(`#${id}`).replaceChildren();
  $('#improve').reset();
  $('#filters').reset();
  history.replaceState(null, '', location.pathname);
  $('#app').hidden = true;
  $('#gate').hidden = false;
  $('#gate').classList.remove('opening');
  authForm.reset();
  setMode('in');
  if (message) authFail(message);
}

async function openDiary(animate) {
  planId = new URLSearchParams(location.search).get('plan');
  $('#who').textContent = A.currentEmail();
  const data = await rpc('diary_list'); // 서버가 허락한 뒤에만 연다
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('#gate').classList.add('opening');
    await new Promise((r) => setTimeout(r, 620));
  }
  db = data;
  $('#gate').hidden = true;
  $('#app').hidden = false;
  $('#error').hidden = true;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

for (const b of document.querySelectorAll('.seg button')) b.addEventListener('click', () => setMode(b.dataset.mode));

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const { email, password, confirm } = Object.fromEntries(new FormData(authForm));
  if (!authForm.email.validity.valid || !email) return authFail('이메일 주소를 확인해 주세요.');
  if (!password) return authFail('비밀번호를 입력해 주세요.');
  if (mode === 'up' && password.length < 8) return authFail('비밀번호는 8자 이상이어야 합니다.');
  if (mode === 'up' && password !== confirm) return authFail('두 비밀번호가 서로 다릅니다.');
  const button = $('#auth-submit');
  button.disabled = true;
  $('#auth-error').hidden = true;
  try {
    await (mode === 'up' ? A.signUp : A.signIn)(email.trim(), password);
    await openDiary(true);
    authForm.reset();
  } catch (err) {
    authFail(err instanceof TypeError ? '서버에 연결하지 못했습니다. 네트워크를 확인하세요.' : err.message);
  } finally {
    button.disabled = false;
  }
});

$('#logout').addEventListener('click', async () => {
  try {
    await A.signOut();
    showGate();
    toast('로그아웃했습니다');
  } catch (err) {
    fail(err);
  }
});

$('#account').addEventListener('click', () => {
  openDialog('계정', [
    h('p', { class: 'wide dialog-sub' }, A.currentEmail()),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => { dialog.close(); passwordDialog(); } }, '비밀번호 바꾸기'),
    h('button', { type: 'button', class: 'btn ghost danger-btn', onclick: () => { dialog.close(); deleteDialog(); } }, '계정 삭제'),
    h('p', { class: 'wide hint' }, '계정을 삭제하면 계획, 할 일, 실행 기록, 회고, 관찰 기록이 모두 함께 지워지고 되돌릴 수 없습니다. 먼저 "내보내기"로 파일을 받아 두세요.'),
  ], null);
});

// 계정 창의 저장 요청도 같은 입력 창을 쓴다. 성공하면 true, 실패하면 Error를 돌려준다.
const attempt = async (work) => {
  try {
    await work();
    return true;
  } catch (err) {
    return err;
  }
};

function passwordDialog() {
  openDialog('비밀번호 바꾸기', [
    field('새 비밀번호(8자 이상)', { name: 'password', type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password' }, true),
    field('한 번 더', { name: 'confirm', type: 'password', required: true, minlength: 8, maxlength: 72, autocomplete: 'new-password' }, true),
    h('p', { class: 'wide hint' }, '바꾸면 모든 기기에서 로그아웃되고, 이전에 발급한 접속 값은 쓸 수 없게 됩니다.'),
  ], (d) => {
    if (d.password !== d.confirm) return Promise.resolve(new Error('두 비밀번호가 서로 다릅니다.'));
    return attempt(async () => {
      await A.changePassword(d.password);
      showGate();
      toast('비밀번호를 바꿨습니다. 새 비밀번호로 로그인하세요');
    });
  }, '바꾸기');
}

function deleteDialog() {
  openDialog('계정 삭제', [
    h('p', { class: 'wide' }, '이 계정과 계획, 할 일, 실행 기록, 회고, 관찰 기록이 모두 지워집니다. 되돌릴 수 없습니다.'),
    field('계속하려면 "삭제"라고 입력', { name: 'word', required: true, autocomplete: 'off' }, true),
  ], (d) => {
    if (d.word.trim() !== '삭제') return Promise.resolve(new Error('"삭제"라고 정확히 입력해 주세요.'));
    return attempt(async () => {
      await A.deleteAccount();
      showGate();
      toast('계정과 기록을 모두 지웠습니다');
    });
  }, '영구 삭제');
}

// 색인 탭: 지금 보고 있는 단계를 표시
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    for (const a of document.querySelectorAll('.index a')) a.toggleAttribute('aria-current', a.dataset.stage === e.target.dataset.stage);
  }
}, { rootMargin: '-40% 0px -55% 0px' });
document.querySelectorAll('.cover, .stage').forEach((s) => seen.observe(s));

// 다른 탭에서 로그아웃하면 이 탭도 닫는다.
window.addEventListener('storage', (e) => { if (e.key === 'pds7.session' && !e.newValue) location.reload(); });
// 뒤로 가기로 예전 화면이 되살아나지 않게
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

if (A.currentEmail()) openDiary(false).catch((err) => showGate(err instanceof TypeError ? '서버에 연결하지 못했습니다.' : err.message));
