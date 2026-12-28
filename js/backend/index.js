// The page talks to storage only through this interface, so the local stand-in
// can be swapped for Firebase by changing the import at the bottom.
//
// User    { uid, name }
// Attempt { date, startedAt, question, hintCount, hints: string[],
//           solved, ms, score, answer }      times in ms; the last three only once solved
//
// now()                      current time in ms, as the server sees it
// getSession()               { user: User|null, member: User|null }
// signIn()                   Google sign in, resolves to User
// signOut()
// join(code, name)           checks the invite code, resolves to User; throws BackendError('bad-code')
// getAttempt(date)           Attempt, or null if the player has not revealed that riddle
// start(date)                records the start time once, resolves to Attempt
// takeHint(date)             records the hint, then resolves to the updated Attempt
// guess(date, text)          { correct, attempt }; throws BackendError('too-soon') if rushed
// getAnswer(date)            { question, answer } for a past date, or null
// getDayBoard(date)          [{ uid, name, score, ms, hints }]  best first
// getAllTimeBoard()          [{ uid, name, total, solved }]          best first
//
// The backend owns the clock, the hint count and the score. The page only displays them.

export class BackendError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export { createLocalBackend as createBackend } from './local.js';
