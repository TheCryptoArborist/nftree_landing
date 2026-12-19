// Stable React ref. Only align on entering the match, never after each play.
export function alignBoard(options) {
  if (!options || !window.matchMedia('(min-width: 1024px)').matches) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!options.isConnected) return;
    const board = options.closest('.gb-battle-hud-center');
    const turn = options.querySelector('.gb-turn-command') || options;
    const hand = options.querySelector('.gb-move-card-grid') || turn;
    // Leave space for the opponent summary and a locked-card notice after turn one.
    const bottom = hand.getBoundingClientRect().bottom + 130;
    if (!board || (bottom <= innerHeight &&
        board.getBoundingClientRect().top >= 0)) return;
    const fits = bottom - board.getBoundingClientRect().top <= innerHeight - 10;
    (fits ? board : turn).scrollIntoView({block:'start',behavior:'instant'});
  }));
}
