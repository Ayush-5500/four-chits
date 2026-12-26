// Run: node test.js
const assert = require('assert');
const Game = require('./game.js');
const words = n => Array.from({ length: n }, (_, i) => 'w' + i);

assert.deepStrictEqual(Game.parseWords(' Car \n\ncar\nMango\r\n'), ['Car', 'Mango']);

for (const n of [2, 3, 10, 16]) {
  const turns = [];
  for (let k = 0; k < 400; k++) {
    const g = Game.deal(words(n + 5), n);
    const start = g.turn;
    const tally = () => {
      const t = {};
      g.hands.flat().forEach(c => (t[c.w] = (t[c.w] || 0) + 1));
      return Object.values(t);
    };
    assert(g.hands.every(h => h.length === 4 && !Game.fourSame(h)));
    while (!g.win && g.step < 5000) {
      const seat = g.turn, next = (seat + 1) % n;
      assert.equal(Game.pass(g, next, g.hands[next][0].id), false, 'out of turn');
      assert.equal(Game.pass(g, seat, -1), false, 'chit not held');
      const chit = Game.leastUseful(g.hands[seat]);
      assert(Game.pass(g, seat, chit.id));
      assert(g.hands[next].includes(chit), 'goes to the next seat');
      // Starter holds 3 until the lap ends; whoever has the turn holds 5.
      g.hands.forEach((h, i) => assert.equal(h.length,
        4 + (i === g.turn ? 1 : 0) - (i === start ? 1 : 0)));
    }
    assert(g.win, 'game ends');
    assert.equal(Game.pass(g, g.turn, g.hands[g.turn][0].id), false, 'no passes after a win');
    assert(tally().length === n && tally().every(c => c === 4));
    turns.push(g.step);
  }
  turns.sort((a, b) => a - b);
  console.log(`${n} players ok. passes to finish: typical ${turns[200]}, long ${turns[360]}`);
}
