# NEON ANGLER 🎣

얼굴 방향 + 손동작으로 조작하는 **네온 픽셀아트 낚시 게임 인터랙션**.
MediaPipe `tasks-vision`(Face Landmarker + Hand Landmarker)만 CDN으로 사용하고,
나머지는 **순수 HTML / CSS / JavaScript**로 작성되어 빌드 과정 없이 GitHub Pages에 바로 배포됩니다.

## 조작법

| 입력 | 동작 |
|------|------|
| 고개 ◀ / ▶ | 낚싯대 좌우 이동 |
| 고개 ▲ | 낚싯줄 들어 올리기(릴 감기) |
| 고개 ▼ | 낚싯줄 던지기(캐스팅) |
| 주먹 ✊ | 물고기 잡기 |
| 손바닥 ✋ | 낚싯줄 풀기 |
| 손 좌우로 흔들기 〰 | 물고기 유인 + 네온 파동 |
| 😀 미소 | 물고기 출현 확률 증가 |
| 😲 놀란 표정 | 희귀 물고기 등장 |

> **카메라 없이 테스트**: `A`/`D` 낚싯대 · `W`/`S` 줄 올림/던짐 · `J`/`K` 주먹/펴기 · `Space` 흔들기 · `M` 미소 · `N` 놀람

## 로컬 실행

ES Module을 쓰므로 `file://`이 아닌 로컬 서버로 열어야 합니다(웹캠도 `https`/`localhost`에서만 동작).

```bash
# 아무거나 하나
python -m http.server 8080
npx serve .
```

브라우저에서 `http://localhost:8080` 접속 → **ENABLE CAMERA** 클릭.

## GitHub Pages 배포

1. 이 폴더를 GitHub 저장소로 push (`index.html`이 루트에 있어야 함).
2. Settings → Pages → Branch: `main` / `/ (root)` 선택.
3. 발급된 `https://<user>.github.io/<repo>/` 접속.
   - Pages는 HTTPS라 웹캠 권한이 정상 동작합니다.

## 파일 구성

```
index.html   레이아웃 (맵 선택 · 게임 캔버스 · 트래커)
styles.css   네온/사이버펑크/픽셀아트 UI
app.js       MediaPipe 연동 + 게임 엔진 + 픽셀 렌더링
```

의존성: `@mediapipe/tasks-vision` (CDN, ESM) 단 하나. 모델 가중치는 Google 호스팅에서 로드됩니다.
