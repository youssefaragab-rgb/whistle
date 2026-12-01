// The booking rules. These are plain functions with no database or web code, so they are easy to test.
const GAME_LENGTH = 90; // minutes a referee is tied up per game
const ALL_DAY = [360, 1320]; // "all day" means 6:00 AM to 10:00 PM
const FEES = { CR: 85, AR1: 60, AR2: 70 };

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;

// Why this referee cannot work this game, or '' if they can.
//   game          { id, date, start_min }
//   otherGames    games the referee already holds (offered or confirmed)
//   availability  their entry for that date, or null if they have not set one
function blocker({ game, otherGames = [], availability = null }) {
  const clash = otherGames.find((other) => other.id !== game.id && other.date === game.date
    && Math.abs(other.start_min - game.start_min) < GAME_LENGTH);
  if (clash) return `Already on the ${clock(clash.start_min)} game`;
  if (!availability) return ''; // nothing set: no restriction
  if (availability.status === 'out') return 'Marked not available';
  if (availability.status === 'partial'
    && (game.start_min < availability.from_min || game.start_min + GAME_LENGTH > availability.to_min)) {
    return `Only available ${clock(availability.from_min)} to ${clock(availability.to_min)}`;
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

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

module.exports = { GAME_LENGTH, ALL_DAY, FEES, clock, blocker, checkAvailability, isDate };
