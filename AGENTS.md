# 꿈드림 작업 지침

요청에 맞는 항목 하나에서 시작하고, 두 번째 전문 지침이 필요한 경우에만 추가한다. 단순 수정은 기존 구현과 테스트를 먼저 읽고 가장 작은 변경으로 검증한다. 작업 범위에 맞춰 Ponytail lite를 쓸 수 있다. 작은 수정에 별도 계획 문서나 병렬 에이전트를 기본으로 붙이지 않는다.

| 작업 | 먼저 읽을 스킬 | 추가할 조건 |
| --- | --- | --- |
| 재현이 어려운 오류 | systematic-debugging | 수정 전 실패 사례와 수정 후 같은 경로의 결과를 비교한다. |
| 새 동작 | test-driven-development | ponytail로 기존 구조와 의존성을 재사용한다. |
| 화면·카드·한글 서체 | kkumdream-design | 시각적 위계 비평은 impeccable, 접근성·RN 패턴 탐색은 ui-ux-pro-max. |
| 피드 스크롤·메모리 | kkumdream-mobile-performance | 측정은 react-native-best-practices, 특정 목록 패턴 비교는 vercel-react-native-skills. |
| 제스처·화면 전환 | animate-expo 또는 react-navigation | 현재 설치한 Reanimated, Gesture Handler, React Navigation API만 적용한다. |
| API·작업 큐·DB | kkumdream-backend | PostgreSQL 쿼리와 권한 변경에는 supabase-postgres-best-practices를 참고한다. |
| 빌드·제출 준비 | kkumdream-release | EAS 프로필·스토어 절차에는 eas-app-stores를 읽는다. |

버전별 API는 잠금 파일에서 버전을 확인한 뒤 context7-mcp 또는 해당 버전의 공식 문서로 확인한다. Context7에는 공개 라이브러리명·버전·기술 질문만 보낸다. 연결이 없으면 공식 문서 URL과 버전을 기록한다. 새 버전 도입은 안정성, 네이티브 호환성, 마이그레이션 비용을 기준으로 판단한다.

스킬에 포함된 스크립트는 실행 전에 읽고, 외부 훅·새 인증·전역 설치에는 사용자 승인을 받는다. 빌드 검토와 실제 원격 배포·제출은 요청 범위를 따로 확인한다. 사용법과 버전은 docs/AI_DEVELOPMENT_GUIDE.md에서 확인한다.
