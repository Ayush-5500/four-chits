// The main screen (a laptop) hosts: it runs the game and does not play. A public message relay links it to the phones.
// Topics: state (host -> all), hand/<player> (host -> one player), host ("1" or "0"), up (player -> host).
// Nothing relies on the relay storing messages (EMQX doesn't replay them): a phone says hello and the host answers.
// shortcut: anyone with the room link could read hands off the relay; encrypt them if strangers ever play.
const RELAYS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const WORDS = ['Car', 'Mango', 'Tiger', 'Cricket', 'Samosa', 'Train', 'Elephant', 'Chai', 'Rocket', 'Peacock',
  'Biryani', 'Kite', 'Football', 'Auto', 'Laddu', 'Guitar', 'Moon', 'Bicycle', 'Dosa', 'Lion', 'Bus', 'Banana',
  'Camera', 'Pani Puri'];
const MAX = 24;
const QOS = { qos: 1 };

const $ = id => document.getElementById(id);
const store = localStorage;
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 14);
const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

const me = store.getItem('chits-me') || newId();
store.setItem('chits-me', me);

const hash = location.hash.match(/^#([01])-([0-9a-f]{16})$/);
const room = hash && hash[2];
const base = `four-chits/${room}/`;
const hostKey = `chits-host-${room}`;

let host = room ? parse(store.getItem(hostKey)) : null;   // the full game, only on the main screen
let state = null, hand = null;                            // what this player can see
let client, online = false, hostOnline = true, moved = false;
let pending = null;                                       // message to the host, resent until it takes effect
let picked = null, buzzed = '';                           // which chit is lifted; last turn we buzzed for

const isHost = () => !!host;

// ---------- network ----------
function connect() {
  client?.end(true);
  online = false;
  const c = client = mqtt.connect(RELAYS[hash[1]], {
    protocolVersion: 5, keepalive: 15, connectTimeout: 10000, reconnectPeriod: 1500, queueQoSZero: false,
    will: isHost() ? { topic: base + 'host', payload: '0', qos: 1 } : undefined,
  });
  c.on('connect', () => {
    online = true;
    c.subscribe([base + 'host', ...(isHost() ? [base + 'up'] : [base + 'state', base + 'hand/' + me])], QOS, () => { if (!isHost()) hello(); });
    if (isHost()) { c.publish(base + 'host', '1', QOS); publish(); }
    if (pending) send(pending);
    render();
  });
  c.on('close', () => { if (c === client) { online = false; render(); } });
  c.on('error', () => {});
  c.on('message', (topic, bytes) => {
    if (c !== client) return;
    heard = Date.now();
    const text = bytes.toString();
    if (topic === base + 'host') {
      // An old connection of ours can announce "gone" after we are already back.
      if (isHost()) { if (text === '0') c.publish(base + 'host', '1', QOS); } else hostOnline = text !== '0';
    } else {
      const m = parse(text);
      if (!m) return;
      if (topic === base + 'up') return fromPlayer(m);
      if (topic === base + 'state') { hostOnline = true; if (!(state && m.v < state.v)) state = m; }
      if (topic === base + 'hand/' + me) hand = m;
      settle();
    }
    render();
  });
}

function send(m) {
  pending = m;
  if (online) client.publish(base + 'up', JSON.stringify(m), QOS);
}
const hello = () => client.publish(base + 'up', JSON.stringify({ t: 'hello', id: me }), QOS);
// A message can get lost, so ask again if our chits don't match the game or nothing has arrived lately.
let heard = 0;
const patience = 8000 + Math.random() * 6000;   // differs per phone: the first to ask refreshes everyone
function outOfDate() {
  if (!state || Date.now() - heard > patience) return true;
  const seat = state.phase === 'play' ? state.seats.findIndex(p => p.id === me) : -1;
  return seat >= 0 && (hand?.game !== state.game || hand.hand.length !== state.counts[seat]
    || (seat === state.turn && hand.step !== state.step));
}
setInterval(() => {
  if (!room || moved || !online) return;
  if (pending) send(pending);
  if (!isHost() && outOfDate()) hello();
}, 3000);

// Drop the pending message once the host's state shows it was handled.
function settle() {
  if (!pending || !state) return;
  const done = pending.t === 'join' ? state.players.some(p => p.id === me)
    : state.phase !== 'play' || state.game !== pending.game || state.step !== pending.step;
  if (done) pending = null;
}

// ---------- host ----------
function publicState() {
  const { v, phase, players, game, g, seats } = host;
  return { v, phase, players, game, seats, step: g?.step, turn: g?.turn, win: g?.win, counts: g?.hands.map(h => h.length) };
}
function sendHand(i) {
  const { g, seats, game } = host, id = seats[i].id;
  if (online) client.publish(`${base}hand/${id}`, JSON.stringify({ game, step: g.step, hand: g.hands[i] }), QOS);
}
const sendState = () => { if (online) client.publish(base + 'state', JSON.stringify(state), QOS); };
function publish(seats = host.seats?.keys() ?? []) {
  store.setItem(hostKey, JSON.stringify(host));
  state = publicState();
  for (const i of seats) sendHand(i);
  sendState();
}
function change(fn, seats) { fn(); host.v++; publish(seats); render(); }

function fromPlayer(m) {
  if (m.t === 'hello') {
    const seat = host.seats?.findIndex(p => p.id === m.id) ?? -1;
    if (seat >= 0) sendHand(seat);
    sendState();
  } else if (m.t === 'join') {
    if (!/^[0-9a-f]{16}$/.test(m.id) || !cleanName(m.name)) return;
    if (host.players.length >= MAX || host.players.some(p => p.id === m.id)) return sendState();
    let name = cleanName(m.name), n = 2;
    while (host.players.some(p => p.name.toLowerCase() === name.toLowerCase())) name = `${cleanName(m.name)} ${n++}`;
    change(() => host.players.push({ id: m.id, name }));
  } else if (m.t === 'pass' && host.phase === 'play' && m.game === host.game && m.step === host.g.step) {
    const seat = host.seats.findIndex(p => p.id === m.id);
    if (seat === host.g.turn) passChit(seat, m.chit);
  }
}
function passChit(seat, chit) {
  if (!Game.pass(host.g, seat, chit)) return;
  change(() => { if (host.g.win) host.phase = 'end'; }, [seat, host.g.turn]);
}
function startGame() {
  const words = Game.parseWords(host.words);
  if (host.players.length < 2 || words.length < host.players.length) return;
  change(() => {
    host.seats = host.players.map(p => ({ ...p }));
    host.g = Game.deal(words, host.seats.length);
    host.game = newId();
    host.phase = 'play';
  });
}

// ---------- screen ----------
function el(tag, text, props = {}) {
  const e = Object.assign(document.createElement(tag), props);
  if (text != null) e.textContent = text;
  return e;
}
function show(id) { for (const s of document.querySelectorAll('section')) s.hidden = s.id !== id; }
function message(text) { $('msg').textContent = text; $('usehere').hidden = !moved; show('s-msg'); }

function render() {
  if (moved) { $('net').hidden = true; return message('This room is open in another tab.'); }
  if (!room) { 
    $('intro').textContent = 'Open this on the laptop. It will show the circle and run the game while everyone plays on their phones.';
    $('namefield').hidden = true;
    $('go').textContent = 'Make a room';
    return show('s-home');
  }
  $('net').hidden = online && hostOnline;
  $('net').textContent = !online ? 'Connecting…' : "The main screen is offline. Open the game on the laptop again.";
  if (isHost()) return renderHost();
  if (!state) return message(online ? 'Looking for the room…' : 'Connecting…');
  if (!state.players.some(p => p.id === me)) {
    if (pending) return message(state.players.length >= MAX ? 'This room is full.' : 'Joining…');
    $('intro').textContent = 'Pick up 4 chits, pass one along the circle, and get 4 the same before anyone else.';
    $('go').textContent = 'Join the circle';
    return show('s-home');
  }
  if (state.phase === 'lobby') renderLobby(); else renderGame();
}

function renderLobby() {
  show('s-lobby');
  const { players } = state, at = players.findIndex(p => p.id === me);
  $('neighbour').textContent = players.length > 1
    ? `${players[(at + 1) % players.length].name} is on your right. You pass to them.` : 'Others are still joining.';
}

// ---------- main screen ----------
let drag = null, selected = null;

function swapSeats(a, b) {
  selected = null;
  change(() => {
    const p = host.players, i = p.findIndex(x => x.id === a), j = p.findIndex(x => x.id === b);
    [p[i], p[j]] = [p[j], p[i]];
  });
}

function renderHost() {
  document.body.classList.add('table');
  show('s-host');
  const lobby = state.phase === 'lobby', over = state.phase === 'end';
  if (!drag) renderCircle(lobby, over);

  $('setup').hidden = !lobby;
  $('again').hidden = $('lobby').hidden = !over;
  $('nudge').hidden = $('stop').hidden = lobby || over;
  if (!lobby) { $('nudge').textContent = `${state.seats[state.turn].name} is stuck? Pass one for them`; return; }

  $('link').textContent = location.href;
  const chosen = state.players.find(p => p.id === selected);
  $('remove').hidden = !chosen;
  $('remove').textContent = `Remove ${chosen?.name}`;
  if (document.activeElement !== $('words')) $('words').value = host.words;
  const n = state.players.length, short = n - Game.parseWords(host.words).length;
  $('start').disabled = n < 2 || short > 0;
  $('start').textContent = n < 2 ? 'Waiting for friends to join' : short > 0 ? `Add ${short} more word${short > 1 ? 's' : ''}`
    : `Start with ${n} players`;
}

// Seats run anticlockwise from the bottom: facing the centre, that is each person's right.
function renderCircle(lobby, over) {
  const people = lobby ? state.players : state.seats, n = people.length;
  const put = (e, turn, r) => {
    e.style.left = `${50 + r * Math.sin(turn * 2 * Math.PI)}%`;
    e.style.top = `${50 + r * Math.cos(turn * 2 * Math.PI)}%`;
    return e;
  };
  const seats = people.map((p, i) => {
    const b = put(el('button', lobby ? p.name : `${p.name} · ${state.counts[i]}`, { className: 'seat', disabled: !lobby }), i / n, 41);
    b.style.width = `${Math.min(19, 240 / n)}%`;
    b.dataset.id = p.id;
    if (!lobby) b.classList.toggle('now', i === (over ? state.win.seat : state.turn));
    else { b.ariaPressed = String(p.id === selected); dragging(b); }
    return b;
  });
  const arrows = n < 2 ? [] : people.map((_, i) => {
    const turn = (i + .5) / n, a = put(el('span', '→', { className: 'arrow', ariaHidden: 'true' }), turn, 31);
    a.style.rotate = `${-turn}turn`;
    return a;
  });
  const centre = el('div', null, { id: 'centre' });
  centre.append(el('span', !n ? 'Waiting for friends' : lobby ? `${n} player${n > 1 ? 's' : ''}` : over ? `${state.seats[state.win.seat].name} wins!`
    : `${state.seats[state.turn].name} is choosing`));
  if (over) centre.append(el('small', `Four chits of ${state.win.word}`));
  if (lobby && n) {
    const mini = el('div', null, { id: 'mini' });
    mini.append(...Array.from({ length: n * 4 }, () => el('i')));
    centre.append(mini, el('small', `${n * 4} chits`));
  }
  $('circleview').replaceChildren(centre, ...arrows, ...seats);
}

// Drag one name onto another to swap. Clicking one and then the other does the same.
function dragging(b) {
  const id = b.dataset.id;
  let dragged = false;
  b.onpointerdown = e => { if (e.button === 0) { drag = { x: e.clientX, y: e.clientY, over: null }; dragged = false; b.setPointerCapture(e.pointerId); } };
  b.onpointermove = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    dragged = true;
    b.classList.add('held');
    b.style.transform = `translate(${dx}px,${dy}px)`;
    drag.over?.classList.remove('target');
    drag.over = document.elementsFromPoint(e.clientX, e.clientY).find(x => x !== b && x.classList.contains('seat'));
    drag.over?.classList.add('target');
  };
  const drop = done => {
    const other = done && drag?.over?.dataset.id;
    drag = null;
    if (!dragged) return;
    if (other && host.players.some(p => p.id === other)) swapSeats(id, other); else render();
  };
  b.onpointerup = () => drop(true);
  b.onpointercancel = () => drop(false);
  b.onclick = () => {
    if (dragged) return;
    if (selected && selected !== id && host.players.some(p => p.id === selected)) return swapSeats(selected, id);
    selected = selected === id ? null : id;
    render();
    document.querySelector(`.seat[data-id="${id}"]`)?.focus();
  };
}

