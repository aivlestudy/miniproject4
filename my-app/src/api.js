import { getAccessToken, getRefreshToken, setTokens, clearTokens } from './tokenStorage'
import { localToday } from './utils/formatDate'

// 서버 요청은 모두 이 파일에서 처리
// 백엔드와 연동할 때는 이 파일만 고치면 되도록 App.jsx에서는 아래 함수만 사용

// 데이터 서버 주소
// - REAL_BASE: 실제 백엔드 (8080, 명세 Base URL /api/v1까지). my-app/.env에 VITE_API_URL을 넣으면 그 값을 씀
// - TEST_BASE: 테스트용 json-server (3000). 백엔드 주소로 덮어쓰지 않음 (덮어쓰면 아직 json-server로 보내는 도서 요청이 백엔드로 감)
const REAL_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8080/api/v1'
const TEST_BASE = 'http://localhost:3000'

// json-server는 JWT를 발급하지 못해서 가짜 토큰으로 로그인 흐름만 흉내 냄 (백엔드 연동 시 false)
const USE_MOCK_AUTH = false

// true면 도서(전체 도서, 내 서재)를 json-server로 흉내 냄 (catalog, books 컬렉션)
const USE_MOCK_BOOKS = false

// true면 캘린더를 json-server로 흉내 냄 (calendars 컬렉션). 기록이 서재 책에 붙어서 USE_MOCK_BOOKS와 같은 값으로 둠
const USE_MOCK_CALENDARS = USE_MOCK_BOOKS

// 도서, 캘린더 요청을 보낼 주소
const API_BASE = USE_MOCK_BOOKS ? TEST_BASE : REAL_BASE

// 회원 기능(/auth, /members) 요청을 보낼 주소
const AUTH_BASE = USE_MOCK_AUTH ? TEST_BASE : REAL_BASE

function baseOf(path) {
  return path.startsWith('/auth/') || path.startsWith('/members') ? AUTH_BASE : API_BASE
}

// 실패한 요청 (status로 401, 409 등을, code로 DUPLICATE_EMAIL 등을 구분할 수 있음)
export class ApiError extends Error {
  constructor(status, message, code) {
    super(message)
    this.status = status
    this.code = code
  }
}

// 실패 응답에서 에러 코드 찾기
// - 명세 형식: { status, code, message }
// - 지금 백엔드: { message: 'DUPLICATE_EMAIL' } (code 없이 message에 코드)
function errorCodeOf(body) {
  if (body?.code) return body.code
  if (/^[A-Z_]+$/.test(body?.message ?? '')) return body.message
  return undefined
}

// 실패 응답에서 화면에 보여 줄 문구 고르기
function errorMessageOf(status, body, code, fallback) {
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code]
  if (body?.code && body?.message) return body.message // 명세 형식인데 모르는 코드면 서버 문구 그대로
  if (status === 400) {
    // 지금 백엔드의 400: 입력 규칙 위반은 errors[].defaultMessage에, 그 밖의 400은 message에 한글 문구
    // (message가 영어 'Validation failed...'면 쓰지 않음)
    const firstError = body?.errors?.[0]?.defaultMessage
    if (firstError) return firstError
    if (/[가-힣]/.test(body?.message ?? '')) return body.message
    return ERROR_MESSAGES.INVALID_INPUT
  }
  if (status >= 500) return ERROR_MESSAGES.INTERNAL_ERROR
  if (body?.message) return body.message // 지금 백엔드: 404, 409, 422 등은 message에 한글 문구
  return fallback
}

// 재발급까지 실패해 로그인이 풀렸을 때 App에 알릴 함수 (App이 setOnAuthExpired로 등록)
let onAuthExpired = null
export function setOnAuthExpired(callback) {
  onAuthExpired = callback
}

// 여러 요청이 동시에 401을 받아도 재발급은 한 번만 (진행 중인 재발급을 함께 기다림)
let reissuePromise = null
function reissueOnce() {
  if (!reissuePromise) reissuePromise = reissue().finally(() => { reissuePromise = null })
  return reissuePromise
}

