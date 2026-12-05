// The booking rules. These are plain functions with no database or web code, so they are easy to test.
const GAME_LENGTH = 90; // default minutes a referee is tied up per game; each league can change it
const ALL_DAY = [360, 1320]; // "all day" means 6:00 AM to 10:00 PM
const FEES = { CR: 85, AR1: 60, AR2: 70 }; // default pay per role; each league can change it

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;

// Estimated drive time in minutes from the straight-line miles: the first mile takes 4:30, each mile after that up to 6 miles
// takes 2:15, and each mile beyond 6 takes 1:20. Part of a mile counts in proportion. The answer is rounded DOWN to a multiple of 5.
// Returns null when the distance is not known. Change these numbers here to change every estimate.
const FIRST_MILE_MIN = 4.5;
const MID_MILE_MIN = 2.25;
const LONG_MILE_MIN = 80 / 60;
function travelMinutes(miles) {
  if (miles === null || miles === undefined || !Number.isFinite(miles) || miles < 0) return null;
  const minutes = FIRST_MILE_MIN * Math.min(miles, 1) + MID_MILE_MIN * Math.max(0, Math.min(miles, 6) - 1) + LONG_MILE_MIN * Math.max(0, miles - 6);
  return Math.floor((minutes + 1e-9) / 5) * 5;
}

// Why this referee cannot work this game, or '' if they can.
//   game          { id, date, start_min, league_id }
//   otherGames    games the referee already holds (offered or confirmed)
//   availability  their entry for that date, or null if they have not set one
//   travelMin     estimated drive to the park (see travelMinutes), or null if unknown
//   earlyMin      how many minutes before the start referees are expected at the park
function blocker({ game, otherGames = [], availability = null, gameLength = GAME_LENGTH, travelMin = null, earlyMin = 0 }) {
  // Each game can have its own length (from its preset). Two games clash when their time spans overlap.
  const lengthOf = (g) => g.length_min ?? gameLength;
  const clash = otherGames.find((other) => other.id !== game.id && other.date === game.date
    && game.start_min < other.start_min + lengthOf(other) && other.start_min < game.start_min + lengthOf(game));
  // A game for ANOTHER league is shown the same way as a block the referee set themselves: that league's details stay private.
  if (clash) return clash.league_id !== undefined && game.league_id !== undefined && clash.league_id !== game.league_id
    ? 'Marked not available' : `Already on the ${clock(clash.start_min)} game`;
  if (!availability) return ''; // nothing set: no restriction
  if (availability.status === 'out') return 'Marked not available';
  if (availability.status === 'partial'
    && (game.start_min < availability.from_min || game.start_min + lengthOf(game) > availability.to_min)) {
    return `Only available ${clock(availability.from_min)} to ${clock(availability.to_min)}`;
  }
  // A referee who is free only from a set time cannot leave before it, so they must still reach the park by the arrival time.
  if (availability.status === 'partial' && travelMin !== null) {
    const due = game.start_min - earlyMin;
    if (availability.from_min + travelMin > due) {
      return `Cannot arrive by ${clock(due)}: free from ${clock(availability.from_min)}, about ${travelMin} min away`;
    }
  }
  return '';
}

// Checks an availability entry sent by a person. Returns an error message or '' if it is fine.
function checkAvailability({ status, from, to }) {
  if (!['all', 'partial', 'out'].includes(status)) return 'Choose all day, partial or not available.';
  if (status !== 'partial') return '';
  const ok = (n) => Number.isInteger(n) && n >= ALL_DAY[0] && n <= ALL_DAY[1] && n % 30 === 0;
  if (!ok(from) || !ok(to)) return 'Times must be between 6:00 AM and 10:00 PM, in 30-minute steps.';
  if (to <= from) return 'The end time must be after the start time.';
  return '';
}

