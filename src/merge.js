import {unpack, pack} from './codec.js';

// Work on new maps of immutable strings. Coach settings, records, roster, staff,
// recruits and facilities stay with each coach. No input bytes are changed.
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function integer(value, label, min = 0, max = 100000) {
  const n = Number(value);
  check(value !== null && value !== '' && Number.isSafeInteger(n) && n >= min && n <= max,
    'Invalid ' + label + ' in the exported save.');
  return n;
}

function header(doc) {
  const {meta, fields: f} = doc;
  check(meta && f && f.co_mode === '1' && f.rb_coach_side === 'college',
    'Both saves must be College Coach Mode exports.');
  const count = integer(f.teamlist, 'team list size', 2, 2000);
  const id = integer(f.myteam_id, 'school ID', 0, count - 1);
  const year = integer(f.year, 'season', 1);
  const week = integer(f.week, 'week', 0, 100);
  const last = integer(f.last_week_regular, 'regular season length', 1, 50);
  check(year === +meta.year && week === +meta.week && id === +meta.teamId,
    'This export’s header and save slot disagree. Export the slot again.');
  check(f.rbc27_schedule_seed && f.schedule && f['teamlist_' + id],
    'The team or schedule is missing from this export.');
  check(week <= last + 1, 'Postseason games cannot be merged. Keep the last synced pair.');
  return {id, count, year, week, last};
}

function keyOf(game) {
  return [+game.week, +game.away_team, +game.home_team, game.cid, game.mid].join('/');
}

function includes(game, id) {
  return +game.home_team === id || +game.away_team === id;
}

function played(game) {
  return +game.home_score >= 0 && +game.away_score >= 0;
}

function schedule(doc, context) {
  const f = doc.fields, {count, year, last} = context;
  const length = integer(f.schedule, 'schedule length', 1, 30000);
  const meetings = new Set(), rows = [], byKey = new Map();
  let latest = -1, postseason = false;
  const fixed = [], conferenceSeeds = [];
  for (let i = 0; i < length; i++) {
    const field = 'schedule_' + i;
    check(f[field], 'Incomplete schedule. Export a complete save from the game.');
    const game = unpack(f[field]);
    const w = integer(game.week, 'fixture week', 0, 100);
    check(+game.year === year, 'The schedule is from another season.');
    // Postseason bracket placeholders can repeat, and remain host-owned.
    if (w > last) {
      // The annual Army–Navy game is hardwired before either coach plays.
      if (game.cat === 'an' && game.home_src === 'tm:teams:' + game.home_team &&
          game.away_src === 'tm:teams:' + game.away_team && !played(game)) fixed.push({game, field});
      // One conference final can be seeded as early as Week 13. Its CPU
      // participants belong to the host schedule. Never replace either
      // coach’s own championship assignment or an already played contest.
      else if (game.cat === 'cc' && +game.home_score === -1 && +game.away_score === -1) {
        const home=integer(game.home_team,'championship home school',-1,count-1);
        const away=integer(game.away_team,'championship away school',-1,count-1);
        check(!includes(game,context.id) && (home < 0 || home !== away),
          'A coach’s postseason bracket is already seeded. Keep both original exports.');
        conferenceSeeds.push({field,game});
      }
      else if (+game.home_team >= 0 || +game.away_team >= 0 || +game.home_score >= 0 || +game.away_score >= 0) postseason = true;
      continue;
    }
    const home = integer(game.home_team, 'home school', 0, count - 1);
    const away = integer(game.away_team, 'away school', 0, count - 1);
    for (const id of [home, away]) {
      const key = w + ':' + id;
      check(!meetings.has(key), 'A school appears twice in Week ' + w + '. Check the schedule.');
      meetings.add(key);
    }
    const h = integer(game.home_score, 'home score', -1, 999);
    const a = integer(game.away_score, 'away score', -1, 999);
    check((h < 0) === (a < 0), 'Incomplete score in Week ' + w + '.');
    if (h >= 0) latest = Math.max(latest, w);
    const row = {game, field};
    rows.push(row);
    byKey.set(keyOf(game), row);
  }
  check(rows.length > 0, 'No regular-season games found.');
  check(!postseason && !+f.playoffs, 'The postseason bracket is already seeded. Keep your original exports.');
  return {rows, byKey, latest, fixed, conferenceSeeds};
}

function fixtureResult(game, id) {
  if (!played(game)) return 'unplayed';
  const margin = (+game.home_score - +game.away_score) * (+game.home_team === id ? 1 : -1);
  return margin > 0 ? 'win' : margin < 0 ? 'loss' : 'tie';
}

function writeFixtures(doc, rows) {
  const f = doc.fields, id = +f.myteam_id;
  const games = rows.map(r => r.game).filter(g => includes(g, id)).sort((x,y) => +x.week - +y.week);
  check(games.length > 0, 'This school has no games on the league schedule.');
  const history = new Map();
  const n = integer(f.fixturelist, 'fixture count', 0, 100);
  for (let i = 0; i < n; ++i) {
    const fixture = unpack(f['fixture_' + i]);
    check(+fixture.week <= +f.last_week_regular || fixture.cat === 'an', 'A postseason game has already been assigned.');
    history.set(keyOf(fixture), fixture);
  }
  const fixtures = games.map(game => pack({
    ...history.get(keyOf(game)),
    week: game.week, away_team: game.away_team, home_team: game.home_team,
    away_score: game.away_score, home_score: game.home_score,
    human_win: fixtureResult(game, id), cid: game.cid, mid: game.mid, cat: game.cat
  }));
  for (const key of Object.keys(f)) if (/^fixture_\d+$/.test(key) && +key.slice(8) >= fixtures.length) delete f[key];
  f.fixturelist = String(fixtures.length);
  fixtures.forEach((raw, i) => { f['fixture_' + i] = raw; });
  return doc;
}

// Validate the fresh host schedule and assign fixtures to the new coach.
export function rebuildFixtures(doc) {
  const ctx = header(doc);
  const board = schedule(doc, ctx);
  return writeFixtures(doc, [...board.rows, ...board.fixed]);
}
