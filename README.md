앱은 다음 권한을 요청할 수 있습니다.

- 카메라: `expo-camera`

- 사진/동영상(미디어 라이브러리): `expo-media-library`  

  Android에서는 **오디오 권한은 요청하지 않도록** 설정되어 있습니다.

**## EAS 빌드 (Android APK)**

**### 1) EAS 프로젝트 초기화**

```bash

npx eas-cli@latest whoami

npx eas-cli@latest init --force

```

**### 2) 클라우드 빌드 실행**

```bash

npx eas-cli@latest build --platform android --profile production

```

- `eas.json`의 `production` 프로필은 **APK**로 빌드합니다.

- `autoIncrement`가 켜져 있어 **versionCode가 자동 증가**합니다.

**### 3) 빌드 확인/다운로드**

- CLI:

```bash

npx eas-cli@latest build:list --platform android --limit 10

```

- 대시보드:

- `https://expo.dev/accounts/kgs9843/projects/PhotoGuard`

**## 설정 파일**

- `app.json`: 앱 설정(패키지명, 권한 플러그인, EAS projectId 등)

- `eas.json`: EAS 빌드 프로필(APK/autoIncrement 등)