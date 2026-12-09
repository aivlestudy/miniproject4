import { getAccessToken, setTokens } from './tokenStorage'
import { localToday } from './utils/formatDate'
import { ApiError } from './apiError'

// 테스트용 json-server(3000, db.json)로 백엔드를 흉내 내는 함수 모음
// api.js의 USE_MOCK_AUTH, USE_MOCK_BOOKS가 true일 때만 쓰임 (평소에는 실제 백엔드로 감)
// 함수 이름과 돌려주는 모양은 api.js와 같음 (명세 형식)
// 실행: npx json-server@0.17.4 db.json --port 3000
// db.json 컬렉션: users(회원), catalog(전체 도서), books(서재 항목), calendars(독서 기록)

const TEST_BASE = 'http://localhost:3000'

// json-server 요청: JSON으로 보내고 받기 (토큰 없음)
async function request(path, method = 'GET', data) {
  const response = await fetch(TEST_BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(response.status, `${method} ${path} 실패 (${response.status})`)
  return body
}

// 페이지 응답 만들기: { content, page, size, totalElements, totalPages, hasNext }
function toPage(list, page, size) {
  const start = page * size
  return {
    content: list.slice(start, start + size),
    page,
    size,
    totalElements: list.length,
    totalPages: Math.ceil(list.length / size),
    hasNext: start + size < list.length,
  }
}

// ── 도서 (서재 항목) ──
// json-server에서 받을 때 이름을 명세대로 바꿈
// - id -> userBookId (json-server는 기본 키 이름이 id)
// - catalogNo -> bookId (json-server는 xxxId로 끝나는 필드를 다른 데이터 연결로 보고, 가리키는 항목이 없으면 삭제 때 함께 지움.
//   그래서 json-server에는 bookId 대신 catalogNo로 저장)
function toUserBook({ id, catalogNo, ...book }) {
  return { userBookId: id, bookId: catalogNo, ...book }
}

export async function getBooks() {
  return (await request('/books')).map(toUserBook)
}

export async function getBook(userBookId) {
  return toUserBook(await request(`/books/${userBookId}`))
}

export const deleteBook = (userBookId) => request(`/books/${userBookId}`, 'DELETE')

// 서버가 할 일을 흉내 냄 (수정 시각 채우기, 독서 상태별 날짜 맞추기)
export async function updateBook(userBookId, changes) {
  const patch = { ...changes, updatedAt: new Date().toISOString() }
  if (changes.readingStatus) {
    const current = await request(`/books/${userBookId}`)
    const startedAt = 'startedAt' in changes ? changes.startedAt : current.startedAt
    const completedAt = 'completedAt' in changes ? changes.completedAt : current.completedAt
    const today = localToday()
    if (changes.readingStatus === 'WANT_TO_READ') {
      // 명세 422: 독서 기록이 있는 책은 읽고 싶은 책으로 되돌릴 수 없음
      const records = await request(`/calendars?userBookId=${userBookId}`)
      if (records.length > 0) throw new ApiError(422, '독서 기록이 있는 책은 읽고 싶은 책으로 바꿀 수 없어요.')
      Object.assign(patch, { startedAt: null, completedAt: null })
    } else if (changes.readingStatus === 'READING') {
      // 읽는 중: 시작일이 없으면 오늘, 완독일은 지움 (다시 읽기)
      Object.assign(patch, { startedAt: startedAt || today, completedAt: null })
    } else {
      // 완독: 완독일이 없으면 오늘, 시작일이 없으면 완독일과 같은 날
      const done = completedAt || today
      Object.assign(patch, { startedAt: startedAt || done, completedAt: done })
    }
  }
  return toUserBook(await request(`/books/${userBookId}`, 'PATCH', patch))
}

// ── 전체 도서 ──
// json-server는 기본 키가 id라서 받을 때 id -> bookId로 바꿈
function toBook({ id, ...book }) {
  return { bookId: id, ...book }
}

// 검색 비교용: 소문자로 바꾸고 공백, 문장부호를 지움 (명세 5.1: '클린 코드' = '클린코드')
function normalize(text = '') {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

// 전체를 받아서 명세 규칙대로 거르고, 정렬하고, 페이지로 자름
export async function searchBooks({ keyword, title, author, isbn, category, page = 0, size = 20 } = {}) {
  const all = (await request('/catalog')).map(toBook)
  const has = (text, word) => normalize(text).includes(normalize(word))
  const matched = all.filter((book) =>
    (!keyword || has(book.title, keyword) || has(book.author, keyword)) &&
    (!title || has(book.title, title)) &&
    (!author || has(book.author, author)) &&
    (!isbn || book.isbn === isbn.replace(/[-\s]/g, '')) &&
    (!category || book.category === category))

  // 정렬: title, author로 찾으면 둘 다 정확히 같은 책 -> 하나만 같은 책 -> 나머지, 같은 순위끼리는 제목 가나다순
  const same = (text, word) => Boolean(word) && normalize(text) === normalize(word)
  const score = (book) => Number(same(book.title, title)) + Number(same(book.author, author))
  matched.sort((a, b) => score(b) - score(a) || a.title.localeCompare(b.title, 'ko'))
  return toPage(matched, page, size)
}

export async function getCatalogBook(bookId) {
  const book = toBook(await request(`/catalog/${bookId}`))
  const mine = await request(`/books?catalogNo=${bookId}`) // json-server의 books = 서재 항목
  return { ...book, userBookId: mine[0]?.id ?? null }
}

// ── 공개 서재, 다른 회원 ──
// 서재가 한 사람 것뿐이라 작성자는 모두 '나'(memberId null)로 두고, 백엔드처럼 거르고 정렬하고 자름
export async function getPublicUserBooks({ page = 0, size = 20 } = {}) {
  const shown = (await request('/books')).map(toUserBook)
    .filter((book) => book.readingStatus === 'READING' || book.readingStatus === 'COMPLETED')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((book) => ({ memberId: null, displayName: '나', ...book }))
  return toPage(shown, page, size)
}

// 이메일 앞부분을 백엔드처럼 가리고, 권수는 서재(한 사람 것)에서 셈
export async function getMemberProfile(memberId) {
  const [user, shelf] = await Promise.all([request(`/users/${memberId}`), request('/books')])
  const local = user.email.split('@')[0]
  const countOf = (value) => shelf.filter((book) => book.readingStatus === value).length
  return {
    memberId: user.id,
    displayName: local.slice(0, local.length > 3 ? 3 : 1) + '***',
    readingSummary: { wantToReadCount: countOf('WANT_TO_READ'), readingCount: countOf('READING'), completedCount: countOf('COMPLETED') },
  }
}

// 서재가 한 사람 것뿐이라 내 서재로 대신
export const getMemberUserBooks = () => getBooks()

// ── 책 꽂기 ──
// 서버가 할 일을 흉내 냄 (새 도서 추가 -> 중복 확인 -> 공통 도서 정보 합치기 -> 날짜 채우기)
// 명세: 직접 입력한 책은 제목, 저자가 같은 책이 있어도 새로 만듦 (고르지 않은 건 회원의 선택)
// 단, 같은 ISBN의 책이 이미 있으면 새로 만들지 않고 그 책을 씀 (입력한 제목, 저자는 버림)
export async function addToShelf({ bookId, newBook, readingStatus, rating, content, startedAt, completedAt }) {
  const sameIsbn = newBook?.isbn ? await request(`/catalog?isbn=${newBook.isbn}`) : []
  const id = bookId ?? sameIsbn[0]?.id ?? (await request('/catalog', 'POST', { isbn: null, ...newBook, createdAt: new Date().toISOString() })).id
  const exists = await request(`/books?catalogNo=${id}`)
  if (exists.length > 0) throw new ApiError(409, '이미 내 서재에 있는 책입니다.')
  const book = await request(`/catalog/${id}`)
  // 명세 6.4 날짜 규칙: 읽고 싶은 책 -> 둘 다 없음, 읽는 중 -> 시작일만 오늘, 완독 -> 시작일, 완독일 모두 오늘
  const today = localToday()
  const now = new Date().toISOString()
  return toUserBook(await request('/books', 'POST', {
    catalogNo: id,
    isbn: book.isbn,
    title: book.title,
    author: book.author,
    category: book.category,
    readingStatus,
    // 보낸 날짜가 있으면 그 날짜 (완독이면 시작일이 없을 때 완독일과 같은 날)
    startedAt: readingStatus === 'WANT_TO_READ' ? null : startedAt ?? (readingStatus === 'COMPLETED' ? completedAt ?? today : today),
    completedAt: readingStatus === 'COMPLETED' ? completedAt ?? today : null,
    rating,
    content,
    coverImageUrl: null,
    coverImageStatus: 'NOT_GENERATED',
    createdAt: now,
    updatedAt: now,
  }))
}

// ── 독서 캘린더 ──
// json-server에서 받을 때 이름을 명세대로 바꿈: id -> calendarId
function toCalendar({ id, ...record }) {
  return { calendarId: id, ...record }
}

// 서재에 있는 책의 기록만 (백엔드는 서재에서 책을 지우면 기록도 함께 지움), 책 제목과 표지를 붙임
async function allCalendars() {
  const [records, shelf] = await Promise.all([request('/calendars'), request('/books')])
  const bookOf = new Map(shelf.map((book) => [book.id, book]))
  return records
    .filter((record) => bookOf.has(record.userBookId))
    .map((record) => ({ ...toCalendar(record), title: bookOf.get(record.userBookId).title, coverImageUrl: bookOf.get(record.userBookId).coverImageUrl ?? null }))
    // 백엔드와 같은 순서: 읽은 날짜 -> 기록 번호 오름차순
    .sort((a, b) => a.readingDate.localeCompare(b.readingDate) || a.calendarId - b.calendarId)
}

// 백엔드처럼 그 달 기록을 날짜별로 묶음 + 그 달과 겹치는 읽은 기간(periods)
export async function getMonthlyCalendar(yearMonth) {
  const records = (await allCalendars()).filter((record) => record.readingDate.startsWith(yearMonth))
  const byDate = new Map()
  for (const record of records) {
    if (!byDate.has(record.readingDate)) byDate.set(record.readingDate, [])
    byDate.get(record.readingDate).push(record)
  }
  const days = [...byDate].map(([date, list]) => {
    // 그날 읽은 책 (같은 책은 한 번만)
    const books = [...new Map(list.map((r) => [r.userBookId, { userBookId: r.userBookId, title: r.title, coverImageUrl: r.coverImageUrl }])).values()]
    return {
      date,
      recordCount: list.length,
      totalPagesRead: list.reduce((sum, r) => sum + r.pagesRead, 0),
      totalReadingMinutes: list.reduce((sum, r) => sum + r.readingMinutes, 0),
      books,
      // 그날 첫 AI 기록 이미지 -> 그날 읽은 책 중 첫 AI 표지 -> 없으면 null
      thumbnailUrl: [...list.map((r) => r.aiImageUrl), ...books.map((b) => b.coverImageUrl)].find(Boolean) ?? null,
    }
  })
  return {
    yearMonth,
    summary: {
      readingDays: days.length,
      totalPagesRead: days.reduce((sum, d) => sum + d.totalPagesRead, 0),
      totalReadingMinutes: days.reduce((sum, d) => sum + d.totalReadingMinutes, 0),
    },
    days,
    periods: await monthPeriods(yearMonth),
  }
}

// 읽은 기간이 그 달과 겹치는 서재 책 (시작일 ~ 완독일, 읽는 중이면 오늘까지)
async function monthPeriods(yearMonth) {
  const first = `${yearMonth}-01`
  const last = `${yearMonth}-31` // 날짜 문자열 비교라 31일로 둬도 그 달 끝까지
  const today = localToday()
  return (await request('/books'))
    .filter((book) => book.startedAt && book.startedAt <= last && (book.completedAt ?? today) >= first)
    .map((book) => ({ userBookId: book.id, title: book.title, coverImageUrl: book.coverImageUrl ?? null, startedAt: book.startedAt, completedAt: book.completedAt ?? null }))
}

export async function getDailyCalendar(date) {
  return (await allCalendars()).filter((record) => record.readingDate === date)
}

export async function getBookCalendars(userBookId) {
  return (await allCalendars())
    .filter((record) => String(record.userBookId) === String(userBookId))
    .sort((a, b) => b.readingDate.localeCompare(a.readingDate) || b.calendarId - a.calendarId)
}

// 서버가 할 일을 흉내 냄 (서재 확인 -> 기록 저장 -> 읽고 싶은 책이면 읽는 중으로)
export async function createCalendar(userBookId, record) {
  const book = await request(`/books/${userBookId}`)
  const now = new Date().toISOString()
  const created = await request('/calendars', 'POST', {
    userBookId,
    title: book.title,
    readingDate: record.readingDate,
    pagesRead: record.pagesRead,
    readingMinutes: record.readingMinutes ?? 0,
    memo: record.memo ?? null,
    aiImageUrl: null,
    aiImageStatus: 'NOT_GENERATED',
    createdAt: now,
    updatedAt: now,
  })
  if (book.readingStatus === 'WANT_TO_READ') {
    await request(`/books/${userBookId}`, 'PATCH', { readingStatus: 'READING', startedAt: record.readingDate, updatedAt: now })
  }
  return toCalendar(created)
}

export async function updateCalendar(calendarId, changes) {
  return toCalendar(await request(`/calendars/${calendarId}`, 'PATCH', { ...changes, updatedAt: new Date().toISOString() }))
}

export const deleteCalendar = (calendarId) => request(`/calendars/${calendarId}`, 'DELETE')

// ── 회원 ──
// json-server는 JWT를 발급하지 못해서 가짜 토큰에 회원 id를 넣어 두고 getMe, reissue에서 다시 꺼내 씀
function mockTokens(memberId) {
  return { accessToken: `mock-access-${memberId}`, refreshToken: `mock-refresh-${memberId}` }
}

// 이메일로 회원을 찾아 비밀번호 비교 (평문 저장 — 테스트용)
export async function login({ email, password }) {
  const users = await request(`/users?email=${encodeURIComponent(email)}`)
  const found = users.find((user) => user.password === password)
  if (!found) throw new ApiError(401, '이메일 또는 비밀번호가 맞지 않습니다.')
  setTokens(mockTokens(found.id))
  return { memberId: found.id, email: found.email }
}

export async function signUp({ email, password }) {
  const exists = await request(`/users?email=${encodeURIComponent(email)}`)
  if (exists.length > 0) throw new ApiError(409, '이미 가입된 이메일입니다.')
  const created = await request('/users', 'POST', { email, password, createdAt: new Date().toISOString() })
  return { memberId: created.id, email: created.email }
}

export function reissue(refreshToken) {
  const tokens = mockTokens(refreshToken.replace('mock-refresh-', ''))
  setTokens(tokens)
  return tokens
}

export async function getMe() {
  const memberId = (getAccessToken() ?? '').replace('mock-access-', '')
  const user = await request(`/users/${memberId}`)
  return { memberId: user.id, email: user.email }
}
