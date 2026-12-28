# 꿈드림 AI 개발 가이드

VS Code에서 `mobile/`, `backend/`, `skills-lock.json`이 함께 보이는 **KKUMDREAM Git 루트**를 연다. 상위 폴더에서 시작한 세션은 하위 프로젝트의 지침과 스킬을 발견하지 못할 수 있다. 아래 진단은 2026-12-28 로컬 Windows 기준이다.

## 모델과 클라이언트

| 구분 | 확인 결과 | 모델 선택에 미치는 영향 |
| --- | --- | --- |
| 터미널 Codex | npm 사용자 전역 0.125.0 → 0.180.0. 업데이트 후 실행 버전 확인 | 예전 CLI는 최신 모델의 최소 버전에 미달했다. 새 터미널에서 `codex --version`과 `/model` 확인 |
| VS Code Codex | openai.chatgpt 26.1218.51550, 내장 CLI 0.180.0-alpha.5.1 | npm CLI와 별도 실행 파일. 입력창 아래 모델 선택기에서 확인 |
| Codex 제공자·기본값 | ChatGPT 로그인, 기본 OpenAI 제공자. 사용자 config.toml에 GPT-6.2 Astra, medium 고정 | 시작 기본값에 영향. 로컬 캐시에는 GPT-6.3 Astra가 표시 대상. 프로젝트에는 모델 설정 없음 |
| VS Code Claude Code | anthropic.claude-code 2.1.358, 내장 CLI 2.1.358. 동일 시점 npm 최신판과 일치 | 별도 `claude` 명령은 이 터미널의 PATH에 없음. 확장의 내장 실행 파일로 검증 |
| Claude 제공자·기본값 | claude.ai 로그인, firstParty. 사용자 모델은 `opus`, 모델별 설정에 Opus 5.6 항목 | 내장 CLI 초기화에서 default·opus 모두 **Opus 5.6**. Fable 5.2도 표시되며 사용 크레딧 조건이 붙음 |

