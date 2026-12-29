# 📒 겨울방학 할 일 노트

아이와 보호자가 함께 하루씩 채워 가는 **겨울방학 할 일 노트** 웹앱입니다.
따뜻한 버터옐로우 노트 한 장을 매일 펼쳐, 오늘의 할 일 · 읽은 책 · 고마운 일 · 보호자 확인을 적고,
할 일을 모두 한 날에는 스티커판에 노란 별이 붙어요.

- **웹에서 바로 열기 (아이폰 홈 화면 추가 가능):** <https://2unnning.github.io/winter-todo-note/>
- 저장소: <https://github.com/2unnning/winter-todo-note>

---

## ✨ 무엇이 있나요?

| 구역 | 내용 |
| --- | --- |
| 날짜 | `‹ 12월 29일 ›` 날짜 이동 + 요일 표시. 오늘이 아니면 `오늘로 돌아가기` 버튼 |
| 날씨 | ☀️ 맑음 · ⛅ 구름조금 · ☁️ 흐림 · 🌧️ 비 · ❄️ 눈 중 하나 선택 |
| 오늘의 할 일 | 기본 5칸. 아이는 박스를 톡 눌러 체크, 다 하면 `5 / 5 ⭐` 배지 + 축하 이펙트 |
| 어떤 책을 읽었나요? | 책 제목 3칸 + 다 읽은 책은 동그라미(완독) 체크 |
| 고맙습니다 | 감사한 일 2칸 |
| 보호자 확인 | 보호자(엄마)의 칭찬 한 줄 + 칭찬 도장 3종 (`참 잘했어요` / `최고야` / `사랑해`) |
| 스티커 모아보기 | 월간 달력. 할 일을 모두 한 날은 노란 별 ⭐ 스티커가 붙고, 날짜를 누르면 그날 노트로 이동 |

### 두 가지 모드

- **🧒 하율 모드 (기본)** — 체크박스 크게, 할 일 글자는 그대로 보기만 해요. 책·감사 기록과 날씨 선택, 체크는 아이가 직접.
- **🔒 엄마 모드** — 보호자 PIN(처음엔 `1234`)을 넣으면 들어와요.
  할 일 추가·수정·삭제, 칭찬 한 줄 쓰기, 도장 찍기, **시트 연결 설정**을 할 수 있어요.

### 저장 방식

- **체험 모드 (기본)** — Apps Script 주소를 넣기 전에는 이 기기의 브라우저 저장소(`localStorage`)에만 저장돼요. 모든 기능을 그대로 써 볼 수 있어요.
- **시트 연결 모드** — 엄마 모드 → `시트 연결 설정`에 Apps Script **웹 앱 URL**을 붙여넣으면 Google 스프레드시트와 주고받으며
  엄마 폰과 아이 폰이 **같은 노트**를 봐요. 수정하면 자동 저장(상태: `저장 중… → 저장됨 ✓`), 오른쪽 위 `↻`로 최신 내용을 바로 불러와요.

---

## 📱 아이폰 홈 화면에 추가하기

1. Safari로 위 주소를 연다.
2. 아래 **공유** 버튼 → **홈 화면에 추가**.
3. 홈 화면의 노트 아이콘으로 열면 주소창 없이 앱처럼 열려요. (`manifest.json` · `apple-touch-icon` 적용)

---

## 🔗 Google 시트 연결 — 딱 한 번만 하면 되는 3단계

공유 데이터용 스프레드시트(**`days`**, **`config`** 탭과 헤더가 미리 준비됨)를 열고 아래 순서대로 하면 돼요.
(초보자용 자세한 설명은 [apps-script/배포방법.md](apps-script/배포방법.md)를 보세요.)

1. **복붙** — 스프레드시트에서 `확장 프로그램 → Apps Script`를 연 뒤, 편집기의 내용을 모두 지우고 이 저장소의
   [`apps-script/Code.gs`](apps-script/Code.gs) 내용을 그대로 붙여넣고 💾 **저장**.
2. **배포** — 오른쪽 위 `배포 → 새 배포` → ⚙(유형 선택) `웹 앱`
   - 다음 사용자로 실행: **나**
   - 액세스 권한: **모든 사용자**
   - `배포` → `액세스 승인`(처음 한 번) → `고급 → 이동 → 허용`
3. **URL 복사 → 붙여넣기** — 나온 **웹 앱 URL**(`https://script.google.com/macros/s/…/exec`)을 복사해서
   노트 앱의 `엄마 모드 → 시트 연결 설정`에 붙여넣고 **`저장하고 연결`**.

