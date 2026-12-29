// The page talks to storage only through this interface, which has two
// versions: firebase.js, and local.js as a stand-in until FIREBASE is set in config.js.
//
// User    { uid, name }
// Attempt { date, startedAt, question, hintCount, hints: string[],
//           solved, ms, score, answer }      times in ms; the last three only once solved
//
// now()                      current time in ms, as the server sees it
// getSession()               { user: User|null, member: User|null }
// signIn()                   Google sign in, resolves to User
// signOut()
// join(code, name)           checks the invite code, resolves to User; throws BackendError('bad-code' or 'bad-name')
// getAttempt(date)           Attempt, or null if the player has not revealed that riddle
// start(date)                records the start time once, resolves to Attempt
// takeHint(date)             records the hint, then resolves to the updated Attempt
// guess(date, text)          { correct, attempt }; throws BackendError('too-soon') if rushed
// getAnswer(date)            { question, answer } for a past date, or null
// getDayBoard(date)          [{ uid, name, score, ms, hints }]  best first
// getAllTimeBoard()          [{ uid, name, total, solved }]          best first
//
// admin (Firebase only)      { isAdmin(), createInvites(count), importRiddles(list) }
//
// The backend owns the clock, the hint count and the score. The page only displays them.

import { FIREBASE } from '../config.js';

export class BackendError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function createBackend() {
  if (FIREBASE) return (await import('./firebase.js')).createBackend(FIREBASE);
  const { createLocalBackend } = await import('./local.js');
  const riddles = await (await fetch('data/riddles.json')).json();
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    /* blocked: the stand-in keeps state in memory */
  }
  return createLocalBackend({ riddles, storage });
}
