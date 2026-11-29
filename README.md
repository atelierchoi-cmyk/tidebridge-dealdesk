# Tide Bridge Deal Desk — 웹 버전

claude.ai 밖에서 브라우저로 쓰는 Deal Desk입니다. 계산·판정·저장은 브라우저에서, 제안서 생성만 서버(`/api/generate`)가 Anthropic API를 호출합니다.

## 구성
- `index.html` — 앱 전체 (계산 엔진 포함)
- `api/generate.js` — Vercel Edge Function, 제안서 생성 (Anthropic API 스트리밍)
- `api/research.js` — Vercel Edge Function, IP 리서치 (Anthropic API 웹 검색 도구)
- `api/db.js` — Vercel Edge Function, 데이터 API (Supabase)
- `supabase/schema.sql` — DB 테이블 정의
- `package.json`

## Vercel 배포 (약 10분)
1. Anthropic Console(console.anthropic.com)에서 API 키 발급. claude.ai 구독과 별도로 사용량 과금됩니다.
2. 이 폴더를 GitHub 저장소에 올리고 Vercel에서 **Add New → Project → Import**. 프레임워크는 **Other**, 빌드 명령 없음.
   - 또는 이 폴더에서 `npx vercel` → 질문에 기본값으로 답하고, 운영 배포는 `npx vercel --prod`.
3. Vercel 프로젝트 **Settings → Environment Variables**에 추가 후 재배포:
   | 이름 | 값 |
   | --- | --- |
   | `ANTHROPIC_API_KEY` | 발급한 키 (필수) |
   | `APP_PASSWORD` | 팀에서 쓸 접속 비밀번호 (필수, 없으면 생성 기능이 막힘) |
   | `MODEL_COMPLEX` | 선택. 기본 `claude-opus-5-5` (제안서 생성에 사용) |
   | `MAX_TOKENS` | 선택. 기본 16000 |
   | `MODEL_RESEARCH` | 선택. 기본 `claude-opus-5-5` (IP 리서치) |
   | `RESEARCH_MAX_SEARCHES` | 선택. 리서치 1회당 최대 검색 수 (기본: 관심 시장 없으면 12, 있으면 25) |
4. 배포된 주소에서 **제안서 생성** 섹션의 '접속 비밀번호'에 `APP_PASSWORD` 값을 입력.

## 데이터베이스 (Supabase)
IP·리서치·공연 이력·우리 실적·프로젝트를 팀이 같이 쓰려면 Supabase를 연결합니다. 연결 전에는 각자 브라우저에 저장됩니다.
1. [supabase.com](https://supabase.com)에서 새 프로젝트 생성 (무료 플랜 가능, 리전은 Northeast Asia (Seoul) 권장).
2. 대시보드 **SQL Editor**에 `supabase/schema.sql` 내용을 붙여넣고 **Run**.
3. **Project Settings → API**에서 Project URL과 `service_role` 키를 복사해 Vercel 환경변수에 추가 후 Redeploy:
   | 이름 | 값 |
   | --- | --- |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role 키 (절대 공개 금지 — 서버 함수에서만 사용) |
4. 사이트에서 접속 비밀번호를 넣으면 상단 상태가 "웹 DB(Supabase) 연결됨"으로 바뀝니다.

테이블에는 RLS가 켜져 있고 정책이 없어서 브라우저용 anon 키로는 접근할 수 없습니다. 모든 읽기·쓰기는 `/api/db`가 비밀번호 확인 후 처리합니다.

## IP 리서치
- 아티스트 이름을 넣으면 웹 검색으로 기본 정보·공식 비즈니스 연락처·최근 공연 이력(공연장 수용·관객·매출·출처·근거 등급)을 모읍니다.
- **Anthropic Console에서 조직의 웹 검색(Web search) 사용을 켜야** 동작합니다. 검색 1회마다 토큰과 별도로 검색 요금이 붙습니다.
- 지역별 캐파시티(최대·중간 수용, 최대 관객, 평균 판매율)는 AI가 아니라 화면 코드가 공연 행에서 계산합니다. 출처에 없는 값은 비워 둡니다.

## 알아둘 점
- 프로젝트 데이터는 **각자 브라우저(localStorage)**에 저장됩니다. 다른 기기·동료와 옮길 때는 '전체 내보내기 / 가져오기'(.json)를 쓰세요. 팀 공유 저장소는 정식 MVP(Supabase) 단계에서 붙입니다.
- 페이지 자체는 주소만 알면 열립니다. 서버 비용이 드는 문서 생성은 비밀번호로 막혀 있습니다. 페이지 접근까지 막으려면 Vercel의 Deployment Protection을 켜세요.
- 로컬 실행: `npx vercel dev` 후 http://localhost:3000
