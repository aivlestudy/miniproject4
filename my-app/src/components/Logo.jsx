// RE: VIEW 로고 (public/logo.png, 고양이 + 책). size는 높이(px), 폭은 비율대로
function Logo({ size = 28 }) {
  return <img src="/logo.png" alt="" aria-hidden="true" height={size} style={{ display: 'block', width: 'auto' }} />
}

export default Logo
