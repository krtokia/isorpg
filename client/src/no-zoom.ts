// 아이폰 사파리는 user-scalable=no 를 무시한다. 두 번 눌러 확대·두 손가락 확대를 막는다.
// CSS 의 touch-action: manipulation 이 기본이고, 이건 그걸 피해 가는 경우를 위한 보조다.
export function blockBrowserZoom(): void {
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (event) => event.preventDefault(), { passive: false })
  }
  let lastTouchEnd = 0
  document.addEventListener('touchend', (event) => {
    const now = performance.now()
    const quick = now - lastTouchEnd < 350
    lastTouchEnd = now
    if (!quick || event.touches.length > 0) return
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if (target.closest('input, textarea, select, [contenteditable]')) return
    // 확대를 막으면 브라우저가 click 도 안 보내므로 직접 보낸다(빠른 연타가 씹히지 않게).
    // 게임 화면(canvas)은 pointer 이벤트로 움직여서 click 이 필요 없다.
    event.preventDefault()
    if (!target.closest('#game')) target.click()
  }, { passive: false })
}
