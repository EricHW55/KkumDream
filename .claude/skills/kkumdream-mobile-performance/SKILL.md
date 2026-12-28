---
name: kkumdream-mobile-performance
description: 꿈 보관함, 홈 피드 또는 그룹방에서 카드 스크롤, 이미지 메모리, JS/UI 프레임 저하를 측정할 때 사용한다.
metadata:
  version: "1.0.0"
---

mobile/src/components/DreamLibraryView.tsx의 FlatList와 Image.prefetch, DreamFrontPreview.tsx의 memo 경계를 함께 본다. 카드마다 새 객체나 콜백이 들어가는지, 이미 보인 썸네일을 다시 요청하는지 확인한다. 그룹방 문제는 GroupRoomScreen.tsx의 DreamMessage와 목록을 따로 측정한다.

같은 카드 수·기기·스크롤 경로에서 첫 진입과 캐시가 데워진 재진입을 구분한다. 저사양 Android 릴리스 빌드에서 JS 리렌더 횟수, UI 프레임 지연, 이미지 메모리 중 증상과 맞는 지표를 전후 비교한다. iOS에서 터치·카드 넘김도 확인한다. 목록 라이브러리 교체는 측정으로 병목이 좁혀진 뒤 판단한다.