> 아이 기기에는 `https://2unnning.github.io/winter-todo-note/?api=웹앱URL` 처럼 `?api=`를 붙인 링크를 한 번만 보내도
> 자동으로 설정되고 주소창에서는 지워져요. (한 번만 연결하면 끝!)

### config 탭에서 바꿀 수 있는 것

| key | 기본값 | 설명 |
| --- | --- | --- |
| `parent_pin` | `1234` | 엄마 모드 PIN (숫자 4자리) |
| `note_title` | `겨울방학 할 일 노트` | 앱 위쪽 제목 |

> `parent_pin`이 `0123`처럼 0으로 시작하게 바꿀 때는 시트에서 셀 앞에 `'`를 붙여(`'0123`) 글자로 저장해 주세요.
> 시트 연결을 하면 PIN은 **시트의 `config` 값**을 따라요. (체험 모드의 PIN은 [엄마 모드 → 시트 연결 설정]에서 바꿔요)

---

## 🗂️ 시트 구조

**days** 탭 (하루 = 한 줄, 날짜로 찾아 추가/수정)

| date | weather | todos_json | books_json | thanks_json | parent_note | parent_stamp | updated_at |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-29 | snow | `[{"id":"d1","text":"책 읽기 20분","done":true}, …]` | `[{"title":"…","done":true}, …]` | `["…", ""]` | 칭찬 한 줄 | `best` | ISO 시각 |

**config** 탭: `key | value`

### Apps Script API (Code.gs)

- `GET  ?action=ping` → `{ ok, time, note_title }`
- `GET  ?action=get&date=YYYY-MM-DD` → `{ ok, date, data: {weather, todos, books, thanks, parent_note, parent_stamp, updated_at} | null, config }`
- `GET  ?action=summary&month=YYYY-MM` → `{ ok, month, days: { "YYYY-MM-DD": {total, done, allDone, weather, stamp} } }`
- `GET  &callback=함수명` → JSONP 응답 (브라우저 읽기용)
- `POST` (본문 JSON, `Content-Type: text/plain` — CORS 사전 요청 회피)
  - `{ action: "saveDay", date, weather, todos, books, thanks, updated_at, parent_note?, parent_stamp?, pin? }`
    - `date` 행이 없으면 추가, 있으면 덮어쓰기(upsert).
    - `parent_note` · `parent_stamp`는 `pin`이 `config.parent_pin`과 맞을 때만 저장돼요. 아이 기기는 이 필드를 아예 보내지 않으므로 보호자 확인은 지워지지 않아요.
  - `{ action: "verifyPin", pin }` → `{ ok, valid, config }`

---

## 💻 파일 구조

```
index.html               화면 뼈대
style.css                버터옐로우 노트 스타일 (Pretendard + Jua, 모바일 우선)
app.js                   앱 로직 (상태·저장·시트 동기화·렌더링)
manifest.json            PWA 매니페스트 (홈 화면 추가)
icons/                   앱 아이콘 (180 / 192 / 512)
apps-script/Code.gs      Google Apps Script (공유 데이터 시트 API + 배포 방법)
```

### 로컬에서 열어 보기

```bash
cd apps/winter-todo-note
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 접속 (폰 크기: 개발자도구 → 390×844)
```

---

## 🔐 개인정보 · 보안 메모

- 이 저장소는 **공개 저장소**입니다. 모드 이름 "하율 모드"를 빼면 아이의 학교, 보호자 실명·이메일·전화번호·주소는 코드·README·커밋 메시지 어디에도 넣지 않았어요. 보호자 호칭은 "엄마"를 씁니다.
- 노트에 적은 내용은 ① 이 기기의 `localStorage`, ② 연결한 경우 **보호자 본인의 Google 스프레드시트**에만 저장돼요. 앱 자체는 어떤 서버도 거치지 않아요.
- 웹 앱 URL을 아는 사람은 시트의 `days` 데이터를 읽고 쓸 수 있어요. **가족 밖에는 공유하지 마세요.** (주소가 새면 Apps Script에서 새 배포로 URL을 바꾸면 돼요)
- 엄마 모드 PIN은 아이가 앱을 못 건드리게 하는 잠금이에요. 중요한 비밀번호는 넣지 말고, 기기 자체의 잠금(암호 · Face ID)과 함께 써 주세요.
