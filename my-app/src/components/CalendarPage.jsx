import { useEffect, useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import IconButton from '@mui/material/IconButton'
import CircularProgress from '@mui/material/CircularProgress'
import Alert from '@mui/material/Alert'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogActions from '@mui/material/DialogActions'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/Edit'
import DeleteIcon from '@mui/icons-material/Delete'
import CalendarRecordDialog from './CalendarRecordDialog'
import { getMonthlyCalendar, getDailyCalendar, createCalendar, updateCalendar, deleteCalendar } from '../api'
import { localToday } from '../utils/formatDate'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

// 'YYYY-MM'을 diff달 만큼 옮김 (예: shiftMonth('2026-12', 1) -> '2027-01')
function shiftMonth(yearMonth, diff) {
    const [year, month] = yearMonth.split('-').map(Number)
    const date = new Date(year, month - 1 + diff, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function formatMinutes(minutes) {
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    if (hours === 0) return `${rest}분`
    return rest === 0 ? `${hours}시간` : `${hours}시간 ${rest}분`
}

function formatDay(date) {
    const [year, month, day] = date.split('-').map(Number)
    const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()]
    return `${month}월 ${day}일 (${weekday})`
}


function buildCells(yearMonth) {
    const [year, month] = yearMonth.split('-').map(Number)
    const firstWeekday = new Date(year, month - 1, 1).getDay()
    const lastDay = new Date(year, month, 0).getDate() // 다음 달 0일 = 이번 달 마지막 날
    const cells = Array(firstWeekday).fill(null)
    for (let day = 1; day <= lastDay; day++) cells.push(`${yearMonth}-${String(day).padStart(2, '0')}`)
    while (cells.length % 7 !== 0) cells.push(null)
    return cells
}

function DayCell({ date, info, today, selected, onSelect }) {
    const day = Number(date.slice(8))
    const weekday = new Date(date).getUTCDay() // 'YYYY-MM-DD'는 UTC 자정으로 읽혀서 UTC 요일이 그 날짜의 요일
    const dayColor = weekday === 0 ? 'error.main' : weekday === 6 ? 'primary.light' : 'text.primary'
    return <ButtonBase
        onClick={() => onSelect(date)}
        aria-label={`${formatDay(date)}${info ? `, ${info.totalPagesRead}쪽` : ''}`}
        sx={{
            width: '100%', minWidth: 0,
            height: { xs: 56, sm: 104 }, p: 0.5, borderRadius: 1, flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start',
            border: 2, borderColor: date === today ? 'secondary.main' : 'transparent',
            bgcolor: selected ? 'action.selected' : 'transparent',
            '&:hover': { bgcolor: selected ? 'action.selected' : 'action.hover' },
        }}
    >
        <Typography sx={{ fontSize: 13, fontWeight: 700, color: dayColor, textAlign: 'left', lineHeight: 1.4 }}>{day}</Typography>
        {info && <>
            {/* 넓은 화면: 썸네일 (이미지가 없으면 첫 책 제목을 적은 색 칸) */}
            <Box sx={{ display: { xs: 'none', sm: 'block' }, flex: 1, minHeight: 0, my: 0.25, borderRadius: 0.5, overflow: 'hidden', bgcolor: 'primary.light' }}>
                {info.thumbnailUrl
                    ? <Box component="img" src={info.thumbnailUrl} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    : <Typography noWrap sx={{ color: '#fff', fontSize: 11, fontWeight: 700, px: 0.5, pt: 0.5, textAlign: 'left' }}>{info.books[0]?.title}</Typography>}
            </Box>
            {/* 좁은 화면: 점으로만 */}
            <Box sx={{ display: { xs: 'block', sm: 'none' }, width: 8, height: 8, borderRadius: '50%', bgcolor: 'secondary.main', mx: 'auto', mt: 0.5 }} />
            <Typography sx={{ display: { xs: 'none', sm: 'block' }, fontSize: 11, color: 'text.secondary', textAlign: 'left', lineHeight: 1.3 }}>
                {info.totalPagesRead}쪽{info.books.length > 1 ? ` · +${info.books.length - 1}권` : ''}
            </Typography>
        </>}
    </ButtonBase>
}

// - books: 내 서재 책 목록 (기록을 남길 책 고르기)
// - onOpenBook(userBookId): 기록의 책 제목을 누르면 그 책 상세로
// - onRecordChanged(message): 기록을 남기거나 고치거나 지운 뒤 (App이 알림을 띄우고 서재를 다시 불러옴)
function CalendarPage({ books, onOpenBook, onRecordChanged }) {
    const today = localToday()
    const [yearMonth, setYearMonth] = useState(today.slice(0, 7))
    const [selectedDate, setSelectedDate] = useState(today)
    const [monthly, setMonthly] = useState(null)
    const [monthlyError, setMonthlyError] = useState('')
    const [daily, setDaily] = useState([])
    const [dailyLoading, setDailyLoading] = useState(true)
    const [dailyError, setDailyError] = useState('')
    const [editor, setEditor] = useState(null) // 열려 있는 기록 Dialog: { record } (record가 null이면 새로 추가)
    const [deleteTarget, setDeleteTarget] = useState(null) // 지울지 묻고 있는 기록
    const [reloadKey, setReloadKey] = useState(0) // 기록을 바꾼 뒤 1씩 올려서 달력과 목록을 다시 불러옴

    // 달이 바뀌면 월별 캘린더 불러오기
    useEffect(() => {
        let active = true // 달을 또 바꾼 뒤 늦게 온 응답은 무시
        async function load() {
            setMonthly(null)
            setMonthlyError('')
            try {
                const data = await getMonthlyCalendar(yearMonth)
                if (active) setMonthly(data)
            } catch {
                if (active) setMonthlyError('캘린더를 불러오지 못했습니다. 서버 연결을 확인해 주세요.')
            }
        }
        load()
        return () => { active = false }
    }, [yearMonth, reloadKey])

    // 고른 날이 바뀌면 그날 기록 불러오기
    useEffect(() => {
        let active = true
        async function load() {
            setDailyLoading(true)
            setDailyError('')
            try {
                const data = await getDailyCalendar(selectedDate)
                if (active) setDaily(data)
            } catch {
                if (active) setDailyError('기록을 불러오지 못했습니다.')
            } finally {
                if (active) setDailyLoading(false)
            }
        }
        load()
        return () => { active = false }
    }, [selectedDate, reloadKey])

    // 달 이동: 이번 달로 돌아오면 오늘을, 다른 달이면 그달 1일을 고름
    function moveMonth(next) {
        setYearMonth(next)
        setSelectedDate(next === today.slice(0, 7) ? today : `${next}-01`)
    }


    // 기록 저장: 새로 추가 (명세 7.1) 또는 고치기 (명세 7.6)
    // 실패하면 에러를 그대로 던져서 Dialog가 문구를 보여 줌
    async function handleSubmitRecord(values) {
        const { userBookId, readingDate, pagesRead, readingMinutes, memo } = values
        if (editor.record) {
            await updateCalendar(editor.record.calendarId, { readingDate, pagesRead, readingMinutes, memo })
        } else {
            await createCalendar(userBookId, { readingDate, pagesRead, readingMinutes, memo: memo || null })
        }
        const message = editor.record ? '기록을 고쳤습니다.' : '기록을 남겼습니다.'
        setEditor(null)
        // 저장한 날짜로 이동해서 바로 보이게
        setYearMonth(readingDate.slice(0, 7))
        setSelectedDate(readingDate)
        setReloadKey((key) => key + 1)
        onRecordChanged(message)
    }

    // 기록 삭제 (명세 7.7)
    async function handleDelete() {
        const target = deleteTarget
        setDeleteTarget(null)
        try {
            await deleteCalendar(target.calendarId)
            setReloadKey((key) => key + 1)
            onRecordChanged('기록을 삭제했습니다.')
        } catch (error) {
            onRecordChanged(error.message || '삭제에 실패했습니다. 서버 연결을 확인해 주세요.')
        }
    }

    const [year, month] = yearMonth.split('-').map(Number)
    const dayInfo = new Map((monthly?.days ?? []).map((day) => [day.date, day]))
    const summary = monthly?.summary

    return <Box sx={{ maxWidth: 900, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Paper sx={{ p: { xs: 1.5, sm: 3 } }}>
            {/* 월 이동 + 이번 달 요약 */}
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2 }}>
                <IconButton onClick={() => moveMonth(shiftMonth(yearMonth, -1))} aria-label="이전 달"><ChevronLeftIcon /></IconButton>
                <Typography variant="h5" component="h1" sx={{ minWidth: 140, textAlign: 'center' }}>{year}년 {month}월</Typography>
                <IconButton onClick={() => moveMonth(shiftMonth(yearMonth, 1))} aria-label="다음 달"><ChevronRightIcon /></IconButton>
                {yearMonth !== today.slice(0, 7) && <Button size="small" onClick={() => moveMonth(today.slice(0, 7))}>이번 달</Button>}
                <Box sx={{ flexGrow: 1 }} />
                {summary && <Typography variant="body2" color="text.secondary">
                    읽은 날 <b>{summary.readingDays}</b>일 · <b>{summary.totalPagesRead}</b>쪽 · {formatMinutes(summary.totalReadingMinutes)}
                </Typography>}
            </Box>

            {monthlyError && <Alert severity="error" sx={{ mb: 2 }}>{monthlyError}</Alert>}

            {/* 요일 + 달력 (불러오는 동안은 흐리게) */}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 0.5, opacity: monthly ? 1 : 0.5, transition: 'opacity .2s' }}>
                {WEEKDAYS.map((weekday, index) => <Typography
                    key={weekday} variant="caption"
                    sx={{ textAlign: 'center', fontWeight: 700, color: index === 0 ? 'error.main' : index === 6 ? 'primary.light' : 'text.secondary' }}
                >{weekday}</Typography>)}
                {buildCells(yearMonth).map((date, index) => date
                    ? <DayCell key={date} date={date} info={dayInfo.get(date)} today={today} selected={date === selectedDate} onSelect={setSelectedDate} />
                    : <Box key={`empty-${index}`} />)}
            </Box>
        </Paper>

        {/* 고른 날의 기록 */}
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>{formatDay(selectedDate)}</Typography>
                <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => setEditor({ record: null })}>기록 추가</Button>
            </Box>
            {dailyLoading
                ? <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={28} /></Box>
                : dailyError
                    ? <Alert severity="error">{dailyError}</Alert>
                    : daily.length === 0
                        ? <Typography color="text.secondary" sx={{ py: 2 }}>이날은 기록이 없어요.</Typography>
                        : <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                            {daily.map((record) => <Paper key={record.calendarId} variant="outlined" sx={{ p: 2 }}>
                                <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1.5 }}>
                                    <ButtonBase onClick={() => onOpenBook(record.userBookId)} sx={{ fontWeight: 700, fontSize: 16, '&:hover': { textDecoration: 'underline' } }}>
                                        {record.title}
                                    </ButtonBase>
                                    <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
                                        {record.pagesRead}쪽{record.readingMinutes ? ` · ${formatMinutes(record.readingMinutes)}` : ''}
                                    </Typography>
                                    <Box sx={{ alignSelf: 'center' }}>
                                        <IconButton size="small" aria-label="기록 고치기" onClick={() => setEditor({ record })}><EditIcon fontSize="small" /></IconButton>
                                        <IconButton size="small" aria-label="기록 삭제" onClick={() => setDeleteTarget(record)}><DeleteIcon fontSize="small" /></IconButton>
                                    </Box>
                                </Box>
                                {record.memo && <Typography sx={{ mt: 1, whiteSpace: 'pre-wrap', color: 'text.secondary' }}>{record.memo}</Typography>}
                            </Paper>)}
                        </Box>}
        </Box>

        {/* 기록 추가, 고치기 (열 때마다 새로 만들어서 입력칸이 처음 값으로 시작) */}
        {editor && <CalendarRecordDialog
            record={editor.record}
            defaultDate={selectedDate}
            books={books}
            onSubmit={handleSubmitRecord}
            onClose={() => setEditor(null)}
        />}

        {/* 삭제 확인 */}
        <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)}>
            <DialogTitle>기록을 삭제할까요?</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {deleteTarget && `「${deleteTarget.title}」 ${formatDay(deleteTarget.readingDate)} 기록을 삭제합니다. 되돌릴 수 없어요.`}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setDeleteTarget(null)}>취소</Button>
                <Button color="error" variant="contained" onClick={handleDelete}>삭제</Button>
            </DialogActions>
        </Dialog>
    </Box>
}

export default CalendarPage