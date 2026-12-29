import { SCORING, GAME } from './config.js';
import { score } from './score.js';
import { dateAt, addDays, riddleNumber } from './day.js';
import { BackendError, createBackend } from './backend/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clockText = (ms) => {
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor(t / 60) % 60;
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const hintText = (n) => (n === 0 ? 'no hints' : n === 1 ? '1 hint' : `${n} hints`);

let backend;
let session = { user: null, member: null };
let today;
let attempt = null;
let period = 'day';
let busy = false;

const mood = (m) => ($('sphinx').dataset.mood = m);
const say = (text) => $('msg') && ($('msg').textContent = text);

/** Run one backend action at a time and show its error in the tablet. */
async function run(action) {
  if (busy) return;
  busy = true;
  try {
    await action();
  } catch (e) {
    if (e.code === 'closed') await refresh();
    if (e instanceof BackendError) say(e.message);
    else if (/popup-closed|cancelled-popup/.test(e.code)) say('');
    else {
      say(`Something went wrong. ${problem(e)}`);
      console.error(e);
    }
  } finally {
    busy = false;
  }
}

function drawPlay() {
  const t = $('tablet');
  const number = `Riddle ${riddleNumber(today)}`;
  const msg = '<p class="msg" id="msg" role="status"></p>';
  t.classList.remove('shake');

  if (!session.user) {
    mood('asleep');
    t.innerHTML = `<h2>One riddle a day. Fastest mind wins.</h2>
      <p>Everyone gets the same riddle. Solve it quickly, with as few hints as you can, and climb the leaderboard.</p>
      <div class="acts"><button class="main" id="sign-in" type="button">Sign in with Google</button></div>${backend.preview ? '<p>In this preview the button is simulated and no Google account is used.</p>' : ''}${msg}`;
    $('sign-in').onclick = () => run(async () => {
      await backend.signIn();
      await refresh();
      $('code')?.focus();
    });
    return;
  }

  if (!session.member) {
    mood('asleep');
    t.innerHTML = `<h2>Got an invite?</h2>
      <form id="join">
        <label>Invite code<input id="code" required autocomplete="off" autocapitalize="characters" maxlength="24"></label>
        <label>Name on the leaderboard<input id="nick" required autocomplete="nickname" maxlength="20" value="${esc(session.user.name)}"></label>
        <button class="main">Join the game</button>
      </form>${backend.preview ? `<p>For this preview the code is <b>${esc(backend.preview.code)}</b>.</p>` : `<p class="id">Your player ID is ${esc(session.user.uid)}</p>`}${msg}`;
    $('join').onsubmit = (e) => {
      e.preventDefault();
      const nick = $('nick').value.trim();
      if (!nick) return say('Enter a name for the leaderboard.');
      run(async () => {
        await backend.join($('code').value, nick);
        await refresh();
      });
    };
    return;
  }

  if (today < GAME.launchDate) {
    mood('asleep');
    const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(Date.parse(GAME.launchDate));
    t.innerHTML = `<h2>You're in, ${esc(session.member.name)}.</h2>
      <p>The first riddle arrives on ${day} at midnight, ${esc(zoneName())}.</p>${msg}`;
    return;
  }

  if (!attempt) {
    mood('asleep');
    t.innerHTML = `<p class="top">${number}</p><h2>Ready when you are, ${esc(session.member.name)}.</h2>
      <p>The clock starts when you reveal the riddle. It keeps running if you close the page.</p>
      <div class="acts"><button class="main" id="reveal" type="button">Reveal the riddle</button></div>${msg}`;
    $('reveal').onclick = () => run(async () => {
      attempt = await backend.start(today);
      drawPlay();
      $('guess').focus({ preventScroll: true });
    });
    return;
  }

  if (attempt.solved) {
    mood('glad');
    const summary = `${clockText(attempt.ms)}, ${hintText(attempt.hints.length)}`;
    t.innerHTML = `<p class="top">${number} solved</p>
      <p class="result">${attempt.score} <small>points</small></p>
      <p><b>${esc(attempt.answer)}</b> is right. You took ${summary}.</p>
      <p class="question">${esc(attempt.question)}</p>
      <div class="acts"><button class="quiet" id="copy" type="button">Copy my result</button></div>
      <p>The next riddle arrives at midnight, ${esc(zoneName())}.</p>${msg}`;
    $('copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(`Daily riddle ${riddleNumber(today)}: ${attempt.score} points (${summary})`);
        $('copy').textContent = 'Copied';
      } catch {
        say('Your browser did not allow copying.');
      }
    };
    return;
  }

  mood('asking');
  const used = attempt.hints.length;
  const left = attempt.hintCount - used;
  const keep = SCORING.hintKeepPercent;
  const cost = keep[used] - (keep[used + 1] ?? 0);
  const typed = $('guess')?.value ?? '';
  t.innerHTML = `<p class="top"><span>${number}</span><span id="timer" role="timer" aria-live="off"></span></p>
    <p class="question">${esc(attempt.question)}</p>
    ${used ? `<ol class="hints">${attempt.hints.map((h, i) => `<li><b>Hint ${i + 1}</b>${esc(h)}</li>`).join('')}</ol>` : ''}
    <form id="answer" class="answer">
      <label>Your answer<input id="guess" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" maxlength="60"></label>
      <button class="main">Guess</button>
    </form>${msg}
    <div class="acts">${left
      ? `<button class="quiet" id="hint" type="button">Take hint ${used + 1} of ${attempt.hintCount} (costs ${cost}% of the bonus)</button>`
      : '<p>No hints left. Take your time, a solve always scores.</p>'}</div>`;
  $('guess').value = typed;
  tick();
  $('guess').oninput = () => ($('sphinx').dataset.look = 'down');
  $('guess').onblur = () => delete $('sphinx').dataset.look;
  $('answer').onsubmit = (e) => {
    e.preventDefault();
    const text = $('guess').value.trim();
    if (!text) return say('Type an answer first.');
    run(async () => {
      say('Checking…');
      const r = await backend.guess(today, text);
      attempt = r.attempt;
      if (r.correct) {
        document.activeElement?.blur();
        drawPlay();
        await drawBoard();
        return;
      }
      say(`Not “${text}”. Try again.`);
      t.classList.remove('shake');
      void t.offsetWidth;
      t.classList.add('shake');
      $('guess').select();
    });
  };
  if (left) $('hint').onclick = () => run(async () => {
    attempt = await backend.takeHint(today);
    drawPlay();
  });
}