GPT-5.5와 Opus 4.8만 보였던 화면은 이번 진단에서 재현되지 않았다. Codex의 구버전 터미널과 확장 사이에 버전 차이가 있었다. 사용자 기본 모델 고정은 선택 목록의 상한을 뜻하지 않는다. Claude에서는 현재 계정의 선택 목록까지 확인했다. 서버에서 실제 응답한 모델은 각 대화의 상태에서 확인한다. 공식 모델 안내에는 Codex용 GPT-6.3 Astra, Claude용 Opus 5.6 및 Fable 5.2가 올라와 있다. [Codex 모델 선택](https://developers.openai.com/codex/models/) · [Claude 모델 설정](https://code.claude.com/docs/en/model-config) · [Opus 5.6](https://platform.claude.com/docs/en/models/opus-5-6/overview)

VS Code 확장 보기에서 두 확장의 업데이트 유무를 확인하고 `Developer: Reload Window` 후 프로젝트 루트에서 **새 대화**를 연다. Codex는 모델 선택기 또는 CLI의 `/model`, Claude는 `/status`와 `/model`을 확인한다. 예전 목록이 계속 보이면 VS Code 프로필과 원격 창의 확장 버전, 로그인한 계정·조직, 조직 모델 허용 목록을 확인하고 해당 확장에서 다시 로그인한다. 기본 모델 변경은 선택기에 나타난 항목을 직접 골라 적용한다.

## 설정 범위

기존 프로젝트에는 `.claude/settings.json`과 개인용 `.claude/settings.local.json`의 권한 설정이 있었다. 새 루트 지침은 AGENTS.md에 두고 CLAUDE.md에서 가져온다. 설치 전 프로젝트 범위의 스킬·훅·MCP와 두 에이전트 지침 파일은 발견되지 않았다. 사용자 Codex에는 빈 AGENTS.md, 시스템 스킬, github@openai-curated 설정이 있었다. 이 세션에서 호스트가 제공하는 도구와 플러그인은 프로젝트 설치 수에 포함하지 않는다. Claude 사용자 설정에는 모델·권한·effort가 있고, 사용자 스킬과 설정에 등록된 훅·MCP는 발견되지 않았다. 저장소를 복제해도 이 PC의 인증과 개인 기본값은 복제되지 않는다.

## 설치 목록과 호출

각 행의 이름이 실제 명령 이름이다. Claude에서는 `/이름 요청`, Codex에서는 `$이름 요청`으로 호출한다. 각 스킬의 본문은 `.claude/skills/<이름>/SKILL.md`와 `.agents/skills/<이름>/SKILL.md`에 있다. 작업 설명이 표의 조건에 맞으면 명시적으로 호출하지 않아도 선택될 수 있다. 외부판 버전은 설치에 사용한 Git 커밋이며 전체 SHA와 내용 해시는 skills-lock.json에 있다.

| 이름 | 적용할 작업 | 버전·출처 |
| --- | --- | --- |
| `animate-expo` | 제스처 종료와 스프링, 모션 감소 설정, JS/UI 스레드 | [3ee2f065b](https://github.com/emilkowalski/skills/tree/3ee2f065beba5b627beba0217d79d17b9c2a8423/skills/animate-expo) |
| `context7-mcp` | 설치된 라이브러리 버전의 API 문서 조회 | [3925157a3](https://github.com/upstash/context7/tree/3925157a3b3e931f5e8fc8538d2c6ba73568f2b8/skills/context7-mcp) |
| `eas-app-stores` | EAS production 프로필, 서명, 제출 준비 | [759923e0f](https://github.com/expo/skills/tree/759923e0f388dbdab41d014a47fbf87a74bf6621/plugins/expo/skills/eas-app-stores) |
| `impeccable` | 네이티브 화면의 위계·가독성 비평과 마감 | [4216d6b1d](https://github.com/pbakaus/impeccable/tree/4216d6b1d942f86182a098b63badabaff4019138/.agents/skills/impeccable) |
| `ponytail` | 작은 수정, 중복·의존성·추상화 축소 | [c01848810](https://github.com/DietrichGebert/ponytail/tree/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail) |
| `react-native-best-practices` | 프레임 저하, 시작 시간, 메모리 병목 측정 | [59e9d1744](https://github.com/callstackincubator/agent-skills/tree/59e9d17446a248b21d86f078fcd0bd2d36db1ca4/skills/react-native-best-practices) |
| `react-navigation` | React Navigation 7 탭·스택·헤더·안전 영역 | [59e9d1744](https://github.com/callstackincubator/agent-skills/tree/59e9d17446a248b21d86f078fcd0bd2d36db1ca4/skills/react-navigation) |
| `supabase-postgres-best-practices` | PostgreSQL 쿼리 계획·잠금·권한 검토 | [c9be0e931](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7/skills/supabase-postgres-best-practices) |
| `systematic-debugging` | 재현이 어려운 증상의 원인 추적 | [522986dab](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging) |
| `test-driven-development` | 새 동작의 실패 테스트와 최소 구현 | [522986dab](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/test-driven-development) |
| `ui-ux-pro-max` | 접근성·서체·RN 구현 패턴 탐색 | [336a501ba](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/336a501bafa5d34c3d91f39b45d35636d410252b/.claude/skills/ui-ux-pro-max) |
| `vercel-react-native-skills` | 리스트 항목, 이미지, 상태 구독 패턴 비교 | [18e8440f8](https://github.com/vercel-labs/agent-skills/tree/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-native-skills) |
| `kkumdream-design` | 편지지, 꿈 카드, 한글 손글씨 서체 | 1.0.0 · 프로젝트 자체 관리 |
| `kkumdream-mobile-performance` | 보관함 프리페치와 카드 렌더링 측정 | 1.0.0 · 프로젝트 자체 관리 |
| `kkumdream-backend` | 생성 비용, DB 작업 선점, 재시도·R2 저장 | 1.0.0 · 프로젝트 자체 관리 |
| `kkumdream-release` | Android AAB·iOS EAS 버전 대조와 배포 준비 | 1.0.0 · 프로젝트 자체 관리 |

## 실제 요청 예시

- Claude에서 `/ponytail lite 꿈 제목을 비웠을 때 저장 버튼 상태만 고쳐 줘. 같은 입력으로 검증해 줘.`
- Codex에서 `$kkumdream-mobile-performance 보관함 두 번째 스크롤부터 끊겨. 같은 기기에서 DreamLibraryView의 프리페치와 카드 리렌더를 구분해 줘.` 측정 방법이 필요할 때 Callstack을 추가한다.
- Claude에서 `/kkumdream-design 큰 글씨에서 편지지 본문이 잘리는 화면을 검토해 줘. 기존 나눔 서체를 유지하고 impeccable의 네이티브 가독성 항목으로 확인해 줘.`
- Codex에서 `$kkumdream-backend 이미지 저장 후 워커가 종료되는 경우를 추적해 줘. 재호출 비용과 상태 전이를 로컬 테스트로 검증해 줘.` 원인이 불분명하면 systematic-debugging, 행 잠금이 쟁점이면 Supabase 스킬을 추가한다.
- Claude에서 `/context7-mcp React Native 0.85의 FlatList 문서에서 이 옵션의 Android 동작을 확인해 줘.` 잠금 파일과 같은 버전의 문서가 없으면 차이를 적는다.
- Codex에서 `$kkumdream-release 다음 iOS 빌드 번호와 EAS production 설정을 읽기 전용으로 대조해 줘.` EAS 세부 절차가 필요할 때 eas-app-stores를 읽는다.

## 설치 방식과 선택 근거

공개 원본의 커밋별 스킬 경로를 Skills CLI 1.12.2의 `add --copy`로 설치했다. Windows의 Git core.symlinks가 false이므로 두 경로 모두 실제 파일로 관리한다. 추가 선정한 react-navigation은 이 앱이 사용하는 React Navigation 7을 명시적으로 지원한다. [Skills CLI](https://github.com/vercel-labs/skills/blob/main/docs/commands.md) · [Skills.sh의 React Navigation](https://skills.sh/callstackincubator/agent-skills/react-navigation)

- **Ponytail**의 일반 스킬은 최소 변경 원칙을 제공한다. Claude의 `/plugin marketplace add DietrichGebert/ponytail` 및 `/plugin install ponytail@ponytail`, Codex의 `codex plugin marketplace add DietrichGebert/ponytail` 및 `codex plugin add ponytail@ponytail`은 명령 모음과 수명주기 훅까지 제공한다. 이번 설치는 일반 스킬 범위다. [Ponytail](https://github.com/DietrichGebert/ponytail)
- **Superpowers·Expo**는 각각 필요한 디렉터리만 설치했다. 전체 Superpowers는 Claude의 `/plugin install superpowers@claude-plugins-official`, Codex의 `/plugins`에서 선택할 수 있다. Expo 전체판은 `/plugin install expo@claude-plugins-official`, `codex plugin add expo@openai-curated`이며 Expo MCP도 포함한다. [Superpowers](https://github.com/obra/superpowers) · [Expo](https://github.com/expo/skills)
- **UI/UX Pro Max**는 전역 `ui-ux-pro-max-cli`와 `uipro init --ai claude` 또는 `--ai codex` 경로도 지원한다. 이번 사본에는 RN 데이터와 로컬 검색 스크립트가 있다. **Impeccable**은 양쪽에서 접근 가능한 저장소 내 .agents 배포본을 복사했다. 네이티브 비평에는 reference/ios.md와 android.md를 읽는다. 공식 설치기의 훅·런처 설치는 생략했다. `/impeccable init` 또는 `$impeccable init`은 디자인 문서 생성이 필요할 때 별도로 요청한다. 런처가 엔진을 내려받을 수 있으므로 실행 전 경로와 동작을 검토한다. [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) · [Impeccable](https://github.com/pbakaus/impeccable)
- **Context7**은 일반 스킬과 원격 MCP를 각각 등록했다. `.mcp.json`과 `.codex/config.toml`에는 OAuth URL만 있다. Claude 프로젝트 승인 후 `/mcp` → context7 → Authenticate, Codex는 프로젝트 루트에서 `codex mcp login context7`을 실행한다. 최초 PC·클라우드 환경마다 브라우저 로그인이 필요하다. `npx ctx7 setup`은 OAuth 또는 API 키 발급을 포함하는 별도 초기 설정 경로다. 문서 질문에는 공개 API 이름과 버전만 넣는다. [Context7 OAuth](https://context7.com/docs/howto/oauth)

## 이번에 제외한 후보

| 후보 | 판단 근거 |
| --- | --- |
| [Anthropic Frontend Design](https://github.com/anthropics/skills), [Taste](https://github.com/Leonxlnx/taste-skill), [Hallmark](https://github.com/Nutlope/hallmark) | 웹·브랜드 디자인 제안이 기존 편지지 정체성과 설치한 두 UI 스킬에 중첩된다. |
| [Karpathy](https://github.com/multica-ai/andrej-karpathy-skills), [Addy Osmani](https://github.com/addyosmani/agent-skills) | 단순화·디버깅·코드 리뷰가 Ponytail 및 Superpowers와 겹친다. |
| [Matt Pocock](https://github.com/mattpocock/skills) | 독립적인 아키텍처 진단·보고서 작업에 적합하다. 일상 수정의 자동 경로에는 넣지 않았다. |
| [Find Skills](https://github.com/vercel-labs/skills) | 스킬 탐색은 유지보수 시점에 수행한다. 앱 작업 중 추가 설치를 유도할 필요가 적다. |
| [Agent Device](https://github.com/callstackincubator/agent-device), [React Native Testing](https://github.com/callstackincubator/agent-skills) | 실기기 제어 도구에는 장치 연결이 필요하다. RNTL 전용 지침은 현재 mobile/package.json의 Jest·react-test-renderer 구성과 다르다. |
| [Cloudflare Security Audit](https://github.com/cloudflare/security-audit-skill) | 전사적 보안 점검의 범위가 R2 저장 경로 변경보다 넓다. |
| [GStack](https://github.com/garrytan/gstack), [Graphify](https://github.com/Graphify-Labs/graphify), [Caveman](https://github.com/JuliusBrussee/caveman) | 각각 전체 개발 워크플로, 저장소 그래프 인덱스, 대화 압축 정책이 추가된다. 현재의 작업별 선택 방식으로 충분하다. |

## Git·클라우드 복원과 변경

1. 두 스킬 디렉터리, skills-lock.json, AGENTS.md, CLAUDE.md, .mcp.json, .codex/config.toml, 이 문서와 docs/ai-skill-licenses/, 관련 .gitignore를 함께 커밋하면 된다. 이번 작업에서는 커밋·푸시하지 않았다. 파일을 선별해 스테이징하고 `git diff --cached --name-only`로 확인한다. 개인 인증, .env, secrets/, 앱 서명 키, 개인 설정·빌드 로그는 업로드 대상에서 제외한다.
2. 클라우드에서 같은 Git 커밋을 체크아웃하면 Windows·Linux 모두 복사본이 포함된다. 해당 작업 폴더를 신뢰한 뒤 새 세션을 연다. 개인 설정 복사 없이 각 제공자에 로그인한다. 휴대폰은 이 클라우드 작업 세션에 접속한다. 클라우드 호스트가 프로젝트 스킬·MCP를 지원하는지 아래 목록 명령으로 확인한다.
3. 외부 파일이 누락된 경우 Git에서 같은 커밋의 두 디렉터리를 복구하거나, 빈 작업 폴더에 잠금 파일을 복사하고 `npx --yes skills@1.12.2 install --frozen-lockfile --copy -a claude-code -a codex`로 복원한다. 후자는 자체 제작한 4개를 포함하지 않으므로 Git 사본에서 가져온다. 작업 중인 파일을 덮어쓰기 전에는 diff를 확인한다.
4. 업데이트는 원하는 원본 README, SKILL.md, 스크립트·라이선스 변경을 확인하고 새 전체 SHA를 선택한다. 예를 들어 `npx --yes skills@1.12.2 add supabase/agent-skills@<새-전체-SHA> --skill supabase-postgres-best-practices -a claude-code -a codex --copy -y`. 운영 앱 패키지와 독립적으로 두 복사본과 잠금 파일, 필요한 고지를 함께 검토한다. 자체 스킬은 두 사본의 내용을 맞추고 metadata.version을 올린다.
5. 제거 예시는 `npx --yes skills@1.12.2 remove ponytail -a claude-code -a codex`다. 두 경로와 잠금 항목을 확인하고 라우팅 표도 고친다. Context7을 완전히 제거할 때는 각 클라이언트에서 로그아웃하고 두 MCP 설정의 context7 항목도 함께 지운다.

## 검증

- 빈 Windows 임시 폴더에 skills-lock.json만 복사해 위의 frozen install 명령을 실행했다. 외부 스킬 12개가 두 경로에 복원됐고 모든 파일의 SHA-256 및 잠금 파일 바이트가 원래 설치와 일치했다.
- Windows에서 Codex app-server의 skills/list와 Claude 내장 CLI의 초기화 명령 목록을 조회해 각각 16개 이름을 확인했다. 동명 스킬의 파일별 SHA-256이 양쪽에서 모두 일치했다. 모델에게 앱 코드나 실제 작업 프롬프트를 보내지 않고 수행한 검사다.
- 두 클라이언트의 mcp get context7에서 프로젝트 OAuth URL을 확인했다. 사용자 인증 후 실제 문서 질의를 한 번 실행해 응답의 라이브러리·버전을 확인한다. VS Code GUI 및 Linux 클라우드의 실사용 확인은 새 세션에서 진행한다.
- 재확인은 Claude에서 `/kkumdream-design` 자동 완성, Codex에서 `$kkumdream-design` 자동 완성과 `codex mcp get context7`을 이용한다. 프로젝트 선택 지침은 AGENTS.md, 각 클라이언트가 직접 읽는 이름과 조건은 개별 SKILL.md에 있다.