// 공통 요청: JSON으로 보내고 JSON으로 받기, 실패하면 ApiError
// - accessToken이 있으면 Authorization 헤더를 붙임
// - 401이면 토큰을 재발급받아 한 번만 다시 요청 (/auth/* 요청은 제외: 로그인 401은 비밀번호 틀림)
async function request(path, method = 'GET', data, retry = true) {
  const headers = { 'Content-Type': 'application/json' }
  const accessToken = getAccessToken()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`

  const response = await fetch(baseOf(path) + path, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  })
  const body = await response.json().catch(() => null)

  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    try {
      await reissueOnce()
    } catch {
      clearTokens()
      onAuthExpired?.()
      throw new ApiError(401, '로그인이 만료되었습니다. 다시 로그인해 주세요.')
    }
    return request(path, method, data, false)
  }

  if (!response.ok) {
    const code = errorCodeOf(body)
    throw new ApiError(response.status, errorMessageOf(response.status, body, code, `${method} ${path} 실패 (${response.status})`), code)
  }
  return body
}

// ── 도서 (서재 항목) ──
// json-server에서 받을 때 이름을 명세대로 바꿈 (백엔드 연동 시 toUserBook 제거)
// - id -> userBookId (json-server는 기본 키 이름이 id)
// - catalogNo -> bookId (json-server는 xxxId로 끝나는 필드를 다른 데이터 연결로 보고, 가리키는 항목이 없으면 삭제 때 함께 지움.
//   그래서 json-server에는 bookId 대신 catalogNo로 저장)
function toUserBook({ id, catalogNo, ...book }) {
  return { userBookId: id, bookId: catalogNo, ...book }
}

// 내 서재 목록 (명세 6.2)
export async function getBooks() {
  if (!USE_MOCK_BOOKS) return request('/user-books')
  return (await request('/books')).map(toUserBook)
}

// 내 서재 책 상세 (명세 6.3): 백엔드는 독서 기록 합계 stats도 함께 줌
export async function getBook(userBookId) {
  if (!USE_MOCK_BOOKS) return request(`/user-books/${userBookId}`)
  return toUserBook(await request(`/books/${userBookId}`))
}

// 내 서재에서 빼기 (명세 6.5): 그 책의 독서 기록도 함께 지워짐
export const deleteBook = (userBookId) => request(USE_MOCK_BOOKS ? `/books/${userBookId}` : `/user-books/${userBookId}`, 'DELETE')

// 수정 (명세 6.4 PATCH): 보낸 필드만 바꿈. 독서 상태를 바꾸면 날짜를 규칙대로 맞춤
export async function updateBook(userBookId, changes) {
  if (!USE_MOCK_BOOKS) return request(`/user-books/${userBookId}`, 'PATCH', changes)

  // json-server: 서버가 할 일을 흉내 냄 (수정 시각 채우기, 독서 상태별 날짜 맞추기)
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

// ── 전체 도서 (명세 5장: GET /books, GET /books/{bookId}) ──
// json-server는 기본 키가 id라서 받을 때 id -> bookId로 바꿈
function toBook({ id, ...book }) {
  return { bookId: id, ...book }
}

// 검색 비교용: 소문자로 바꾸고 공백, 문장부호를 지움 (명세 5.1: '클린 코드' = '클린코드')
function normalize(text = '') {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

// 도서 검색: { content, page, size, totalElements, totalPages, hasNext }
// 조건(모두 선택): keyword(제목, 저자), title, author, isbn, category / page는 0부터, size 기본 20
export async function searchBooks({ keyword, title, author, isbn, category, page = 0, size = 20 } = {}) {
  if (!USE_MOCK_BOOKS) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ keyword, title, author, isbn, category, page, size })) {
      if (value !== undefined && value !== null && value !== '') params.set(key, value)
    }
    return request(`/books?${params}`)
  }

  // json-server: 전체를 받아서 명세 규칙대로 거르고, 정렬하고, 페이지로 자름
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

  const start = page * size
  return {
    content: matched.slice(start, start + size),
    page,
    size,
    totalElements: matched.length,
    totalPages: Math.ceil(matched.length / size),
    hasNext: start + size < matched.length,
  }
}

// 도서 상세: 명세처럼 내 서재에 있으면 그 userBookId, 없으면 null을 함께 돌려줌
export async function getCatalogBook(bookId) {
  if (!USE_MOCK_BOOKS) return request(`/books/${bookId}`)
  const book = toBook(await request(`/catalog/${bookId}`))
  const mine = await request(`/books?catalogNo=${bookId}`) // json-server의 books = 서재 항목
  return { ...book, userBookId: mine[0]?.id ?? null }
}

// ── 공개 서재 (명세 4.8: GET /user-books/public) ──
// 홈 화면: 모든 회원(나 포함)의 읽는 중, 완독 책과 리뷰. 꽂은 시각 최신순, 페이지 단위
// { content: [{ memberId, displayName, userBookId, bookId, title, ... }], page, size, totalElements, totalPages, hasNext }
export async function getPublicUserBooks({ page = 0, size = 20 } = {}) {
  if (!USE_MOCK_BOOKS) return request(`/user-books/public?page=${page}&size=${size}`)

  // json-server: 서재가 한 사람 것뿐이라 작성자는 모두 '나'로 두고, 백엔드처럼 거르고 정렬하고 자름
  const shown = (await request('/books')).map(toUserBook)
    .filter((book) => book.readingStatus === 'READING' || book.readingStatus === 'COMPLETED')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((book) => ({ memberId: null, displayName: '나', ...book }))
  const start = page * size
  return {
    content: shown.slice(start, start + size),
    page,
    size,
    totalElements: shown.length,
    totalPages: Math.ceil(shown.length / size),
    hasNext: start + size < shown.length,
  }
}

// ── 다른 회원 (명세 4.6, 4.7: 보기만 가능) ──
// 회원 프로필: { memberId, displayName, readingSummary: { wantToReadCount, readingCount, completedCount } }
export async function getMemberProfile(memberId) {
  if (!USE_MOCK_BOOKS) return request(`/members/${memberId}`)

  // json-server: 이메일 앞부분을 백엔드처럼 가리고, 권수는 서재(한 사람 것)에서 셈
  const [user, shelf] = await Promise.all([request(`/users/${memberId}`), request('/books')])
  const local = user.email.split('@')[0]
  const countOf = (value) => shelf.filter((book) => book.readingStatus === value).length
  return {
    memberId: user.id,
    displayName: local.slice(0, local.length > 3 ? 3 : 1) + '***',
    readingSummary: { wantToReadCount: countOf('WANT_TO_READ'), readingCount: countOf('READING'), completedCount: countOf('COMPLETED') },
  }
}

// 회원 서재: 그 회원의 서재 항목 전체 (내 서재 목록과 같은 형식, 읽고 싶은 책 포함)
export async function getMemberUserBooks(memberId) {
  if (!USE_MOCK_BOOKS) return request(`/members/${memberId}/user-books`)
  return getBooks() // json-server: 서재가 한 사람 것뿐이라 내 서재로 대신
}



// 책 꽂기: 독서 상태, 별점, 리뷰를 함께 저장 (명세 6.1 POST /user-books)
// - bookId: 전체 도서에서 고른 책
// - newBook: 찾는 책이 없어서 직접 입력한 책 { title, author, category } (전체 도서에도 새로 추가됨)
// 둘 중 하나만 보냄. 이미 내 서재에 있는 책이면 409
export async function addToShelf({ bookId, newBook, readingStatus, rating, content }) {
  if (!USE_MOCK_BOOKS) {
    const target = bookId ? { bookId } : { newBook }
    return request('/user-books', 'POST', { ...target, readingStatus, rating, content })
  }

  // json-server: 서버가 할 일을 흉내 냄 (새 도서 추가 -> 중복 확인 -> 공통 도서 정보 합치기 -> 날짜 채우기)
  // 명세: 직접 입력한 책은 제목, 저자가 같은 책이 있어도 새로 만듦 (고르지 않은 건 회원의 선택)
  // 단, 같은 ISBN의 책이 이미 있으면 새로 만들지 않고 그 책을 씀 (입력한 제목, 저자는 버림)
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
    startedAt: readingStatus === 'WANT_TO_READ' ? null : today,
    completedAt: readingStatus === 'COMPLETED' ? today : null,
    rating,
    content,
    coverImageUrl: null,
    coverImageStatus: 'NOT_GENERATED',
    createdAt: now,
    updatedAt: now,
  }))
}

// ── 독서 캘린더 (명세 7장) ──
// json-server에서 받을 때 이름을 명세대로 바꿈: id -> calendarId (백엔드 연동 시 toCalendar 제거)
function toCalendar({ id, ...record }) {
  return { calendarId: id, ...record }
}

// json-server: 서재에 있는 책의 기록만 (백엔드는 서재에서 책을 지우면 기록도 함께 지움), 책 제목과 표지를 붙임
async function mockCalendars() {
  const [records, shelf] = await Promise.all([request('/calendars'), request('/books')])
  const bookOf = new Map(shelf.map((book) => [book.id, book]))
  return records
    .filter((record) => bookOf.has(record.userBookId))
    .map((record) => ({ ...toCalendar(record), title: bookOf.get(record.userBookId).title, coverImageUrl: bookOf.get(record.userBookId).coverImageUrl ?? null }))
    // 백엔드와 같은 순서: 읽은 날짜 -> 기록 번호 오름차순
    .sort((a, b) => a.readingDate.localeCompare(b.readingDate) || a.calendarId - b.calendarId)
}

// 월별 캘린더 (명세 7.3): yearMonth는 'YYYY-MM'
// { yearMonth, summary: { readingDays, totalPagesRead, totalReadingMinutes }, days: [{ date, recordCount, totalPagesRead, totalReadingMinutes, books, thumbnailUrl }] }
export async function getMonthlyCalendar(yearMonth) {
  if (!USE_MOCK_CALENDARS) return request(`/calendars/monthly?yearMonth=${yearMonth}`)

  // json-server: 백엔드처럼 그 달 기록을 날짜별로 묶음
  const records = (await mockCalendars()).filter((record) => record.readingDate.startsWith(yearMonth))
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
      // 그날 첫 AI 기록 이미지 -> 그날 읽은 책 중 첫 AI 표지 -> 없으면 null (화면이 기본 색으로 표시)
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
  }
}

// 하루 기록 (명세 7.4): date는 'YYYY-MM-DD'
export async function getDailyCalendar(date) {
  if (!USE_MOCK_CALENDARS) return request(`/calendars/daily?date=${date}`)
  return (await mockCalendars()).filter((record) => record.readingDate === date)
}

// 책별 기록 (명세 7.2): 이 책의 기록을 읽은 날짜 최근순으로
export async function getBookCalendars(userBookId) {
  if (!USE_MOCK_CALENDARS) return request(`/user-books/${userBookId}/calendars`)
  return (await mockCalendars())
    .filter((record) => String(record.userBookId) === String(userBookId))
    .sort((a, b) => b.readingDate.localeCompare(a.readingDate) || b.calendarId - a.calendarId)
}

// 기록 작성 (명세 7.1): record = { readingDate, pagesRead, readingMinutes, memo }
// 읽고 싶은 책에 기록을 남기면 서버가 읽는 중으로 바꾸고 시작일을 기록 날짜로 채움
export async function createCalendar(userBookId, record) {
  if (!USE_MOCK_CALENDARS) return request(`/user-books/${userBookId}/calendars`, 'POST', record)

  // json-server: 서버가 할 일을 흉내 냄 (서재 확인 -> 기록 저장 -> 읽고 싶은 책이면 읽는 중으로)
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

// 기록 수정 (명세 7.6): 보낸 필드만 바꿈 (책은 바꿀 수 없음, 이미 만든 AI 이미지는 그대로)
export async function updateCalendar(calendarId, changes) {
  if (!USE_MOCK_CALENDARS) return request(`/calendars/${calendarId}`, 'PATCH', changes)
  return toCalendar(await request(`/calendars/${calendarId}`, 'PATCH', { ...changes, updatedAt: new Date().toISOString() }))
}

// 기록 삭제 (명세 7.7): 응답은 {}
export const deleteCalendar = (calendarId) => request(`/calendars/${calendarId}`, 'DELETE')

// ── 회원 (JWT) ──
// 가짜 토큰: 회원 id를 넣어 두고 getMe, reissue에서 다시 꺼내 씀
function mockTokens(memberId) {
  return { accessToken: `mock-access-${memberId}`, refreshToken: `mock-refresh-${memberId}` }
}

// 로그인: 토큰을 저장하고 { memberId, email }을 돌려줌
export async function login({ email, password }) {
  if (USE_MOCK_AUTH) {
    // json-server: 이메일로 회원을 찾아 비밀번호 비교 (평문 저장 — 테스트용)
    const users = await request(`/users?email=${encodeURIComponent(email)}`)
    const found = users.find((user) => user.password === password)
    if (!found) throw new ApiError(401, '이메일 또는 비밀번호가 맞지 않습니다.')
    setTokens(mockTokens(found.id))
    return { memberId: found.id, email: found.email }
  }
  const result = await request('/auth/login', 'POST', { email, password })
  setTokens(result)
  return { memberId: result.memberId, email: result.email }
}

// 회원가입: 이미 가입된 이메일이면 409
export async function signUp({ email, password }) {
  if (USE_MOCK_AUTH) {
    const exists = await request(`/users?email=${encodeURIComponent(email)}`)
    if (exists.length > 0) throw new ApiError(409, '이미 가입된 이메일입니다.')
    const created = await request('/users', 'POST', { email, password, createdAt: new Date().toISOString() })
    return { memberId: created.id, email: created.email }
  }
  return request('/auth/signup', 'POST', { email, password })
}

// 로그아웃: 서버 API가 없어서 토큰만 지움
export function logout() {
  clearTokens()
}

// 토큰 재발급: refreshToken으로 두 토큰을 새로 받음
export async function reissue() {
  const refreshToken = getRefreshToken()
  if (!refreshToken) throw new ApiError(401, '로그인이 필요합니다.')
  if (USE_MOCK_AUTH) {
    const tokens = mockTokens(refreshToken.replace('mock-refresh-', ''))
    setTokens(tokens)
    return tokens
  }
  const tokens = await request('/auth/reissue', 'POST', { refreshToken })
  setTokens(tokens)
  return tokens
}

// 내 정보 (명세 4.4): { memberId, email, readingSummary }
export async function getMe() {
  if (USE_MOCK_AUTH) {
    const memberId = (getAccessToken() ?? '').replace('mock-access-', '')
    const user = await request(`/users/${memberId}`)
    return { memberId: user.id, email: user.email }
  }
  return request('/members/me')
}

// 앱 시작 시 로그인 되살리기: refreshToken이 있으면 재발급 -> 내 정보. 실패하면 null
export async function restoreLogin() {
  if (!getRefreshToken()) return null
  try {
    await reissue()
    return await getMe()
  } catch {
    clearTokens()
    return null
  }
}

// ── AI 표지 ──
// Vite 개발 서버(server/generateCover.js)가 처리하므로 데이터 서버 주소가 아닌 현재 주소로 요청
export async function generateCover({ title, author, content, quality }) {
  const response = await fetch('/api/generate-cover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: title.slice(0, 300),
      author: typeof author === 'string' ? author.trim().slice(0, 200) : '',
      content: content.slice(0, 3000),
      quality,
    }),
  })
  const image = await response.json().catch(() => null)
  if (!response.ok || !image?.b64_json) {
    throw new ApiError(response.status, image?.error ?? '표지 생성 응답을 읽을 수 없습니다.')
  }
  return image.b64_json
}

// 백엔드 에러 코드 -> 화면에 보여 줄 문구 (명세 1.4)
// 명세는 message에 화면용 문구를 주기로 했지만, 지금 백엔드는 message에 코드를 보내서 프런트에서 바꿈
const ERROR_MESSAGES = {
  INVALID_INPUT: '입력값을 확인해 주세요.',
  AI_SAFETY_REJECTED: 'AI 안전 필터에 걸렸습니다. 내용을 바꿔 다시 시도해 주세요.',
  UNAUTHORIZED: '로그인이 필요합니다.',
  INVALID_CREDENTIALS: '이메일 또는 비밀번호가 맞지 않습니다.',
  FORBIDDEN: '권한이 없습니다.',
  MEMBER_NOT_FOUND: '회원을 찾을 수 없습니다.',
  BOOK_NOT_FOUND: '도서를 찾을 수 없습니다.',
  USER_BOOK_NOT_FOUND: '내 서재에서 책을 찾을 수 없습니다.',
  CALENDAR_NOT_FOUND: '독서 기록을 찾을 수 없습니다.',
  DUPLICATE_EMAIL: '이미 가입된 이메일입니다.',
  DUPLICATE_USER_BOOK: '이미 내 서재에 있는 책입니다.',
  AI_IMAGE_IN_PROGRESS: '이미 이미지를 만드는 중입니다.',
  INVALID_STATUS_TRANSITION: '독서 기록이 있는 책은 읽고 싶은 책으로 바꿀 수 없어요.',
  AI_RATE_LIMITED: 'AI 사용 한도를 넘었습니다. 잠시 후 다시 시도해 주세요.',
  INTERNAL_ERROR: '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
  AI_GENERATION_FAILED: 'AI 이미지 생성에 실패했습니다. 다시 시도해 주세요.',
  AI_NOT_CONFIGURED: '서버에 AI 설정이 없습니다.',
}