function zoneName() {
  return new Intl.DateTimeFormat('en-US', { timeZone: GAME.timeZone, timeZoneName: 'longGeneric' })
    .formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value;
}

async function drawBoard() {
  try {
    await loadBoard();
  } catch (e) {
    console.error(e);
    $('rows').innerHTML = '';
    $('board-note').textContent = `The leaderboard could not load. ${problem(e)}`;
  }
}

/** What to tell people when the database refuses something. */
function problem(e) {
  if (e.code === 'permission-denied') return 'The database refused access. Its rules may not be published yet.';
  if (e.code === 'failed-precondition') return `The database is missing an index. ${e.message}`;
  return 'Check your connection and reload the page.';
}

async function loadBoard() {
  if (!session.member) {
    $('rows').innerHTML = '';
    $('board-note').textContent = 'Sign in and join to see how everyone is doing.';
    return;
  }
  const wanted = period;
  $('tab-day').setAttribute('aria-pressed', wanted === 'day');
  $('tab-all').setAttribute('aria-pressed', wanted === 'all');
  const rows = wanted === 'day' ? await backend.getDayBoard(today) : await backend.getAllTimeBoard();
  if (wanted !== period) return;
  $('rows').innerHTML = rows.map((r, i) => `<li${r.uid === session.member?.uid ? ' class="me"' : ''}>
    <span class="rank">${i + 1}</span>
    <span class="name">${esc(r.name)}<small>${wanted === 'day'
      ? `${clockText(r.ms)}, ${hintText(r.hints)}`
      : `${r.solved} solved, ${Math.round(r.total / r.solved)} on average`}</small></span>
    <span class="pts">${(wanted === 'day' ? r.score : r.total).toLocaleString('en-US')}</span></li>`).join('');
  $('board-note').textContent = rows.length
    ? (wanted === 'day' ? 'Best score first. Ties go to the faster solve.' : 'Every solved riddle adds to your total.')
    : today < GAME.launchDate ? 'Scores will show up here once the first riddle opens.' : 'Nobody has solved it yet. Be the first.';
}

