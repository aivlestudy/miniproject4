import AppBar from '@mui/material/AppBar'
import Toolbar from '@mui/material/Toolbar'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import LoginIcon from '@mui/icons-material/Login'
import LogoutIcon from '@mui/icons-material/Logout'
import AutoStoriesIcon from '@mui/icons-material/AutoStories'
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth'
import Logo from './Logo'

// 상단 바
// - 서가가 아닌 화면: '홈' 버튼
// - 로그인 전: '로그인' 버튼 (로그인/회원가입 화면에서는 숨김)
// - 로그인 후: '캘린더', '내 책장'(지금 그 화면이면 눌린 표시) + '로그아웃' 버튼
function Header({ page, user, onNavigate, onCalendar, onMyShelf, onLogout }) {
  const onAuthPage = page === 'login' || page === 'signup'
  return <AppBar position="sticky" elevation={0} sx={{ bgcolor: 'background.paper', color: 'primary.main', borderBottom: 1, borderColor: 'divider' }}>
    <Toolbar sx={{ maxWidth: 1100, width: '100%', mx: 'auto' }}>
      <ButtonBase onClick={() => onNavigate('list')} sx={{ gap: 1.25, flexGrow: 1, justifyContent: 'flex-start', alignItems: 'center' }}>
        <Logo size={32} />
        <Typography variant="h6" component="span">RE: VIEW</Typography>
      </ButtonBase>
      {page !== 'list' && <Button startIcon={<ArrowBackIcon />} onClick={() => onNavigate('list')}>홈</Button>}
      {user
        ? <>
          <Button startIcon={<CalendarMonthIcon />} onClick={onCalendar} sx={{ ml: 1, bgcolor: page === 'calendar' ? 'action.selected' : undefined }}>캘린더</Button>
          <Button startIcon={<AutoStoriesIcon />} onClick={onMyShelf} sx={{ ml: 1, bgcolor: page === 'myshelf' ? 'action.selected' : undefined }}>내 책장</Button>
          <Button variant="outlined" startIcon={<LogoutIcon />} onClick={onLogout} sx={{ ml: 1 }}>로그아웃</Button>
        </>
        : !onAuthPage && <Button variant="contained" startIcon={<LoginIcon />} onClick={() => onNavigate('login')} sx={{ ml: 1 }}>로그인</Button>}
    </Toolbar>
  </AppBar>
}

export default Header