// Checks the settings an assignor sends for their league. Returns an error message or ''.
const checkEarly = (n) => (Number.isInteger(n) && n >= 0 && n <= 120 && n % 5 === 0 ? '' : 'Arrive early must be between 0 and 120 minutes, in 5-minute steps.');
function checkSettings({ gameLength, fees, arriveEarly }) {
  if (arriveEarly !== undefined && checkEarly(arriveEarly)) return checkEarly(arriveEarly);
  if (!Number.isInteger(gameLength) || gameLength < 30 || gameLength > 240 || gameLength % 5 !== 0) {
    return 'Game length must be between 30 and 240 minutes, in 5-minute steps.';
  }
  for (const role of ['CR', 'AR1', 'AR2']) {
    const fee = fees && fees[role];
    if (!Number.isInteger(fee) || fee < 0 || fee > 1000) return 'Each fee must be a whole number of dollars from 0 to 1000.';
  }
  return '';
}

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/* ---------- referee ratings (see the "Referee rating guide" file) ---------- */
// 100 is the assignor's shortlist, 150 the most experienced regular, up to 400 for people just starting out.
const RATINGS = [100, 150, 200, 250, 300, 350, 400];
// A referee's US Soccer license level, lowest to highest. Whistle cannot look a license up from its ID (US Soccer has no public
// lookup), so the assignor picks the level and marks the license as checked.
const REF_LEVELS = ['Grassroots', 'Regional', 'State', 'National', 'Pro', 'FIFA'];
// US Soccer IDs are long numbers, often written with dashes or spaces. Returns the digits, or null if it does not look like one.
function cleanUssfId(value) {
  const digits = String(value ?? '').replace(/[\s-]/g, '');
  return /^\d{8,20}$/.test(digits) ? digits : null;
}

// Reads a game's level text, such as "U15 Boys" or "U17 ECNL". The age is the number after the U. Words like N1, MLS Next,
// ECNL, ECNL-RL, "top" or "elite" mark a top league. A level with no U-number is treated as the oldest age, to be careful.
function parseLevel(text) {
  const value = String(text || '');
  const age = value.match(/\bU[- ]?(\d{1,2})\b/i);
  return { age: age ? Number(age[1]) : null, top: /\b(n1|mls[ -]?next|ecnl(-?rl)?|top|elite)\b/i.test(value) };
}

// How well a rating suits a role in a game: 'fit', 'stretch' (possible, the assignor's call) or 'no'.
// This is Whistle's reading of the guide. Change the numbers here to change what Whistle suggests.
function fitFor(rating, role, level) {
  const age = level.age ?? 19;
  const top = level.top;
  const center = role === 'CR';
  switch (rating) {
    case 100: case 150: return 'fit';
    case 200: return center && top ? 'no' : 'fit'; // AR anywhere; Center at lower levels like a 250
    case 250:
      if (center) return top ? 'no' : 'fit'; // Centers for all ages at lower levels
      return !top ? (age <= 19 ? 'fit' : 'stretch') : (age <= 15 ? 'fit' : 'no'); // ARs up to U19 lower levels; top leagues up to U15
    case 300:
      if (center) return top ? (age <= 12 ? 'stretch' : 'no') : (age <= 15 ? 'fit' : 'no');
      return top ? (age <= 15 ? 'stretch' : 'no') : (age <= 15 ? 'fit' : 'stretch');
    case 350: return top ? 'no' : center ? (age <= 12 ? 'fit' : 'no') : (age <= 15 ? 'fit' : 'no');
    case 400: return !center && !top && age <= 15 ? 'fit' : 'no';
    default: return 'unrated';
  }
}

// Which games to fill first: top leagues, then the oldest ages.
const gamePriority = (level) => (level.top ? 100 : 0) + (level.age ?? 19);
const FIT_ORDER = { fit: 0, stretch: 1, unrated: 2, no: 3 };

// How close a referee lives to the park, in three steps: near (0 to 10 miles), middle (up to 25) and far or unknown.
// Used to rank referees who suit a game equally well. Change the numbers here to change what counts as near.
const NEAR_MILES = 10;
const FAR_MILES = 25;
const distanceBand = (miles) => (miles === null || miles === undefined ? 2 : miles <= NEAR_MILES ? 0 : miles <= FAR_MILES ? 1 : 2);

module.exports = {
  RATINGS, REF_LEVELS, cleanUssfId, parseLevel, fitFor, gamePriority, FIT_ORDER, NEAR_MILES, FAR_MILES, distanceBand, GAME_LENGTH, ALL_DAY, FEES, clock, blocker, travelMinutes, checkEarly, checkAvailability, checkSettings, isDate };