function renderGame() {
  show('s-game');
  const { seats, turn, win, counts } = state;
  const n = seats.length, seat = seats.findIndex(p => p.id === me), playing = seat >= 0, over = state.phase === 'end';
  const next = seats[(seat + 1) % n], name = seats[turn].name;
  const cards = playing && hand?.game === state.game ? hand.hand : [];
  const takenKey = 'chits-taken', taken = parse(store.getItem(takenKey)) || {};
  const nTaken = taken.game === state.game ? taken.n : 0;
  const picking = playing && !over && nTaken < 4;
  const myTurn = playing && !over && turn === seat && hand?.game === state.game && hand.step === state.step;

  $('status').textContent = over ? (win.seat === seat ? 'You win!' : `${seats[win.seat].name} wins!`)
    : picking ? `Pick up ${4 - nTaken} chit${nTaken === 3 ? '' : 's'}`
    : myTurn ? 'Your turn' : playing && turn === seat ? 'Getting your chit…' : `${name} is choosing`;
  $('sub').textContent = over ? `Four chits of ${win.word}`
    : !playing ? "This game has already started. You're in the next one."
    : picking ? (turn === seat ? 'You go first, so everyone is waiting for you.' : `${name} has the turn.`)
    : myTurn ? 'Tap the chit you don’t need.' : `You pass to ${next.name}, on your right.`;

  // Everyone's chits are already shuffled, so which folded one you tap makes no difference.
  $('pile').hidden = !picking;
  if (picking && $('pile').childElementCount !== n * 4 - nTaken) {
    $('pile').replaceChildren(...Array.from({ length: n * 4 - nTaken }, (_, i) => {
      const b = el('button', null, { onclick: () => {
        store.setItem(takenKey, JSON.stringify({ game: state.game, n: nTaken + 1 }));
        render();
      } });
      b.style.rotate = `${(i * 37) % 50 - 25}deg`;
      b.ariaLabel = 'Folded chit';
      return b;
    }));
  }

  const visible = over ? Array.from({ length: 4 }, (_, id) => ({ id, w: win.word })) : picking ? cards.slice(0, nTaken) : cards;
  if (!myTurn || picking || !visible.some(c => c.id === picked)) picked = null;
  $('hand').replaceChildren(...visible.map((c, i) => {
    const b = el('button', c.w, { className: 'chit', disabled: !myTurn || picking || !!pending,
      onclick: () => { picked = c.id; render(); $('hand').children[i].focus(); } });
    if (myTurn && !picking) b.ariaPressed = String(c.id === picked);
    if (myTurn && i === 4) b.append(el('small', 'new'));
    return b;
  }));

  const chosen = visible.find(c => c.id === picked);
  $('pass').hidden = !myTurn || picking;
  $('pass').disabled = !chosen || !!pending;
  $('pass').textContent = pending ? 'Passing…' : chosen ? `Pass ${chosen.w} to ${next?.name}` : 'Choose a chit to pass';
  $('pass').onclick = () => { send({ t: 'pass', id: me, game: state.game, step: state.step, chit: picked }); render(); };

  $('circle').replaceChildren(...seats.map((p, i) => el('li', `${p.name} · ${counts[i]}`, {
    className: `${i === seat ? 'me' : ''} ${i === turn && !over ? 'now' : ''}` })));

  const buzz = `${state.game}-${state.step}`;
  if (buzz !== buzzed && (myTurn || over)) { buzzed = buzz; navigator.vibrate?.(over ? [80, 60, 80] : 60); }
}

