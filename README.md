# Daily riddle

A static site: one riddle a day, a timer, three hints, a weighted score and leaderboards.

- `npm start` serves it at http://localhost:8080, `npm test` runs the tests.
- `js/config.js` holds the scoring weights, the time zone and the launch date.
- `js/backend/index.js` describes the storage interface. `local.js` is a stand-in that keeps
  everything in the browser with made-up coworkers. The Firebase version will replace it.
- `data/riddles.json` holds sample riddles only. Keep real riddles and answers out of this
  repository, because anyone who can read it could look up future answers.
