import { useEffect, useState } from 'react'
import Container from '@mui/material/Container'
import Snackbar from '@mui/material/Snackbar'
import Header from './components/Header'
import BookList from './components/BookList'
import CatalogList from './components/CatalogList'
import BookPicker from './components/BookPicker'
import BookForm from './components/BookForm'
import BookDetail from './components/BookDetail'
import CalendarPage from './components/CalendarPage'
import LoginForm from './components/LoginForm'
import SignUp from './components/SignUp'
import { matchesStatus } from './utils/readingStatus'
import { getBooks, getBook, updateBook, deleteBook, getCatalogBook, addToShelf, login, signUp, logout, restoreLogin, setOnAuthExpired, generateCover } from './api'

function App() {
  const [books, setBooks] = useState([])
  const [page, setPage] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('전체')
  const [sort, setSort] = useState('newest')
  const [status, setStatus] = useState('전체') // 독서 상태 필터
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [generatingId, setGeneratingId] = useState(null)
  const [pickedBook, setPickedBook] = useState(null) // 전체 도서에서 꽂으려고 고른 책
  const [formBack, setFormBack] = useState('myshelf') // 새로 꽂는 폼에서 취소하면 돌아갈 화면
  const [user, setUser] = useState(null) // 로그인한 회원 { memberId, email } (없으면 null)
  const [authChecking, setAuthChecking] = useState(true) // 앱 시작 시 로그인 되살리는 중
  const selected = books.find((book) => String(book.userBookId) === String(selectedId))
  // 검색어로 거르기 -> 독서 상태로 거르기 -> 카테고리로 거르기
  const searched = books.filter((book) => (book.title + book.author + book.content).toLowerCase().includes(search.toLowerCase()))
  const byStatus = searched.filter((book) => matchesStatus(book, status))
  const filtered = byStatus.filter((book) => category === '전체' || book.category === category)
  // 정렬 (원본을 바꾸지 않도록 복사본을 정렬)
  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'oldest') return a.createdAt.localeCompare(b.createdAt)
    if (sort === 'rating') return b.rating - a.rating
    if (sort === 'title') return a.title.localeCompare(b.title, 'ko')
    return b.createdAt.localeCompare(a.createdAt) // 최신순
  })

  // 앱 시작 시 한 번: 저장된 refreshToken으로 로그인 되살리기
  useEffect(() => {
    let active = true
    restoreLogin().then((me) => {
      if (!active) return
      setUser(me)
      setAuthChecking(false)
    })
    return () => { active = false }
  }, [])

  // 재발급까지 실패해 로그인이 풀리면 (api.js가 알려 줌) 로그인 화면으로
  useEffect(() => {
    setOnAuthExpired(() => {
      setUser(null)
      setBooks([])
      setSelectedId(null)
      setPage('login')
      setNotice('로그인이 만료되었습니다. 다시 로그인해 주세요.')
    })
    return () => setOnAuthExpired(null)
  }, [])

  // 도서 목록 불러오기 (GET /books) — 로그인한 회원이 바뀔 때마다 (로그인 전에는 부르지 않음)
  useEffect(() => {
    if (!user) return
    let active = true // 화면이 사라진 뒤 늦게 온 응답은 무시
    async function loadBooks() {
      setLoading(true)
      setError('')
      try {
        const data = await getBooks()
        if (active) setBooks(data)
      } catch {
        if (active) setError('서버에 연결할 수 없습니다. 루트 디렉터리에서 json-server db.json --port 3000을 실행해 주세요.')
      } finally {
        if (active) setLoading(false)
      }
    }
    loadBooks()
    return () => { active = false }
  }, [user])




  // 도서 1권 불러오기 (GET /books/:userBookId) — 선택한 도서가 바뀔 때마다 최신 정보로 교체
  useEffect(() => {
    if (selectedId === null) return
    let active = true
    async function loadBookDetail(bookId) {
      try {
        // 1. json-server에서 도서 정보 가져오기 (GET)
        const book = await getBook(bookId)
        // 2. 가져온 도서 정보를 화면 상태에 저장
        if (active) setBooks((current) => current.map((item) => String(item.userBookId) === String(book.userBookId) ? book : item))
      } catch {
        if (active) setNotice('도서 정보를 불러오지 못했습니다.')
      }
    }
    loadBookDetail(selectedId)
    return () => { active = false }
  }, [selectedId])

  // 화면 전환
  function go(next) { setPage(next); setNotice(''); window.scrollTo(0, 0) }
  // 새 책 꽂기: 먼저 책 찾기 화면으로
  function handleCreate() { setSelectedId(null); setPickedBook(null); go('pick') }
  // 찾는 책이 없어서 직접 입력
  function handleManualEntry() { setPickedBook(null); setFormBack('pick'); go('form') }
  function handleSelect(userBookId) { setSelectedId(userBookId); go('detail') }

  // 전체 도서(메인) 또는 책 찾기 화면에서 책을 고름: 내 서재에 있으면 그 책 상세로, 없으면 꽂기 폼으로
  // from: 꽂기 폼에서 취소하면 돌아갈 화면
  async function handleCatalogSelect(bookId, from = 'list') {
    try {
      const book = await getCatalogBook(bookId)
      if (book.userBookId !== null) {
        handleSelect(book.userBookId)
      } else {
        setSelectedId(null)
        setPickedBook(book)
        setFormBack(from)
        go('form')
      }
    } catch { setNotice('도서 정보를 불러오지 못했습니다.') }
  }

  // 로그아웃: 회원 정보 지우고 서가로
  function handleLogout() {
    logout()
    setUser(null)
    setBooks([]) // 다음 사람이 이전 회원의 서재를 보지 않게
    setSelectedId(null)
    go('list')
    setNotice('로그아웃되었습니다.')
  }

  // 내 책장(내 서재)으로
  function handleMyShelf() { go('myshelf') }


  // 캘린더에서 기록을 바꾼 뒤: 알림 + 서재 다시 불러오기 (읽고 싶은 책에 기록을 남기면 읽는 중으로 바뀌므로)
  async function handleRecordChanged(message) {
    setNotice(message)
    try {
      setBooks(await getBooks())
    } catch {
      // 서재 목록은 다음에 다시 불러올 때 맞춰짐
    }
  }

  // 등록(POST) / 수정(PATCH)
  // 입력 검사는 BookForm에서 끝난 상태
  async function handleSave(form) {
    const values = { title: form.title.trim(), author: form.author.trim(), content: form.content.trim(), rating: Number(form.rating), category: form.category }
    try {
      let saved
      if (pickedBook) {
        // 전체 도서에서 고른 책 꽂기 (명세 POST /user-books): 책은 bookId로, 나머지는 입력값
        saved = await addToShelf({ bookId: pickedBook.bookId, readingStatus: form.readingStatus, rating: values.rating, content: values.content })
        setBooks((current) => [saved, ...current])
      } else if (selected) {
        // 수정 (명세 6.4 PATCH): 독서 상태, 날짜, 별점, 리뷰 중 바뀐 것만 보냄
        // 제목, 저자, 카테고리는 공통 도서 정보라 보내지 않음 (보내면 400). 수정 시각은 서버가 채움
        const edited = {
          readingStatus: form.readingStatus,
          startedAt: form.startedAt || null,
          completedAt: form.completedAt || null,
          rating: values.rating,
          content: values.content,
        }
        const changes = {}
        for (const key in edited) {
          if (edited[key] !== (selected[key] ?? null)) changes[key] = edited[key]
        }
        saved = await updateBook(selected.userBookId, changes)
        setBooks((current) => current.map((book) => String(book.userBookId) === String(saved.userBookId) ? saved : book))
      } else {
        // 찾는 책이 없어서 직접 입력한 책 꽂기 (명세 newBook)
        const newBook = { title: values.title, author: values.author, category: values.category }
        saved = await addToShelf({ newBook, readingStatus: form.readingStatus, rating: values.rating, content: values.content })
        setBooks((current) => [saved, ...current])
      }
      setSelectedId(null)
      setPickedBook(null)
      go('myshelf')
      setNotice(selected ? '도서를 수정했습니다.' : '도서를 등록했습니다.')
    } catch (error) {
      // 409: 이미 내 서재에 있는 책, 422: 독서 기록이 있는 책을 읽고 싶은 책으로 바꿈
      setNotice(error.status === 409 || error.status === 422 ? error.message : '저장에 실패했습니다. 서버 연결을 확인해 주세요.')
    }
  }

  // 삭제(DELETE) — 삭제 확인은 BookDetail의 Dialog에서
  async function handleDelete() {
    if (!selected) return
    try {
      await deleteBook(selected.userBookId)
      setBooks((current) => current.filter((book) => String(book.userBookId) !== String(selected.userBookId)))
      setSelectedId(null)
      go('myshelf')
      setNotice('도서를 삭제했습니다.')
    } catch { setNotice('삭제에 실패했습니다. 서버 연결을 확인해 주세요.') }
  }

  // 로그인 (확인 방법은 api.js의 login이 담당)
  async function handleLogin({ email, password }) {
    try {
      setUser(await login({ email, password }))
      go('list')
      setNotice('로그인되었습니다.')
    } catch (error) {
      setNotice(error.status === 401 ? error.message : '로그인에 실패했습니다. 서버 연결을 확인해 주세요.')
    }
  }

  // 회원가입 (이미 가입된 이메일이면 409)
  async function handleSignUp({ email, password }) {
    try {
      await signUp({ email, password })
      go('login')
      setNotice('회원가입이 완료되었습니다. 로그인해 주세요.')
    } catch (error) {
      setNotice(error.status === 409 ? error.message : '회원가입에 실패했습니다. 서버 연결을 확인해 주세요.')
    }
  }

  // AI 표지 생성 (1, 2단계는 Vite 서버의 server/generateCover.js가 처리 — API 키를 브라우저에 노출하지 않기 위해)
  async function handleGenerateCover(quality) {
    if (!selected || generatingId !== null) return
    const { userBookId, title, author, content } = selected
    setGeneratingId(userBookId)
    setNotice('')

    try {
      // 1. 도서 제목과 내용으로 프롬프트 구성 -> 서버에 도서 정보 전달
      // 2. OpenAI로 표지 이미지 생성 요청 (POST) -> 서버가 b64_json만 돌려줌
      const b64 = await generateCover({ title, author, content, quality })

      // 3. 응답의 b64_json을 Data URL로 변환
      const coverImageUrl = `data:image/png;base64,${b64}`

      // 4. 변환한 Data URL을 json-server에 저장 (PATCH, coverImageUrl만)
      await updateBook(userBookId, { coverImageUrl }).catch(() => {
        throw new Error('표지 저장에 실패했습니다. json-server 0.17.4 실행 상태를 확인해 주세요.')
      })

      // 5. 화면 상태 업데이트
      setBooks((current) => current.map((book) =>
        book.userBookId === userBookId ? { ...book, coverImageUrl } : book))
      setNotice('AI 표지를 저장했습니다.')
    } catch (error) {
      setNotice(error instanceof TypeError ? '표지 생성 서버에 연결할 수 없습니다.' : error.message)
    } finally {
      setGeneratingId(null)
    }
  }
  // 실제로 보여 줄 화면: 로그인 확인 중이면 대기, 로그인 안 했으면 로그인, 회원가입만 허용
  const needLogin = !user && page !== 'login' && page !== 'signup'
  const shownPage = authChecking ? 'checking' : needLogin ? 'login' : page

  return <>
    <Header page={shownPage} user={user} onNavigate={go} onCalendar={() => go('calendar')} onMyShelf={handleMyShelf} onLogout={handleLogout} />
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      {/* 메인: 전체 도서 */}
      {shownPage === 'list' && <CatalogList onSelect={handleCatalogSelect} />}
      {/* 내 서재 */}
      {shownPage === 'myshelf' && <BookList books={sorted} searchedBooks={searched} statusBooks={byStatus} status={status} onStatus={setStatus} loading={loading} error={error} search={search} onSearch={setSearch} category={category} onCategory={setCategory} sort={sort} onSort={setSort} onSelect={handleSelect} onCreate={handleCreate} />}
      {shownPage === 'form' && <BookForm book={selected} catalogBook={pickedBook} onSubmit={handleSave} onCancel={() => go(selected ? 'detail' : formBack)} />}
      {shownPage === 'calendar' && <CalendarPage books={books} onOpenBook={handleSelect} onRecordChanged={handleRecordChanged} />}      {shownPage === 'pick' && <BookPicker onPick={(bookId) => handleCatalogSelect(bookId, 'pick')} onManual={handleManualEntry} onCancel={() => go('myshelf')} />}
      {shownPage === 'detail' && selected && <BookDetail book={selected} onEdit={() => go('form')} onDelete={handleDelete} onGenerateCover={handleGenerateCover} coverBusy={generatingId !== null} generating={generatingId === selected.userBookId} />}
      {shownPage === 'login' && <LoginForm onLogin={handleLogin} onNavigate={go} />}
      {shownPage === 'signup' && <SignUp onSignUp={handleSignUp} onNavigate={go} />}
    </Container>
    {/* 알림 메시지 (아래쪽에 잠깐 떴다 사라짐) */}
    <Snackbar
      open={!!notice} message={notice} autoHideDuration={4000}
      onClose={(event, reason) => { if (reason !== 'clickaway') setNotice('') }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    />
  </>
}

export default App
