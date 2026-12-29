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
  launchDate: '2027-01-04',
};

// The web app config from the Firebase console. These values are not secret;
// firestore.rules does the protecting. Set this to null to run the site as a preview
// with made-up coworkers.
export const FIREBASE = {
  apiKey: 'AIzaSyCWJtNgTeraoiXeTllkuIGxjvLlTUCAsC0',
  authDomain: 'daily-riddle-e16db.firebaseapp.com',
  projectId: 'daily-riddle-e16db',
  storageBucket: 'daily-riddle-e16db.firebasestorage.app',
  messagingSenderId: '255271385427',
  appId: '1:255271385427:web:18bda7e90b3a048a9689a6',
};
