# RE: VIEW (AIVLE 미니프로젝트 4 · 5)

책을 서재에 꽂고 리뷰와 독서 기록을 남기는 독서 기록 서비스입니다. 리뷰 내용을 바탕으로 OpenAI 이미지 모델로 책 표지를 만들고, 다른 회원의 서재와 리뷰도 둘러볼 수 있습니다.

> **브랜치 안내**
> - `main`: 미니프로젝트 4. 프론트엔드만 있는 버전 (json-server)
> - `miniproject5`: 미니프로젝트 5. Spring 백엔드([aivlestudy/miniproject5](https://github.com/aivlestudy/miniproject5))와 연동한 버전. **이 문서는 이 브랜치 기준입니다.**

## 주요 기능

- **회원**: 이메일, 비밀번호로 회원가입과 로그인 (JWT). 새로고침해도 로그인 유지
- **모두의 서재 (메인)**: 모든 회원이 읽는 중이거나 다 읽은 책과 리뷰를 최신순으로 표시, 24칸 단위 더 보기, 메인에서 바로 새 책 꽂기
- **회원 서재**: 닉네임을 누르면 그 회원의 서재와 상태별 권수를 보기 전용으로 표시
- **내 서재**: 독서 상태 탭, 카테고리 필터, 검색(제목, 저자, 내용), 정렬
- **새 책 꽂기**: 전체 도서에서 검색해 고르거나, 없으면 직접 입력 (ISBN은 선택 입력, 10자리나 13자리 형식 검사)
- **책 상세**: 리뷰, 별점, 읽은 기간, 독서 기록 합계와 목록. 독서 상태(읽고 싶은 책 / 읽는 중 / 완독)를 버튼으로 바로 변경
- **독서 캘린더**: 날짜별 독서 기록(쪽수, 시간, 메모) 작성과 수정. 달력 칸에 그날 가장 많이 읽은 책의 표지와 완독 배지 표시
- **AI 표지**: 제목, 저자, 리뷰로 표지 생성(품질 low / medium / high). 생성한 이미지는 백엔드가 Supabase Storage에 저장
- **불러오는 중 표시**: 서가 화면은 스켈레톤(빈 책)으로 표시

## 기술 스택

| 구분 | 사용 |
| --- | --- |
| 프론트엔드 | React 19, Vite, MUI |
| 백엔드 | Spring Boot (JWT 인증), PostgreSQL(Supabase), Supabase Storage — [aivlestudy/miniproject5](https://github.com/aivlestudy/miniproject5) |
| AI 표지 | OpenAI Images API (`gpt-image-2`), Vite 개발 서버 미들웨어로 프록시 |
| 테스트용 데이터 서버 | json-server 0.17.4 (`db.json`, 선택) |
| 린트 | oxlint |

## 아키텍처

```mermaid
flowchart LR
  subgraph Browser["브라우저 :5173"]
    UI["화면 컴포넌트<br/>PublicShelf / BookList / BookDetail / CalendarPage ..."]
    App["App.jsx<br/>상태 관리, 화면 전환"]
    API["api.js<br/>요청, JWT, 에러 문구"]
    UI <--> App
    App <--> API
  end
  subgraph Vite["Vite 개발 서버"]
    MW["/api/generate-cover<br/>server/generateCover.js"]
    ENV[(".env<br/>OPEN_API_KEY")]
    ENV -.-> MW
  end
  BE["Spring 백엔드 :8080<br/>/api/v1"]
  DB[("PostgreSQL<br/>Supabase")]
  ST[("Supabase Storage<br/>book-covers")]
  OAI["OpenAI Images API<br/>gpt-image-2"]

  API -->|"회원, 도서, 서재, 캘린더<br/>Bearer accessToken"| BE
  API -->|"표지 생성 요청"| MW
  MW -->|"Bearer 키"| OAI
  BE --> DB
  BE -->|"표지 PNG 업로드"| ST
```

- 데이터 요청은 모두 `src/api.js`를 거쳐 백엔드(`/api/v1`)로 갑니다. 화면 컴포넌트는 `api.js`의 함수만 사용합니다.
- accessToken은 메모리에, refreshToken은 localStorage에 둡니다. 401을 받으면 토큰을 한 번 재발급받아 다시 요청합니다.
- 표지 생성은 Vite 개발 서버가 `.env`의 키로 OpenAI를 대신 호출합니다. 키는 브라우저로 가지 않습니다.
- 생성한 표지는 백엔드에 보내면 백엔드가 Storage에 올리고 공개 URL만 DB에 저장합니다.

## 화면 흐름

```mermaid
flowchart LR
  LG["로그인 / 회원가입"] --> M["모두의 서재 (메인)"]
  M -->|"책"| PD["리뷰 상세 (보기 전용)"]
  M -->|"닉네임"| MS["회원 서재"]
  PD -->|"닉네임"| MS
  MS -->|"책"| PD
  PD -->|"내 서재에 꽂기"| F["꽂기 / 수정 폼"]
  M -->|"새 책 꽂기"| P["책 찾기"]
  S["내 서재"] -->|"새 책 꽂기"| P
  P -->|"책 고르기, 직접 입력"| F
  S -->|"책"| D["내 책 상세"]
  M -->|"내 책"| D
  D -->|"수정"| F
  F -->|"저장"| S
  D -->|"독서 상태 변경, AI 표지"| D
  C["독서 캘린더"] -->|"기록의 책 제목"| D
```

헤더에서 캘린더, 내 책장, 로그아웃으로 이동합니다. 로그인하지 않으면 로그인 화면만 보입니다.

## 폴더 구조

```
miniproject4/
├── db.json                       # main 브랜치에서 쓰던 json-server 데이터 (비어 있음)
└── my-app/                       # React 앱
    ├── db.json                   # json-server 테스트 데이터 (비어 있음, 선택)
    ├── server/generateCover.js   # /api/generate-cover 핸들러 (OpenAI 호출)
    ├── vite.config.js            # 위 핸들러를 개발 서버에 연결
    ├── public/logo.png           # RE: VIEW 로고
    └── src/
        ├── App.jsx               # 상태 관리, 화면 전환
        ├── api.js                # 백엔드 요청 (JWT, 재발급, 에러 문구)
        ├── mockApi.js            # json-server로 백엔드를 흉내 내는 테스트용 함수
        ├── apiError.js           # 요청 실패 에러 (status, code)
        ├── tokenStorage.js       # accessToken, refreshToken 보관
        ├── components/           # 화면 컴포넌트 (서가, 상세, 폼, 캘린더 등)
        └── utils/                # categories, formatDate, readingStatus, isbn
```

## 실행 방법

Node.js 20.19 이상(또는 22.12 이상)이 필요합니다.

1. 백엔드([aivlestudy/miniproject5](https://github.com/aivlestudy/miniproject5))를 `localhost:8080`에서 실행합니다. 실행 방법과 DB, Storage 설정은 백엔드 저장소 문서를 따릅니다.
2. React 앱을 실행합니다. → http://localhost:5173

```bash
cd my-app && npm install && npm run dev
```

### 환경 변수 (my-app/.env)

`.env`는 git에서 제외됩니다. 바꾼 뒤에는 `npm run dev`를 다시 시작합니다.

```
# AI 표지 생성용 OpenAI 키 (필수)
OPEN_API_KEY=sk-...

# 백엔드 주소 (선택, 기본값 http://localhost:8080/api/v1)
VITE_API_URL=http://localhost:8080/api/v1
```

> 수업 예제는 화면에서 OpenAI API 키를 직접 입력하는 방식이지만, 이 프로젝트는 `.env`로 처리했습니다. 키는 Vite 개발 서버만 읽으므로 브라우저에 노출되지 않습니다.

- 표지 생성은 `npm run dev`에서만 동작합니다. (`build` / `preview` 결과물은 미지원)

### 백엔드 없이 실행하기 (json-server, 선택)

`src/api.js` 위쪽의 `USE_MOCK_AUTH`, `USE_MOCK_BOOKS`를 `true`로 바꾸면 회원, 도서, 서재, 캘린더 요청을 json-server로 흉내 냅니다(`src/mockApi.js`). 가짜 토큰을 쓰므로 실제 백엔드와 섞어 쓸 수 없습니다.

```bash
cd my-app && npx json-server@0.17.4 db.json --port 3000
```

## API

백엔드 API의 전체 명세(요청, 응답, 에러 코드)는 백엔드 저장소의 `ERD.md`에 있습니다. 경로는 모두 `/api/v1` 기준이며, 회원가입, 로그인, 토큰 재발급을 뺀 모든 요청에 `Authorization: Bearer {accessToken}`이 필요합니다.

### 프론트가 사용하는 백엔드 API

| 구분 | 메서드 | 경로 | 화면 |
| --- | --- | --- | --- |
| 회원 | POST | `/auth/signup`, `/auth/login`, `/auth/reissue` | 회원가입, 로그인, 로그인 유지 |
| 회원 | GET | `/members/me` | 로그인 유지 |
| 회원 | GET | `/members/{memberId}`, `/members/{memberId}/user-books` | 회원 서재 |
| 도서 | GET | `/books?keyword=&page=&size=`, `/books/{bookId}` | 책 찾기 |
| 서재 | GET | `/user-books/public?page=&size=` | 모두의 서재 |
| 서재 | GET | `/user-books`, `/user-books/{userBookId}` | 내 서재, 책 상세 |
| 서재 | POST | `/user-books` | 꽂기 (`bookId` 또는 직접 입력한 `newBook`) |
| 서재 | PATCH | `/user-books/{userBookId}` | 리뷰 수정, 독서 상태 변경, AI 표지 저장 |
| 서재 | DELETE | `/user-books/{userBookId}` | 삭제 |
| 캘린더 | GET | `/calendars/monthly?yearMonth=`, `/calendars/daily?date=` | 캘린더 |
| 캘린더 | GET, POST | `/user-books/{userBookId}/calendars` | 책 상세의 기록, 기록 작성 |
| 캘린더 | PATCH, DELETE | `/calendars/{calendarId}` | 기록 수정, 삭제 |

- 실패 응답은 `{ status, code, message, fields }`이며, 화면은 서버의 한글 `message`를 그대로 보여 줍니다.
- 독서 상태를 바꾸면 읽기 시작일과 완독일은 백엔드가 규칙대로 채웁니다.

### 표지 생성 API: `POST /api/generate-cover` (Vite 개발 서버)

OpenAI `gpt-image-2`로 1024×1536 PNG를 만들어 base64로 돌려줍니다. 저장은 하지 않으며, 화면이 Data URL로 바꿔 백엔드의 `PATCH /user-books/{userBookId}`로 보냅니다.

- **헤더**: `Content-Type: application/json` (정확히 이 값만 허용)
- **본문** (20,000자 이하)
  - `title`, `content`: 필수, 공백 불가
  - `author`: 선택, 서버에서 200자로 자름 (비어 있으면 표지에 제목만 넣음)
  - `quality`: `low` / `medium` / `high`, 기본값 `medium`
- **성공**: `200` `{ "b64_json": "iVBORw0KGgo..." }`
- **실패**: `{ "error": "화면에 보여 줄 메시지" }`

| 상태 | 원인 |
| --- | --- |
| `400` | 잘못된 JSON, `title`/`content` 누락, 잘못된 `quality`, OpenAI 안전 필터 |
| `401`, `403` | OpenAI 키 또는 모델 권한 오류 |
| `405`, `413`, `415` | POST가 아님, 본문 20,000자 초과, JSON이 아님 |
| `429` | OpenAI 사용 한도 초과 |
| `502` | OpenAI 실패, 응답에 이미지 없음, 연결 오류·시간 초과(180초) |
| `503` | `OPEN_API_KEY` 미설정 |

```mermaid
sequenceDiagram
  actor U as 사용자
  participant R as React (BookDetail / App)
  participant V as Vite 서버
  participant O as OpenAI
  participant B as Spring 백엔드
  participant S as Supabase Storage

  U->>R: AI 표지 만들기 (품질 선택)
  R->>V: POST /api/generate-cover (title, author, content, quality)
  Note over V: .env의 OPEN_API_KEY 사용
  V->>O: POST /v1/images/generations
  O-->>V: b64_json
  V-->>R: b64_json
  R->>R: Data URL로 변환
  R->>B: PATCH /user-books/{id} (coverImageUrl = Data URL)
  B->>S: PNG 업로드
  B-->>R: 서재 항목 (coverImageUrl = 공개 HTTPS 주소)
  R-->>U: 상세, 서재, 메인, 캘린더에 표지 반영
```

## 참고

- 백엔드는 표지 PNG를 6 MiB, 2048×2048 픽셀까지 받습니다. 지금 표지(1024×1536)는 이 범위 안입니다.
- 리뷰 내용이 표지 프롬프트에 그대로 들어가서, 리뷰에 쓴 지시문이 표지 생성에 영향을 줄 수 있습니다. 개선 예정입니다.

## 실행화면

> 아래는 백엔드 연동 전(`main` 브랜치) 화면입니다. 새 화면으로 바꿀 예정입니다.

### [도서목록]
<img width="1280" height="800" alt="image12" src="https://github.com/user-attachments/assets/f803e410-0ef4-49e1-94aa-111fa3641e74" />

**전체목록**
- 책장처럼 꽂힌 카드로 표지, 제목, 별점, 등록일 표시
- 새 책 꽂기 슬롯에서 바로 등록 화면으로 이동

<img width="1280" height="800" alt="image13" src="https://github.com/user-attachments/assets/7ac85f1b-7815-4707-80b8-4eb05e769eae" />

**카테고리 필터 및 검색**
- 카테고리 별 권수 표시, 선택하면 해당 도서만 표시
- 제목, 저자, 내용 검색, 정렬 4종

### [도서 상세 및 AI표지 생성]
<img width="1280" height="800" alt="image14" src="https://github.com/user-attachments/assets/54730104-2707-4235-b628-92d79a4f2bb4" />

**도서상세 및 AI 표지 생성**
- GPT Image2로 만든 표지를 상세 및 목록에 표시
- 품질 선택 후 AI 표지 생성
- API키는 .env 키로 생성하여 따로 보관

<img width="1280" height="800" alt="image15" src="https://github.com/user-attachments/assets/75c7d94d-b6f0-4d29-90f1-4a035cb2a952" />

**삭제 확인 모달**
- 삭제 전 확인창으로 실수 방지
- 삭제하면 목록으로 이동해 바로 반영

### [도서 등록 및 수정]
<img width="1280" height="800" alt="image16" src="https://github.com/user-attachments/assets/236653ff-5f5c-4478-b208-6e26628ad8f0" />

**도서 등록**
- 제목, 저자, 카테고리, 별점, 내용 등 필수 입력을 검증
- 내용(본문) 글자수 검증 및 표시(1000자)

<img width="1280" height="800" alt="image17" src="https://github.com/user-attachments/assets/f3cfa710-38fc-4bef-87ae-205d5ff20a9a" />

**도서 수정**
- 기존 정보가 입력된 상태로 폼 열림
- 저장하면 PATCH로 수정, 수정일 갱신
