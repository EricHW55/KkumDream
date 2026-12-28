---
name: kkumdream-design
description: 꿈 카드·편지지 화면의 색상, 한글 서체, 접근성 및 시각적 위계를 조정할 때 사용한다.
metadata:
  version: "1.0.0"
---

mobile/src/theme/colors.ts, dreamDesigns.ts, typography.ts, fonts.ts를 먼저 읽는다. NanumDaHaengCe의 굵기는 별도 폰트 파일에 매핑되어 있으므로 실제 한글 문장으로 플랫폼별 줄바꿈과 잘림을 확인한다.

DreamCard.tsx, DreamCardFrame.tsx, DreamTicketCard.tsx에서 대상 카드의 변형을 확인한다. 기존 보라색 계열과 종이 질감 위에서 본문 대비, 큰 글자 설정, 버튼 읽기 순서와 터치 영역을 확인한다. 목록 축소판과 펼친 편지지 양쪽에서 긴 제목을 비교한다. 웹 도구가 제안하는 CSS 효과는 RN StyleSheet·접근성 속성으로 대응할 수 있는 부분만 적용한다.
