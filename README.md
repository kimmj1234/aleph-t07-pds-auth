# 어긋남 일기 2 (Plan-Do-See 다이어리 + 회원 인증)

로그인한 본인만 계획·실행·회고·5일 관찰 기록을 읽고 쓰는 다이어리입니다.
과제 6(https://github.com/kimmj1234/aleph-t06-pds-diary, commit `605c812`)을 이력째 이어받았습니다.

## 구성
- 화면: 정적 HTML/CSS/JS (빌드·의존성 없음)
- 인증: Supabase Auth (비밀번호는 bcrypt 해시로 저장). 호출은 `auth.js`
- 인가: `supabase/auth.sql` — 자료는 API에 노출하지 않는 `diary` 스키마, 소유자 판정은 RLS, 입구는 `diary_*` 함수
- 계산: `logic.js`

## 확인
- 계산 테스트: `node --test tests/logic.test.mjs`
- 접근 제어 검증(실제 DB, 시험 계정 생성): `node tests/access.mjs` → `evidence/access-log.md`
- 화면만 보기: `node dev/server.mjs` 후 http://localhost:4607 (메모리 모의 서버, 보안 검증용 아님)

## 데이터 규칙
- 계획 수정은 `plan_revisions`에 누적, 완료는 할 일당 1건, 할 일 삭제는 `deleted_at`
- 5일 관찰의 날짜·일차·변경 시각은 서버가 정하고, 규칙 변경 전에는 3일차를 남길 수 없음
- 시간 단위는 분, 날짜 기준은 Asia/Seoul. 계정을 삭제하면 모든 자료가 함께 지워짐

## 보안
- 입력은 텍스트 노드로만 표시, CSP로 외부·인라인 스크립트 차단
- `config.js`의 키는 브라우저용 공개 키. 서명 비밀키·service role 키는 저장소에 없음
