// Every setting you might want to tune lives here.

export const SCORING = {
  solvePoints: 100, // everyone who solves gets at least this
  bonusPoints: 900, // the rest is earned by being quick and using few hints
  halfTimeSeconds: 300, // after this long, half of the time bonus is gone
  hintKeepPercent: [100, 75, 50, 25], // percent of the bonus kept after 0, 1, 2, 3 hints
};

export const GAME = {
  // One time zone for everybody, so the riddle changes at the same moment for all.
  timeZone: 'America/New_York',
  // The day riddle number 1 runs. Set this before loading the riddles.
  launchDate: '2026-12-21',
};

// Paste the web app config from the Firebase console here to go live. These values are
// not secret; firestore.rules does the protecting. While this is null the site runs as a
// preview with made-up coworkers.
export const FIREBASE = null;
