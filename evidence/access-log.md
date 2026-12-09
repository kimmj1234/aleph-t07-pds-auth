# 접근 제어 검증 기록

- 실행 시각: 2026-12-09T00:39:44.832Z
- 대상: https://vnhvogfrktfonbhevcki.supabase.co
- 인증 서비스: Supabase Auth (GoTrue v2.199.0)
- 시험 계정: A=t07-a-8ed221@pds-test.dev (id 176d83f8-8c5b-497b-af97-2b58ef782fbf), B=t07-b-8ed221@pds-test.dev (id 31137156-c974-4d40-a2af-2a1b74707d3a). 비밀번호는 적지 않습니다.
- 접근 토큰 유효 기간: exp - iat = 3600초 (exp 2026-12-09T01:39:44.000Z)
- 자료 건수: A {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0} / B {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0}

## 확인 1. 로그인하지 않은 요청

#### 1. 성공: A가 로그인한 상태로 목록 요청 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 1743자)
```

#### 2. 거절: 같은 요청을 로그인 없이 
```http
POST /rest/v1/rpc/diary_list
{}

→ 401 {"code":"42501","details":null,"hint":null,"message":"permission denied for function diary_list"}
```

#### 3. 거절: 로그인 없이 B의 할 일 한 건 읽기 
```http
POST /rest/v1/rpc/diary_read
{"p_kind":"tasks","p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b"}

→ 401 {"code":"42501","details":null,"hint":null,"message":"permission denied for function diary_read"}
```

#### 4. 거절: 로그인 없이 쓰기 
```http
POST /rest/v1/rpc/diary_save_plan
{"p_data":{"title":"몰래"}}

→ 401 {"code":"42501","details":null,"hint":null,"message":"permission denied for function diary_save_plan"}
```

## 확인 2. 다른 계정 자료 읽기·수정·삭제 (양방향)

### A → B

#### 5. 성공: A가 자기 할 일 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"tasks","p_id":"97135ad4-899f-49a7-bad9-41c68b2ece31"}

→ 200 {"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","tags":[],"title":"시험 할 일 1","plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","due_date":null,"priority":2,"created_at":"2026-12-09T00:39:44.606222+00:00","deleted_at":null,"updated_at":"2026-12-09T00:39:44.606222+00:00","estimated_minutes":10}
```

#### 6. 거절: A가 B의 할 일 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"tasks","p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 7. 거절: A가 B의 계획 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"plans","p_id":"16db715c-6394-41f5-bcad-15daf349eda7"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 8. 성공: A가 자기 할 일 수정 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_id":"97135ad4-899f-49a7-bad9-41c68b2ece31","p_data":{"title":"A가 고침","priority":1,"estimated_minutes":1}}

