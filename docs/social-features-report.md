# 신규 기능 구현 보고서 (2026-12-28)

구현은 Codex(GPT Astra)가 시작했고, 사용량 한도로 중단된 뒤 Claude가 버그 수정과 검증을 마쳤다. 커밋, 푸시, 배포, 운영 DB 변경은 하지 않았다.

## 1. 기능별 결과

| 기능 | 상태 | 내용 |
| --- | --- | --- |
| 당겨서 새로고침 | 완료 | 홈, 꿈방, 받은 꿈·보낸 꿈, 내 정보. 실패해도 기존 목록과 위치 유지 |
| 즐겨찾기 | 완료 | 카드 목록·상세 상태 동기화, 별표만 보기, 서버 저장 |
| 프로필·대표 꿈카드 | 완료 | 한 줄 소개, 보낸 카드 중 최대 3장 공개. 기본값은 비공개 |
| 꿈방 채팅 | 완료 | 실시간 수신, 재전송, 이전 대화, 읽음, 신고·차단·관리자 숨김 |

iOS는 JS 번들 생성까지만 확인했다. 네이티브 빌드와 화면은 확인하지 못했다.

## 2. 주요 설계 결정

- **채팅은 카드 피드와 분리**해 헤더 버튼으로 연다. 꿈카드가 중심인 화면을 유지하기 위해서다.
- **WebSocket은 "바뀌었다"는 신호만** 보낸다. 본문은 권한을 검사하는 REST API로 가져온다. 채팅 화면을 보는 동안에만 연결한다.
- **PostgreSQL LISTEN/NOTIFY**를 써서 추가 유료 서비스가 없다.
- **대표 카드는 앞면만 공개**한다. 편지, 추신, 받는 사람은 API 응답에 없다.

## 3. 변경된 주요 파일

- 백엔드: `api/routes/{chat,collection,profiles}.py`, `services/chat_events.py`, `services/room_service.py`, `models/{chat,social}.py`
- 모바일: `components/{RoomChat,RoomProfile,Favorites,PullRefresh,KeyboardPage}.tsx`, `data/{chat,useRoomChat}.ts`, `screens/{LibraryScreen,GroupRoomScreen}.tsx`

## 4. API

| 메서드 | 경로 |
| --- | --- |
| GET / POST | `/rooms/{id}/chat` |
| PUT | `/rooms/{id}/chat/read/{seq}` |
| WebSocket | `/rooms/{id}/chat/live` |
| GET | `/rooms/{id}/profiles/{userId}` |
| GET / PUT | `/profiles/me` |
| GET | `/dreams/favorites`, `/dreams/collection` |
| PUT / DELETE | `/dreams/{id}/favorite` |

방 응답에 `chatUnread`가 추가됐다. 기존 필드는 그대로라 구버전 앱과 호환된다.

## 5. 데이터베이스

마이그레이션 `202612280001`~`202612280003`이 테이블 5개를 추가한다: `dream_favorites`, `room_profiles`, `featured_dreams`, `room_chat`, `chat_reads`. 기존 테이블의 열은 바꾸지 않지만, `group_members`와 `user_blocks`에 알림 트리거가 붙는다.

**`backend/fly.toml`의 web 프로세스는 시작할 때 `alembic upgrade head`를 실행한다. 따라서 백엔드를 배포하면 운영 DB에도 바로 적용된다.** 배포 전에 백업한다.

## 6. 이어받은 뒤 고친 문제

| 문제 | 조치 |
| --- | --- |
| 방 이름 변경·참가 응답에서 안 읽은 채팅이 항상 "없음" | 방 단건 조회에도 읽지 않음 계산 추가 |
| 방장이 나가는 순간 다른 멤버가 채팅하면 DB 교착 상태(재현함) | 잠금 순서와 강도 통일, 동시 실행 테스트 추가 |
| Android 15 이상에서 메시지 마지막 단어가 잘림 | `fitText`로 여유 폭 확보 |
| 프로필 편집 중 저장 버튼이 키보드에 가려짐 | 키보드 회피 처리 추가 |
| `height` 키보드 회피 방식에서 키보드를 닫은 뒤 CPU 약 120% | 공용 `KeyboardPage`로 교체, 약 3~4% |
| 채팅 창 위아래 여백이 이중으로 들어감 | 모달이 시스템 바 영역까지 쓰도록 변경 |
| 꿈방 맨 위까지 빠르게 올리면 옛 카드를 불러오지 않음 | 맨 위 도달을 기억했다가 조회가 끝나면 요청 |

## 7. 성능

