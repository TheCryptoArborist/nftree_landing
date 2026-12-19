// Stable React ref. Only align on entering the match, never after each play.
export function alignBoard(options) {
  if (!options || !window.matchMedia('(min-width: 1024px)').matches) return;
  requestAnimationFrame(() => {
    if (!options.isConnected) return;
    const board = options.closest('.gb-battle-hud-center');
    const hand = options.querySelector('.gb-move-card-grid') || options;
    if (!board || (hand.getBoundingClientRect().bottom <= innerHeight &&
        board.getBoundingClientRect().top >= 0)) return;
    const fits = hand.getBoundingClientRect().bottom - board.getBoundingClientRect().top <= innerHeight - 10;
    (fits ? board : options).scrollIntoView({block:'start',behavior:'instant'});
  });
}
