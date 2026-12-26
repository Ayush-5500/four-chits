// The rules, with no screen or network code, so test.js can run them.
const Game = {
  shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  },

  // One word per line; blank lines and repeats (ignoring case) are dropped.
  parseWords(text) {
    const seen = new Map();
    for (const line of text.split('\n')) {
      const w = line.trim().slice(0, 18);
      if (w && !seen.has(w.toLowerCase())) seen.set(w.toLowerCase(), w);
    }
    return [...seen.values()];
  },

  fourSame(hand) {
    return hand.map(c => c.w).find((w, _, all) => all.filter(x => x === w).length === 4) || null;
  },

  // n players: n words, 4 chits of each, 4 chits per hand. Redeals if someone would win before playing.
  deal(words, n) {
    const chits = Game.shuffle(words).slice(0, n).flatMap(w => [w, w, w, w]);
    let hands;
    do {
      const mixed = Game.shuffle(chits).map((w, id) => ({ id, w }));
      hands = Array.from({ length: n }, (_, i) => mixed.slice(i * 4, i * 4 + 4));
    } while (hands.some(Game.fourSame));
    return { hands, turn: Math.floor(Math.random() * n), step: 0, win: null };
  },

  // The player whose turn it is gives one chit to the next seat. Returns false if not allowed.
  pass(g, seat, chitId) {
    const at = g.hands[seat]?.findIndex(c => c.id === chitId) ?? -1;
    if (g.win || seat !== g.turn || at < 0) return false;
    const [chit] = g.hands[seat].splice(at, 1);
    g.turn = (seat + 1) % g.hands.length;
    g.hands[g.turn].push(chit);
    g.step++;
    const word = Game.fourSame(g.hands[g.turn]);
    if (word) g.win = { seat: g.turn, word };
    return true;
  },

  // The chit with the fewest partners in the hand.
  leastUseful(hand) {
    const count = c => hand.filter(x => x.w === c.w).length;
    return Game.shuffle(hand).sort((a, b) => count(a) - count(b))[0];
  },
};
if (typeof module !== 'undefined') module.exports = Game;