→ 200 {"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","tags":[],"title":"A가 고침","plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","due_date":null,"priority":1,"created_at":"2026-12-09T00:39:44.606222+00:00","deleted_at":null,"updated_at":"2026-12-09T00:39:45.29046+00:00","estimated_minutes":1}
```

#### 9. 거절: A가 B의 할 일 수정 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b","p_data":{"title":"A가 고침","priority":1,"estimated_minutes":1}}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 10. 거절: A가 B의 할 일 삭제 
```http
POST /rest/v1/rpc/diary_delete_task
Authorization: Bearer eyJhbG…생략
{"p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 11. 성공: A가 자기 할 일 삭제 
```http
POST /rest/v1/rpc/diary_delete_task
Authorization: Bearer eyJhbG…생략
{"p_id":"12e9b04b-1bf4-46e9-9999-6a377b0e3a6f"}

→ 200 {"id":"12e9b04b-1bf4-46e9-9999-6a377b0e3a6f","tags":[],"title":"시험 할 일 2","plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","due_date":null,"priority":2,"created_at":"2026-12-09T00:39:44.64843+00:00","deleted_at":"2026-12-09T00:39:45.404403+00:00","updated_at":"2026-12-09T00:39:45.404403+00:00","estimated_minutes":10}
```

#### 12. 거절: A가 B의 계획에 할 일 끼워 넣기 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_data":{"plan_id":"16db715c-6394-41f5-bcad-15daf349eda7","title":"A가 고침","priority":1,"estimated_minutes":1}}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 13. 거절: A가 B의 할 일 완료 처리 
```http
POST /rest/v1/rpc/diary_complete_task
Authorization: Bearer eyJhbG…생략
{"p_task_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b","p_key":"5e76fdc6-e63c-440b-ba90-53d554eb2093"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

B의 자료 건수 — 시도 전 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0} / 시도 후 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0}. 전체 내용 비교: 완전히 같음, 새로 생긴 자료 없음

### B → A

#### 14. 성공: B가 자기 할 일 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"tasks","p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b"}

→ 200 {"id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b","tags":[],"title":"시험 할 일 1","plan_id":"16db715c-6394-41f5-bcad-15daf349eda7","user_id":"31137156-c974-4d40-a2af-2a1b74707d3a","due_date":null,"priority":2,"created_at":"2026-12-09T00:39:44.786645+00:00","deleted_at":null,"updated_at":"2026-12-09T00:39:44.786645+00:00","estimated_minutes":10}
```

#### 15. 거절: B가 A의 할 일 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"tasks","p_id":"97135ad4-899f-49a7-bad9-41c68b2ece31"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 16. 거절: B가 A의 계획 읽기 
```http
POST /rest/v1/rpc/diary_read
Authorization: Bearer eyJhbG…생략
{"p_kind":"plans","p_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 17. 성공: B가 자기 할 일 수정 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b","p_data":{"title":"B가 고침","priority":1,"estimated_minutes":1}}

→ 200 {"id":"b288b0ed-1938-40e4-95ff-3c9f9ccd325b","tags":[],"title":"B가 고침","plan_id":"16db715c-6394-41f5-bcad-15daf349eda7","user_id":"31137156-c974-4d40-a2af-2a1b74707d3a","due_date":null,"priority":1,"created_at":"2026-12-09T00:39:44.786645+00:00","deleted_at":null,"updated_at":"2026-12-09T00:39:45.872467+00:00","estimated_minutes":1}
```

#### 18. 거절: B가 A의 할 일 수정 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_id":"97135ad4-899f-49a7-bad9-41c68b2ece31","p_data":{"title":"B가 고침","priority":1,"estimated_minutes":1}}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 19. 거절: B가 A의 할 일 삭제 
```http
POST /rest/v1/rpc/diary_delete_task
Authorization: Bearer eyJhbG…생략
{"p_id":"97135ad4-899f-49a7-bad9-41c68b2ece31"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 20. 성공: B가 자기 할 일 삭제 
```http
POST /rest/v1/rpc/diary_delete_task
Authorization: Bearer eyJhbG…생략
{"p_id":"20388249-4dde-4a0a-9f49-88fa7b369c36"}

→ 200 {"id":"20388249-4dde-4a0a-9f49-88fa7b369c36","tags":[],"title":"시험 할 일 2","plan_id":"16db715c-6394-41f5-bcad-15daf349eda7","user_id":"31137156-c974-4d40-a2af-2a1b74707d3a","due_date":null,"priority":2,"created_at":"2026-12-09T00:39:44.818372+00:00","deleted_at":"2026-12-09T00:39:45.990588+00:00","updated_at":"2026-12-09T00:39:45.990588+00:00","estimated_minutes":10}
```

#### 21. 거절: B가 A의 계획에 할 일 끼워 넣기 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_data":{"plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"B가 고침","priority":1,"estimated_minutes":1}}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

#### 22. 거절: B가 A의 할 일 완료 처리 
```http
POST /rest/v1/rpc/diary_complete_task
Authorization: Bearer eyJhbG…생략
{"p_task_id":"97135ad4-899f-49a7-bad9-41c68b2ece31","p_key":"977c0d41-6067-4102-bb3e-bdbc1a391fc4"}

→ 404 {"code":"PT404","details":null,"hint":null,"message":"그런 자료가 없습니다."}
```

A의 자료 건수 — 시도 전 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0} / 시도 후 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0}. 전체 내용 비교: 완전히 같음, 새로 생긴 자료 없음

## 확인 3. 주소·헤더·본문에 다른 계정을 적어도 내 자료만

#### 23. 주소에 B 지정 
```http
GET /rest/v1/rpc/diary_list?p_user_id=31137156-c974-4d40-a2af-2a1b74707d3a
Authorization: Bearer eyJhbG…생략


→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 1769자)
```

#### 24. 헤더에 B 지정 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
X-User-Id: 31137156-c974-4d40-a2af-2a1b74707d3a
{}

→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 1769자)
```

#### 25. 본문에 B 지정 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{"p_user_id":"31137156-c974-4d40-a2af-2a1b74707d3a"}

