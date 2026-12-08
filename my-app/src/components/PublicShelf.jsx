import { useEffect, useState } from 'react'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Alert from '@mui/material/Alert'
import PublicBookItem from './PublicBookItem'
import AddBookSlot from './AddBookSlot'
import ShelfSkeleton, { BookItemSkeleton } from './ShelfSkeleton'
import { SHELF_SX } from './shelfStyle'
import { getPublicUserBooks } from '../api'

// 한 번에 24칸씩 보여 줌 (서가 한 줄 8칸 x 3줄)
// 맨 앞에 새 책 꽂기 칸이 있어서 처음엔 23권, 더 보기를 누를 때마다 24권씩 더 -> 새 책 칸 포함 24, 48, 72칸 ...
// 서버는 24권씩 받으므로(page x size 방식이라 23 -> 24로 나눠 받을 수 없음) 받은 책 중 1권은 다음 '더 보기' 때 보여 줌
const PAGE_SIZE = 24

// 메인(홈): 공개 서재 (명세 4.8 GET /user-books/public)
// - 모든 회원의 읽는 중, 완독 책과 리뷰를 최신순으로. 처음 23권, '더 보기'를 누르면 24권씩 이어 붙임
// - isMine(item): 내 서재의 책인지 (App이 내 서재 목록으로 판단)
// - onSelect(item): 책을 누르면 (내 책이면 내 서재 상세, 아니면 읽기 전용 상세)
// - onOpenMember(memberId): 작성자 이름을 누르면 (그 회원의 서재로)
// - onCreate(): 서가 맨 앞의 '새 책 꽂기'를 누르면 (내 서재와 같은 책 찾기 화면으로)
function PublicShelf({ isMine, onSelect, onOpenMember, onCreate }) {
  const [result, setResult] = useState({ content: [], page: 0, totalElements: 0, hasNext: false })
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [pages, setPages] = useState(1) // 화면에 펼친 페이지 수 (보이는 칸 = pages x 24, 새 책 칸 포함)

  // 처음 한 번: 첫 페이지 불러오기
  useEffect(() => {
    let active = true // 화면이 사라진 뒤 늦게 온 응답은 무시
    async function load() {
      try {
        const data = await getPublicUserBooks({ page: 0, size: PAGE_SIZE })
        if (active) setResult(data)
      } catch {
        if (active) setError('공개 서재를 불러오지 못했습니다. 서버 연결을 확인해 주세요.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [])

  // 화면에 꽂을 책: 새 책 칸을 빼고 pages x 24 - 1권까지
  const shown = result.content.slice(0, pages * PAGE_SIZE - 1)
  // 더 보기: 서버에 더 있거나, 받아 두고 아직 안 보여 준 책이 있으면
  const canMore = result.hasNext || result.content.length > shown.length

  // 더 보기: 서버에 더 있으면 다음 페이지를 받아 이어 붙이고, 한 페이지(24칸) 더 펼침
  // (서버에 더 없으면 받아 둔 책만 펼침. 예: 전체 24권이면 23권 -> 더 보기 -> 24권)
  async function handleMore() {
    if (!result.hasNext) {
      setPages((current) => current + 1)
      return
    }
    setLoadingMore(true)
    setError('')
    try {
      const data = await getPublicUserBooks({ page: result.page + 1, size: PAGE_SIZE })
      setResult((current) => ({ ...data, content: [...current.content, ...data.content] }))
      setPages((current) => current + 1)
    } catch {
      setError('공개 서재를 더 불러오지 못했습니다. 서버 연결을 확인해 주세요.')
    } finally {
      setLoadingMore(false)
    }
  }

  return <Box>
    <Box sx={{ textAlign: 'center', mb: 4 }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>모두의 서재</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
        회원들이 읽고 있거나 다 읽은 책과 리뷰예요.{!loading && !error && ` 총 ${result.totalElements}개`}
      </Typography>
    </Box>

    {/* 상태별 화면: 로딩(스켈레톤 서가) -> 에러 -> (빈 목록 안내 +) 서가 */}
    {loading
      ? <ShelfSkeleton count={PAGE_SIZE} label="모두의 서재를 불러오는 중" />
      : error && result.content.length === 0
      ? <Alert severity="error" sx={{ maxWidth: 600, mx: 'auto' }}>{error}</Alert>
      : <>
        {result.content.length === 0 && <Typography color="text.secondary" sx={{ textAlign: 'center', mb: 2 }}>아직 공개된 리뷰가 없어요. 첫 책을 꽂아 보세요.</Typography>}
        <Box sx={SHELF_SX}>
          {/* 맨 앞 칸: 새 책 꽂기 (최신순 목록이라 앞에 둠) */}
          <AddBookSlot onCreate={onCreate} />
          {shown.map((item) => <PublicBookItem key={item.userBookId} item={item} mine={isMine(item)} onSelect={onSelect} onOpenMember={onOpenMember} />)}
          {/* 더 보기를 불러오는 동안 뒤에 빈 책을 붙여 둠 */}
          {loadingMore && Array.from({ length: PAGE_SIZE }, (_, index) => <BookItemSkeleton key={'more-' + index} />)}
        </Box>
        {/* 더 보기 중 실패하면 목록은 두고 안내만 */}
        {error && <Alert severity="error" sx={{ maxWidth: 600, mx: 'auto', mt: 2 }}>{error}</Alert>}
        {canMore && <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
          <Button
            variant="outlined" onClick={handleMore} disabled={loadingMore}
            startIcon={loadingMore ? <CircularProgress size={16} color="inherit" /> : null}
          >
            {loadingMore ? '불러오는 중...' : `더 보기 (${shown.length} / ${result.totalElements})`}
          </Button>
        </Box>}
      </>}
  </Box>
}

export default PublicShelf
