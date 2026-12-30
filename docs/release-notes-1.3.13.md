# Kkumdream 1.3.13 Release Notes

## Store Notes

꿈방에 새 메시지가 오면 알림으로 알려 드려요. 방 설정의 종 버튼으로 방마다 끄고 켤 수 있어요.
보낸 메시지를 꾹 누르면 복사하거나 수정, 삭제할 수 있어요.
받은 꿈과 보낸 꿈 탭을 한 번 더 누르면 카드보기와 캘린더가 서로 바뀌어요.
방 이름이 길어도 꿈방 화면이 깔끔하게 보여요.
앱을 계속 쓰는 동안에는 로그인이 풀리지 않고, 만료되면 이유를 알려 드려요.

## Build Info

- App version: 1.3.13
- Android versionCode: 20
- iOS buildNumber: 18 (17 is already used by the 1.3.11 build)
- Needs the backend with migration `202612300001`, live since Fly release v84.
- Backend iOS latest version stays 1.3.11 until 1.3.13 is on the App Store.

## Internal Notes

- Push for room messages, with the name of the room and without the text.
- Bell in the room settings mutes one room; the member list moved there too.
- One-line room title; the message box and sheets leave room for the navigation bar.
- Holding my own room message copies, edits or deletes it. The server must be deployed first (`PATCH`/`DELETE /rooms/{id}/chat/{messageId}`); reports now keep a copy of the message.
- On Android 15 and later the room moves with the keyboard frame by frame and follows its height changes; older versions are as before.
- Pressing the open library tab switches between cards and calendar.
- Daily sign-in renewal, and a sign-out with a reason once a sign-in expires.
- iOS: custom Sign in with Apple button below the Google one, and the export compliance answer.
- Known issue on Android: the app closes once when it is reopened after the system
  ended it in the background (react-native-screens restores its fragments).