- 꿈방 목록: SQL 61회 → 4회, 중앙값 47.0ms → 4.0ms. Codex가 로컬 DB에서 카드 없는 방 20개로 10회 측정한 값이며 다시 재지 않았다.
- 꿈카드 렌더링의 전후 비교는 측정하지 않았다.

## 8. 라이브러리

추가하거나 제거한 것은 없다.

## 9. 운영 비용

추가 고정 비용은 없다. 다만 채팅 화면을 여는 사용자가 있는 동안에는 연결이 유지돼 Fly 인스턴스가 자동 종료되지 않는다. 활성 인스턴스마다 DB 연결도 1개 더 쓴다.

## 10. 보안·개인정보

- 채팅과 프로필은 서버에서 멤버 여부를 매번 확인한다. 방을 나가면 접근이 끊긴다.
- 메시지는 300자 이하, 10초에 5개까지다. 10초 안에 같은 문장을 다시 보내면 거부된다.
- 계정을 삭제하면 채팅, 즐겨찾기, 소개, 대표 카드가 삭제된다.
- 개인정보 처리방침과 커뮤니티 정책에 채팅 내용, 한 줄 소개, 대표 카드 공개, 즐겨찾기 저장을 추가해야 한다.
- `npm audit`의 치명적 항목 3개(`cross-spawn`, `shell-quote`, `websocket-driver`)는 앱 번들에 포함되지 않는다. 앞의 두 개는 개발 도구, 나머지는 쓰지 않는 Firebase Database의 하위 패키지다. 별도 작업으로 업데이트하는 것이 좋다.

## 11. 검증

| 항목 | 결과 |
| --- | --- |
| 백엔드 테스트 | 26개 통과 (로컬 PostgreSQL 18) |
| 모바일 테스트·타입 검사 | 7개 통과, 타입 오류 없음 |
| 모바일 린트 | 오류 0개, 경고 16개 |
| 백엔드 린트 | 150건 남음. 대부분 FastAPI 관용 표현과 긴 줄이며 정리하지 않음 |
| 마이그레이션 | 적용·롤백·재적용 통과 (Codex 실행), 새 DB 적용은 다시 확인 |
| Android 디버그 빌드 | 성공. 이전 패키징 실패는 재현되지 않아 원인을 확정하지 못함 |
| 배포용 JS 번들 | Android·iOS 모두 성공 |

Android 15 에뮬레이터에서 실제 앱을 로컬 백엔드에 연결해 확인한 항목: 새로고침, 실시간 수신, 전송, 이전 대화, 백그라운드 복귀 후 메시지 복구, 오프라인 재전송(중복 저장 없음), 프로필 저장·조회, 즐겨찾기 유지·필터·상세 동기화, 옛 카드 불러오기.

확인하지 못한 항목: iOS 기기, 실제 Android 기기, 느린 네트워크, 실제 로그인·결제·푸시, AI 이미지 생성, 운영과 같은 Fly·DB 환경, 화면에서의 신고·차단 조작(서버 테스트는 통과).

## 12. 결정이 필요한 점

**차단 정책이 기존 문서와 다르다.** `safety-moderation.md`는 차단당한 사람이 그 사실을 모르게 하는 방식이다. 새 채팅과 프로필은 양쪽 모두에게 서로를 숨기므로, 차단당한 사람이 눈치챌 수 있다.

## 13. 배포 전 확인

1. 운영 DB를 백업한다.
2. 운영 `DATABASE_URL`이 트랜잭션 풀러(Supabase는 보통 6543 포트)라면 LISTEN이 동작하지 않는다. 세션 모드 또는 직접 연결 주소를 Fly secret `CHAT_LISTEN_URL`에 넣는다.
3. 백엔드를 먼저 배포하고 앱을 나중에 제출한다.
4. iOS 빌드 후 채팅 키보드, 새로고침, 프로필을 실기기에서 확인한다.
5. 개인정보 처리방침과 스토어의 데이터 수집 항목을 갱신한다.

## 14. 활용한 스킬

Codex 작업 기록 기준: `test-driven-development`, `ponytail`, `systematic-debugging`, `kkumdream-backend`, `supabase-postgres-best-practices`, `kkumdream-design`, `kkumdream-mobile-performance`, `react-navigation`, `react-native-best-practices`, `vercel-react-native-skills`, `impeccable`, `ui-ux-pro-max`, `animate-expo`, `kkumdream-release`, `eas-app-stores`. Context7은 연결돼 있지 않아 공식 문서로 대신했다. 이어받은 작업에서는 별도 스킬을 쓰지 않았다.
