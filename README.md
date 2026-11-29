# Tide Bridge Deal Desk — 웹 버전

claude.ai 밖에서 브라우저로 쓰는 Deal Desk입니다. 계산·판정·저장은 브라우저에서, 제안서 생성만 서버(`/api/generate`)가 Anthropic API를 호출합니다.

## 구성
- `index.html` — 앱 전체 (계산 엔진 포함)
- `api/generate.js` — Vercel Edge Function, Anthropic API 프록시 (스트리밍)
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
4. 배포된 주소에서 **제안서 생성** 섹션의 '접속 비밀번호'에 `APP_PASSWORD` 값을 입력.

## 알아둘 점
- 프로젝트 데이터는 **각자 브라우저(localStorage)**에 저장됩니다. 다른 기기·동료와 옮길 때는 '전체 내보내기 / 가져오기'(.json)를 쓰세요. 팀 공유 저장소는 정식 MVP(Supabase) 단계에서 붙입니다.
- 페이지 자체는 주소만 알면 열립니다. 서버 비용이 드는 문서 생성은 비밀번호로 막혀 있습니다. 페이지 접근까지 막으려면 Vercel의 Deployment Protection을 켜세요.
- 로컬 실행: `npx vercel dev` 후 http://localhost:3000
