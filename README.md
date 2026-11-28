# 알바시간계산기

앱 화면:

https://gookoma.github.io/alba-time-calculator/

설치링크:

https://github.com/GooKoMa/alba-time-calculator/releases/download/build-4/alba-time-calculator.apk

삼성 캘린더에 적어둔 근무 일정을 읽어서 총 근무시간과 예상 급여를 계산하는 안드로이드 앱입니다.
캘린더는 읽기만 하고, 내용은 폰 밖으로 나가지 않습니다.

## 설치

1. 이 레포의 **Releases** (오른쪽 메뉴)에서 가장 위 버전을 누릅니다.
2. Assets의 `alba-time-calculator.apk`를 폰에서 내려받아 엽니다.
3. 처음이면 "출처를 알 수 없는 앱 설치"를 허용해 주세요.
4. 앱을 열고 캘린더 권한을 허용합니다.

새 버전도 같은 방법으로 받아 덮어 설치하면 설정이 그대로 남습니다.

## 구조

| 폴더 | 내용 |
| --- | --- |
| `app/` | 캘린더를 읽는 얇은 안드로이드 껍데기 (WebView) |
| `web/` | 화면과 계산. GitHub Pages로 배포되어, 앱을 다시 설치하지 않아도 새 화면이 반영됩니다. 인터넷이 없으면 앱에 들어있는 화면을 씁니다. |

- `web/`만 바뀌면 Pages만 다시 배포됩니다 (재설치 필요 없음).
- 그 밖이 바뀌면 GitHub Actions가 새 APK를 만들어 Releases에 올립니다.
- 브라우저로 `web/index.html`을 열면 예시 일정으로 미리보기할 수 있습니다.