function drawScoring() {
  const s = SCORING;
  const max = s.solvePoints + s.bonusPoints;
  $('rule').textContent = `Solving always earns ${s.solvePoints} points. Up to ${s.bonusPoints} more come from speed, and half of that is gone after ${s.halfTimeSeconds / 60} minutes. Hints leave you with ${s.hintKeepPercent.slice(1, -1).map((p) => `${p}%`).join(', ')} and then ${s.hintKeepPercent.at(-1)}% of that bonus. Wrong guesses cost only time.`;
  $('examples').innerHTML = [[30, 0], [120, 0], [120, 1], [30, 2], [600, 0], [600, 3]].map(([t, h]) => {
    const p = score(t * 1000, h);
    const time = t < 60 ? `${t} seconds` : `${t / 60} minutes`;
    return `<li><span>${time}, ${hintText(h)}</span><span class="bar"><i style="width:${(p / max) * 82}%"></i><b>${p}</b></span></li>`;
  }).join('');
}

function tick() {
  if (attempt && !attempt.solved && $('timer')) $('timer').textContent = clockText(Math.max(0, backend.now() - attempt.startedAt));
  if (today && today !== dateAt(backend.now()) && !busy) run(refresh);
}

async function refresh() {
  today = dateAt(backend.now());
  session = await backend.getSession();
  attempt = session.member ? await backend.getAttempt(today) : null;
  $('who').innerHTML = session.member ? `${esc(session.member.name)}<button class="text" id="out" type="button">Sign out</button>` : '';
  if (session.member) $('out').onclick = () => run(async () => {
    await backend.signOut();
    await refresh();
  });
  drawPlay();
  const y = session.member && (await backend.getAnswer(addDays(today, -1)));
  $('yesterday').hidden = !y;
  if (y) $('yesterday').textContent = `Yesterday's answer: ${y.answer}`;
  await drawBoard();
  $('admin').hidden = !(session.user && backend.admin && (await backend.admin.isAdmin()));
}

/** The organiser's tools. Riddles are never shown, so the organiser can play too. */
function wireAdmin() {
  const tell = (text) => ($('admin-msg').textContent = text);
  const act = (form, working, action) => {
    $(form).onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter ?? $(form).querySelector('button');
      button.disabled = true;
      tell(working);
      try {
        tell(await action());
      } catch (err) {
        console.error(err);
        tell(err instanceof SyntaxError ? 'That file is not a riddle file.' : 'That did not work. Please try again.');
      } finally {
        button.disabled = false;
      }
    };
  };
  const started = GAME.launchDate < today;
  $('launch-note').textContent = `Riddle 1 runs on ${GAME.launchDate}${started ? ', which has passed. Change launchDate in js/config.js before loading riddles for a new start' : ''}.`;
  act('invite-form', 'Creating codes…', async () => {
    const codes = await backend.admin.createInvites(Number($('invite-count').value));
    $('codes').value = codes.join('\n');
    $('codes').hidden = false;
    return 'Copy these now. Each code lets one person in and lasts 30 days.';
  });
  act('riddle-form', 'Loading riddles…', async () => {
    const list = JSON.parse(await $('riddle-file').files[0].text());
    if (!Array.isArray(list) || !list.every((r) => r.day >= 1 && r.question && r.answer && r.hints?.length)) {
      throw new SyntaxError('not a riddle file');
    }
    const saved = await backend.admin.importRiddles(list);
    return `${saved} of ${list.length} riddles saved. Days that have already opened are left as they were.`;
  });
}

async function boot() {
  $('stripes').innerHTML = Array.from({ length: 9 }, (_, i) => {
    const y = 30 + i * 22;
    return `<path d="M180 ${y - 22}L40 ${y + 20}M180 ${y - 22}L320 ${y + 20}"/>`;
  }).join('');
  mood('asleep');
  drawScoring();
  backend = await createBackend();
  if (backend.preview) {
    $('preview').hidden = false;
    for (const [id, act] of [['next-day', 'nextDay'], ['reset', 'reset']]) {
      $(id).onclick = () => run(async () => {
        backend.preview[act]();
        await refresh();
        scrollTo({ top: 0 });
      });
    }
  }
  for (const [id, p] of [['tab-day', 'day'], ['tab-all', 'all']]) {
    $(id).onclick = () => {
      period = p;
      drawBoard();
    };
  }
  await refresh();
  if (backend.admin) wireAdmin();
  setInterval(tick, 500);
}

boot().catch((e) => {
  console.error(e);
  $('tablet').innerHTML = `<h2>The riddle could not load.</h2><p>${esc(problem(e))}</p>`;
});
