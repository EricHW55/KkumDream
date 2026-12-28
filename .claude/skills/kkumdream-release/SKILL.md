---
name: kkumdream-release
description: Android AAB와 iOS EAS production 빌드·서명·제출 준비 상태를 검토할 때 사용한다.
metadata:
  version: "1.0.0"
---

mobile/android/app/build.gradle의 versionCode·versionName, mobile/ios/KkumdreamMobile.xcodeproj/project.pbxproj의 빌드 번호와 버전, docs/release-notes-*를 대조한다. mobile/eas.json은 appVersionSource가 local이며 production은 Android app-bundle, iOS store 배포다.

로컬 Android 빌드가 요청되면 mobile/android에서 Windows는 .\gradlew.bat bundleRelease, Linux는 ./gradlew bundleRelease를 사용한다. iOS EAS 명령의 작업 폴더는 mobile이다. 루트와 mobile의 .easignore 및 서명 자료 제외 여부를 업로드 전에 확인한다. 검토 요청만 있으면 파일 비교로 마친다. 제출 요청에서는 승인된 빌드 ID와 트랙을 확인한 뒤 진행한다.
