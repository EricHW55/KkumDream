# Kkumdream 1.3.12 Release Notes (Android)

## Store Notes

꿈방에서 친구들과 채팅할 수 있어요. 오늘 받은 꿈카드도 방 안에서 바로 넘겨 볼 수 있어요.
꿈방 프로필에 대표 꿈카드를 골라 두고, 눌러서 크게 볼 수 있어요.
마음에 드는 꿈카드를 즐겨찾기에 모아 보세요.
네트워크에 따라 꿈카드 그림이 빈 화면으로 보이던 문제를 고쳤어요.
꿈 내용을 AI로 보내기 전에 먼저 동의를 받아요.

## Build Info

- App version: 1.3.12
- Android versionCode: 19
- iOS stays at 1.3.11 (17), which is waiting for its first build.

## Internal Notes

- Room chat, room profiles, favorites and pull-to-refresh.
- Consent prompt before dream text goes to Anthropic and Replicate.
- Renewal terms, legal links and restore on the paywall.
- Images connect over IPv4 first, with a ten-second limit per address.
- App images are WebP and packed once; the bundle went from 119 MB to 95 MB. Original PNGs are in `raw-assets`.
