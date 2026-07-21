# Punctum — 프로젝트 인수인계

맥용 글쓰기 앱. 시 창작·책 필사 등 모든 글쓰기용 미니멀 텍스트 에디터 (Electron).
2026-07-15~17에 터미널 Claude Code 세션에서 제작. 이 문서는 다른 세션이 작업을 그대로 잇기 위한 기록이다.

## 위치

- 프로젝트: `/Users/max/Documents/MAKE/Punctum` (구명 "시쓰기" → Punctum으로 개명)
- 설치본: `/Applications/Punctum.app` — Max가 실제로 쓰는 앱
- 글 데이터: `~/Documents/시` — `.txt` 파일. **파일 이름 = 제목**
- 설정: `~/Library/Application Support/Punctum/settings.json` (현재 폴더·최근 폴더 목록)
- 디자인 기준: 프로젝트 루트의 `PRODUCT.md` (impeccable용, register: product)

## 절대 어기면 안 되는 설계 결정 (Max가 여러 번 교정한 것)

1. **들여쓰기 규칙**: 기준선 = 제목이 시작하는 왼쪽 선. 모든 행의 첫 줄은 기준선에서 시작하고,
   행이 길어 접히면 둘째 줄부터 기준선보다 한 글자 **왼쪽**으로 빠진다.
   구현: `#body > div { margin-left: -1em; text-indent: 1em }`.
   접힌 줄을 안쪽으로 들여쓰는 hanging indent를 두 번 제안했다가 두 번 다 퇴짜맞음. **다시 제안 금지.**
2. **파일은 순수 텍스트**: 서식 마크업 절대 금지. 저자는 파일 첫 줄 `저자: 이름` 한 줄 (없으면 생략).
3. **UI 아이콘은 단색 선 아이콘만**: 컬러 이모지 금지. 인터페이스 글꼴은 펴진고딕 고정,
   설정의 "본문 글꼴"은 글 내용(제목·저자·본문)에만 적용.
4. **한글 IME 주의**: 조합 중(`e.isComposing`) Enter/Tab에 포커스 이동·삽입을 하면
   조합 글자가 엉뚱한 곳에 떨어진다. 키 핸들러 추가 시 반드시 조합 상태 검사.

## 코드 구조

- `main.js` — 창·메뉴·IPC. 모든 IPC는 `{ok, data|error}` 래핑.
  예외: 창 닫기 직전 저장 플러시(`app:flush` → `app:flushed`)는 단방향 send 채널
  (창 close를 preventDefault → 렌더러가 저장 완료 신호 → destroy, 1초 타임아웃)
- `lib/poem-store.js` — 파일 입출력 전부. 경로는 루트 폴더 기준 상대 경로(`rel`, 확장자 없음)
- `preload.js` — `window.si.*` 브리지
- `renderer/editor.js` — 본문 편집기. **textarea가 아니라 한 줄 = 한 `<div>`의 contenteditable**.
  2026-07-17 완성도 작업: 입력 시 커서 아래 여백 유지(followCaret, 120px), 전체 삭제 후
  빈 줄 찌꺼기 정리(cleanupEmpty), 2000자 초과 붙여넣기는 줄 구조 직접 삽입
  (insertLargeText — execCommand는 2000줄에 6초, 이 경로는 0.1초. 대신 되돌리기 불가).
  `.editor-wrap`은 flex 금지(block + margin auto) —
  flex면 글이 한 화면을 넘을 때 sheet 아래 여백이 사라진다.
  메뉴(main.js)는 특정 창 참조를 붙잡지 말 것(anyWindow() 사용) — 창 재생성 시 ⌘N이 죽는다.
- `renderer/app.js` 저장: 저장은 saveChain으로 직렬화(제목 변경 = 파일 이름 변경이라
  겹치면 파일 중복 사고). 창 blur·close 시 즉시 커밋. 목록 다시 그리기는
  제목·미리보기가 실제로 바뀔 때만(키 입력마다 그리면 버벅임)
- `renderer/app.js` — 사이드바 폴더 트리(우클릭 메뉴·드래그 이동·Ctrl/Cmd+B 접기), 저장(400ms 디바운스), 설정 창(⌘,),
  하단 상태 줄(#status — "N줄 · N자 · N%", Left에서 차용. 자수는 공백 제외, %는 커서 위치.
  글이 열려 있을 때만 표시, --faint 색 11px. Max 승인 완료 2026-07-17)
- `renderer/themes.js` — 테마 14종 (개발자 에디터 팔레트 추출). CSS 변수로 적용
- `renderer/fonts/` — 펴진고딕·모나·강원교육 5종 (강원 폰트는 깨진 kern 표를 제거하고 woff2로 재조립한 것)
- `tools/app-icon.icns` — 올리브 가지 아이콘 (Max 제공). 앱 아이콘은 반드시 이 파일
- `landing/index.html` — 랜딩 페이지 초안 (조용한 미니멀, 서시 스크린샷)

## 수정 후 반영 방법 (필수 절차)

```
cd /Users/max/Documents/MAKE/Punctum
npx electron-packager . Punctum --platform=darwin --arch=arm64 --out=dist --overwrite --icon=tools/app-icon.icns
osascript -e 'tell application "Punctum" to quit'
rm -rf "/Applications/Punctum.app" && cp -R "dist/Punctum-darwin-arm64/Punctum.app" /Applications/ && open "/Applications/Punctum.app"
```

주의: 개발 실행(`npx electron .`)은 설치본과 **같은 설정·localStorage를 공유**한다.
테마·글꼴을 바꿔보는 검사는 localStorage에 남기지 말고 CSS 변수를 직접 넣는 방식으로 할 것.
검증 패턴: 작은 electron 스크립트에서 `main.js`를 require → `executeJavaScript`로 조작 → `capturePage`로 스크린샷.

## 남은 일 (배포 준비)

1. **서명/공증**: Max가 애플 개발자 계정 보유. Developer ID Application 인증서를 아직 안 만듦
   (Xcode > Settings > Accounts > Manage Certificates에서 생성 대기 중). 만들면
   electron-builder로 전환해 서명+공증+dmg 자동화, universal(인텔 겸용) 빌드.
2. **랜딩 페이지**: `landing/index.html` 초안 완성. 다운로드 단추가 아직 빈 링크.
   dmg가 나오면 연결하고 무료 호스팅(GitHub Pages 또는 Vercel)에 올리기.
3. **폴더 잠금 기능**: 보류 중. 하게 되면 "앱 안 잠금(비번/지문)" 방식으로 — 진짜 암호화는
   데이터 손실 위험 때문에 Max와 다시 상의 후에만.

## Max와 일하는 방법

Max는 비개발자다. 기술 용어는 풀어서, 한 번에 결정 하나만, 옵션은 두 개까지.
버그 제보는 스크린샷으로 온다 — 원인을 일상어로 설명하고 고친 뒤 반드시 재포장·재설치까지 마칠 것.