// ---------- buttons ----------
// mqtt.connectAsync never settles if the relay just closes the connection, so listen for that here.
const answers = url => new Promise(done => {
  const c = mqtt.connect(url, { protocolVersion: 5, connectTimeout: 8000, reconnectPeriod: 0 });
  const finish = ok => { done(ok); c.end(true); };
  c.on('connect', () => finish(true));
  c.on('close', () => finish(false));
  c.on('error', () => finish(false));
  setTimeout(finish, 9000, false);
});
$('nameform').onsubmit = async e => {
  e.preventDefault();
  if (room) {
    const name = cleanName($('name').value);
    if (!name) return $('name').focus();
    store.setItem('chits-name', name);
    send({ t: 'join', id: me, name });
    return render();
  }
  // Use the first relay that answers.
  $('go').disabled = true;
  $('go').textContent = 'Making the room…';
  for (const [i, url] of RELAYS.entries()) {
    if (!await answers(url)) continue;
    const code = newId();
    store.setItem(`chits-host-${code}`, JSON.stringify({ v: 1, phase: 'lobby', players: [],
      words: store.getItem('chits-words') || WORDS.join('\n') }));
    location.hash = `${i}-${code}`;
    return;
  }
  $('go').disabled = false;
  $('go').textContent = 'No connection. Try again';
};
$('share').onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); $('share').textContent = 'Link copied. Paste it in your group'; }
  catch { $('share').textContent = 'Copy the link below'; }
};
$('remove').onclick = () => { const id = selected; selected = null; change(() => { host.players = host.players.filter(p => p.id !== id); }); };
$('words').oninput = () => {
  host.words = $('words').value;
  store.setItem('chits-words', host.words);
  store.setItem(hostKey, JSON.stringify(host));
  render();
};
$('start').onclick = $('again').onclick = () => {
  startGame();
  // More people may have joined than there are words for.
  if (host.phase === 'end') toLobby();
};
const toLobby = () => change(() => { host.phase = 'lobby'; });
$('lobby').onclick = toLobby;
$('stop').onclick = () => { if (confirm('Stop this game and go back to the circle?')) toLobby(); };
$('nudge').onclick = () => {
  const { g } = host, name = host.seats[g.turn].name;
  if (confirm(`Pass a chit for ${name}? The game picks one they need least.`)) passChit(g.turn, Game.leastUseful(g.hands[g.turn]).id);
};
$('usehere').onclick = () => location.reload();
window.onhashchange = () => location.reload();
$('name').value = store.getItem('chits-name') || '';

// ---------- staying connected ----------
const wake = () => navigator.wakeLock?.request('screen').catch(() => {});
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!room || moved) return;
  wake();
  // A phone that slept can hold a dead connection that still looks open.
  if (Date.now() - hiddenAt > 5000) connect();
});
document.addEventListener('click', wake, { once: true });

if (room) {
  // Only the newest tab plays; two host tabs would each run their own game.
  const tabs = new BroadcastChannel('chits-' + room);
  tabs.postMessage('here');
  tabs.onmessage = () => { moved = true; pending = null; client.end(true); render(); };
  if (host) state = publicState();
  connect();
}
render();