→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 1769자)
```

#### 26. 저장 본문에 user_id=B를 넣어도 A의 것으로 저장 
```http
POST /rest/v1/rpc/diary_save_task
Authorization: Bearer eyJhbG…생략
{"p_data":{"plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"소유자 위조 시도","priority":2,"estimated_minutes":5,"user_id":"31137156-c974-4d40-a2af-2a1b74707d3a"}}

→ 200 {"id":"c0ad4414-ba5d-4ab6-a1d0-da482020a87d","tags":[],"title":"소유자 위조 시도","plan_id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","due_date":null,"priority":2,"created_at":"2026-12-09T00:39:46.389066+00:00","deleted_at":null,"updated_at":"2026-12-09T00:39:46.389066+00:00","estimated_minutes":5}
```

B의 자료 건수 — 전 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0} / 후 {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":0,"rule_changes":0,"plan_revisions":1,"observation_days":0}

A의 목록 전체 5행의 user_id를 하나씩 확인: A가 아닌 행 0개, B의 계획·할 일 ID 포함 0개

#### 27. 거절: 로그인한 A가 과제 6의 옛 테이블을 직접 요청 
```http
GET /rest/v1/plans?select=id
Authorization: Bearer eyJhbG…생략


→ 403 {"code":"42501","details":null,"hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.plans TO authenticated;","message":"permission denied for table plans"}
```

## 확인 4. 로그아웃·비밀번호 변경 뒤 같은 값은 거절

#### 28. 성공: 로그아웃 전 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 2108자)
```

#### 29. 로그아웃 
```http
POST /auth/v1/logout?scope=global
Authorization: Bearer eyJhbG…생략


→ 204 ""
```

#### 30. 거절: 로그아웃 뒤, 같은 주소·같은 방식·같은 토큰 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 401 {"code":"PT401","details":null,"hint":null,"message":"세션이 끝났습니다. 다시 로그인하세요."}
```

#### 31. 거절: 로그아웃 뒤 갱신 토큰 
```http
POST /auth/v1/token?grant_type=refresh_token
{"refresh_token":"xsux3z…생략"}

→ 400 {"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token: Refresh Token Not Found"}
```

#### 32. 성공: 비밀번호 변경 전의 토큰 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 200 {"plans":[{"id":"a30641de-a9a6-400c-bd9a-35dce2c383b7","title":"시험 계획 8ed221","user_id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","priority":2,"created_at":"2026-12-09T00:39:44.562294+00:00","period_end":"2026-01-02","updated_at":"2026-12-09T00:39:44.562294+00:00","period_start":"2026-01-01","source_review_id":null,"success_criteria":"시험용","estimated_minutes":30}],"tasks":[{"id":"97135ad4-899f-49a7-bad9-41c68b2ece31","t… (이하 생략, 전체 2108자)
```

#### 33. 비밀번호 변경 
```http
PUT /auth/v1/user
Authorization: Bearer eyJhbG…생략
{"password":"••••(가림)"}

→ 200 {"id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","aud":"authenticated","role":"authenticated","email":"t07-a-8ed221@pds-test.dev","email_confirmed_at":"2026-12-09T00:39:44.385765Z","phone":"","confirmed_at":"2026-12-09T00:39:44.385765Z","last_sign_in_at":"2026-12-09T00:39:47.229188Z","app_metadata":{"provider":"email","providers":["email"]},"user_metadata":{"email":"t07-a-8ed221@pds-test.dev","email_verified":true,"phone… (이하 생략, 전체 1087자)
```

#### 34. 앱과 같이 전체 로그아웃 
```http
POST /auth/v1/logout?scope=global
Authorization: Bearer eyJhbG…생략


→ 204 ""
```

#### 35. 거절: 변경 전에 발급한 토큰 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 401 {"code":"PT401","details":null,"hint":null,"message":"세션이 끝났습니다. 다시 로그인하세요."}
```

#### 36. 거절: 변경에 쓴 토큰 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 401 {"code":"PT401","details":null,"hint":null,"message":"세션이 끝났습니다. 다시 로그인하세요."}
```

## 확인 5. 로그인·가입

#### 37. 성공: 맞는 비밀번호로 로그인 
```http
POST /auth/v1/token?grant_type=password
{"email":"t07-a-8ed221@pds-test.dev","password":"••••(가림)"}

→ 200 {"access_token":"eyJhbG…생략","token_type":"bearer","expires_in":3600,"expires_at":1796780387,"refresh_token":"svkimm…생략","user":{"id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","aud":"authenticated","role":"authenticated","email":"t07-a-8ed221@pds-test.dev","email_confirmed_at":"2026-12-09T00:39:44.385765Z","phone":"","confirmed_at":"2026-12-09T00:39:44.385765Z","last_sign_in_at":"2026-12-09T00:39:47.754958297Z","app_meta… (이하 생략, 전체 1239자)
```

#### 38. 거절: 아이디는 맞고 비밀번호만 틀림 
```http
POST /auth/v1/token?grant_type=password
{"email":"t07-a-8ed221@pds-test.dev","password":"••••(가림)"}

→ 400 {"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}
```

#### 39. 거절: 없는 아이디 
```http
POST /auth/v1/token?grant_type=password
{"email":"t07-nobody-8ed221@pds-test.dev","password":"••••(가림)"}

→ 400 {"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}
```

두 거절 응답 본문 비교: 완전히 같음

#### 40. 거절: 같은 이메일로 두 번째 가입 
```http
POST /auth/v1/signup
{"email":"t07-b-8ed221@pds-test.dev","password":"••••(가림)"}

→ 422 {"code":422,"error_code":"user_already_exists","msg":"User already registered"}
```

#### 41. A의 비밀번호를 B와 같은 처음 값으로 되돌림 
```http
PUT /auth/v1/user
Authorization: Bearer eyJhbG…생략
{"password":"••••(가림)"}

→ 200 {"id":"176d83f8-8c5b-497b-af97-2b58ef782fbf","aud":"authenticated","role":"authenticated","email":"t07-a-8ed221@pds-test.dev","email_confirmed_at":"2026-12-09T00:39:44.385765Z","phone":"","confirmed_at":"2026-12-09T00:39:44.385765Z","last_sign_in_at":"2026-12-09T00:39:48.067604Z","app_metadata":{"provider":"email","providers":["email"]},"user_metadata":{"email":"t07-a-8ed221@pds-test.dev","email_verified":true,"phone… (이하 생략, 전체 1087자)
```

## 부록. 5일 관찰의 순서 강제와 계정 삭제

#### 42. 성공: 관찰 시작 
```http
POST /rest/v1/rpc/diary_start_observation
Authorization: Bearer eyJhbG…생략
{"p_data":{"question":"시험","metric":"시험","unit":"개","calc_rule":"시험","missing_rule":"시험","duplicate_rule":"시험","outlier_rule":"시험","rounding_rule":"시험","week_start":"월요일","plan_rule":"시험"}}

→ 200 {"unit":"개","metric":"시험","user_id":"c1b17f2c-2169-4128-a767-32bae45a27d4","question":"시험","calc_rule":"시험","plan_rule":"시험","created_at":"2026-12-09T00:39:48.528068+00:00","week_start":"월요일","missing_rule":"시험","outlier_rule":"시험","rounding_rule":"시험","duplicate_rule":"시험"}
```

#### 43. 성공: 1일차 
```http
POST /rest/v1/rpc/diary_add_day
Authorization: Bearer eyJhbG…생략
{"p_value":1}

→ 200 {"id":"ee954b26-934d-4173-b230-de1a64aabe37","day":"2026-12-09","note":null,"value":1,"day_no":1,"user_id":"c1b17f2c-2169-4128-a767-32bae45a27d4","created_at":"2026-12-09T00:39:48.562996+00:00"}
```

#### 44. 거절: 같은 날짜에 두 번째 기록 
```http
POST /rest/v1/rpc/diary_add_day
Authorization: Bearer eyJhbG…생략
{"p_value":2}

→ 409 {"code":"PT409","details":null,"hint":null,"message":"오늘 기록은 이미 남겼습니다."}
```

#### 45. 거절: 2일차 전에 규칙 변경 
```http
POST /rest/v1/rpc/diary_change_rule
Authorization: Bearer eyJhbG…생략
{"p_rule":"시험","p_reason":"시험"}

→ 409 {"code":"PT409","details":null,"hint":null,"message":"규칙은 2일차를 남긴 뒤, 3일차를 남기기 전에만 바꿀 수 있습니다."}
```

계정 C의 삭제 전 자료: {"plans":1,"tasks":2,"reviews":0,"executions":0,"completions":0,"observations":1,"rule_changes":0,"plan_revisions":1,"observation_days":1}

#### 46. 계정 삭제 
```http
POST /rest/v1/rpc/diary_delete_account
Authorization: Bearer eyJhbG…생략
{}

→ 204 ""
```

#### 47. 거절: 삭제한 계정의 토큰 
```http
POST /rest/v1/rpc/diary_list
Authorization: Bearer eyJhbG…생략
{}

→ 401 {"code":"PT401","details":null,"hint":null,"message":"세션이 끝났습니다. 다시 로그인하세요."}
```

#### 48. 거절: 삭제한 계정으로 로그인 
```http
POST /auth/v1/token?grant_type=password
{"email":"t07-c-8ed221@pds-test.dev","password":"••••(가림)"}

→ 400 {"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}
```

계정 C id: c1b17f2c-2169-4128-a767-32bae45a27d4 (DB에 남은 행이 없는지는 SQL로 따로 확인)

