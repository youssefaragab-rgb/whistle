// Reads a schedule exported from a spreadsheet (CSV, or text pasted from a sheet) into games.
// Plain functions with no database or web code, so they are easy to test.
const MAX_ROWS = 500;
const MAX_CHARS = 90000;

// Header names people use, mapped to the field they mean. Matching ignores case, spaces and punctuation.
const ALIASES = {
  date: ['date', 'gamedate', 'day'],
  time: ['time', 'start', 'starttime', 'kickoff', 'kickofftime', 'gametime'],
  home: ['home', 'hometeam', 'team1'],
  away: ['away', 'awayteam', 'visitor', 'visitors', 'visitingteam', 'team2'],
  venue: ['venue', 'location', 'site', 'park', 'complex', 'facility'],
  field: ['field', 'pitch', 'fieldnumber', 'fieldno'],
  level: ['level', 'agegroup', 'division', 'age', 'bracket', 'ageandlevel', 'agelevel'],
  miles: ['miles', 'distance'],
  preset: ['preset', 'gamepreset', 'paypreset'],
};
const REQUIRED = { date: 'Date', time: 'Time', home: 'Home team', away: 'Away team', venue: 'Venue' };
const LIMITS = { home: 60, away: 60, venue: 60, field: 20, level: 40, preset: 40 };
const LABEL = { home: 'Home team', away: 'Away team', venue: 'Venue', field: 'Field', level: 'Level', preset: 'Preset' };

// Splits CSV text into rows of cells. Handles quotes, commas inside quotes, line breaks inside quotes and a leading BOM.
// Text pasted from a spreadsheet is tab-separated, so the separator is taken from the first line.
function parseCsv(text) {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.split(/\r?\n/, 1)[0];
  const separator = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let started = false; // true once the current row has any content, so blank lines are skipped
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') { quoted = true; started = true; } else if (c === separator) { row.push(cell); cell = ''; started = true; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      if (started || cell !== '') { row.push(cell); rows.push(row); }
      row = []; cell = ''; started = false;
    } else { cell += c; started = true; }
  }
  if (quoted) throw new Error('A quote in the file is never closed. Check the file and try again.');
  if (started || cell !== '') { row.push(cell); rows.push(row); }
  return rows;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Understands 2026-12-05, 12/5/2026, 12/5/26, Dec 5 2026, December 5, 2026 and 5 Dec 2026. Returns YYYY-MM-DD or ''.
function parseDate(value) {
  const text = String(value).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let y; let m; let d;
  let found;
  if ((found = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [found[1], found[2], found[3]];
  else if ((found = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) [m, d, y] = [found[1], found[2], found[3].length === 2 ? `20${found[3]}` : found[3]];
  else if ((found = text.match(/^([A-Za-z]{3,9})\.? (\d{1,2}) (\d{4})$/))) [m, d, y] = [MONTHS.indexOf(found[1].slice(0, 3).toLowerCase()) + 1, found[2], found[3]];
  else if ((found = text.match(/^(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})$/))) [d, m, y] = [found[1], MONTHS.indexOf(found[2].slice(0, 3).toLowerCase()) + 1, found[3]];
  else return '';
  [y, m, d] = [Number(y), Number(m), Number(d)];
  const real = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || m > 12 || real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Understands 4:30 PM, 4:30pm, 4pm, 16:30 and 1630. Returns minutes after midnight, or -1.
// A bare hour from 1 to 7 with no AM or PM is refused, because it could mean morning or evening.
function parseTime(value) {
  const text = String(value).trim().toLowerCase().replace(/\./g, '');
  const found = text.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!found) return -1;
  let hour = Number(found[1]);
  const minute = found[2] === undefined ? 0 : Number(found[2]);
  const half = found[3] ? found[3][0] : '';
  if (minute > 59) return -1;
  if (half) {
    if (hour < 1 || hour > 12) return -1;
    hour = (hour % 12) + (half === 'p' ? 12 : 0);
  } else if (hour > 23 || (hour >= 1 && hour <= 7) || (found[2] === undefined && hour <= 12)) {
    return -1; // 24-hour times like 16:30 are fine; anything that could be morning or evening needs AM or PM
  }
  return hour * 60 + minute;
}

// Turns file text into rows. Returns { problem } when the file cannot be used at all,
// otherwise { rows }, where each row is { line, game, error } (the error is '' when the row is fine).
function parseSchedule(text) {
  if (typeof text !== 'string' || !text.trim()) return { problem: 'The file is empty.' };
  if (text.length > MAX_CHARS) return { problem: `The file is too large. Import up to ${MAX_ROWS} games at a time.` };
  let table;
  try { table = parseCsv(text); } catch (error) { return { problem: error.message }; }
  if (table.length < 2) return { problem: 'The file needs a header row (Date, Time, Home team, ...) and at least one game.' };
  if (table.length - 1 > MAX_ROWS) return { problem: `That is more than ${MAX_ROWS} games. Split the file and import it in parts.` };

  const squash = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const column = {};
  table[0].forEach((name, index) => {
    const key = Object.keys(ALIASES).find((field) => ALIASES[field].includes(squash(name)));
    if (key && column[key] === undefined) column[key] = index;
  });
  const missing = Object.keys(REQUIRED).filter((key) => column[key] === undefined).map((key) => REQUIRED[key]);
  if (missing.length) return { problem: `The header row is missing: ${missing.join(', ')}. Check the column names in the first row.` };

  const rows = table.slice(1).map((cells, i) => {
    const get = (key) => (column[key] === undefined ? '' : String(cells[column[key]] ?? '').trim());
    const line = i + 2;
    const date = parseDate(get('date'));
    const start = parseTime(get('time'));
    const game = { date, start, home: get('home'), away: get('away'), venue: get('venue'), field: get('field'), level: get('level'), miles: null, preset: get('preset') };
    const fail = (error) => ({ line, game, error });
    if (!get('date')) return fail('No date.');
    if (!date) return fail(`The date "${get('date')}" is not understood. Use a form like 12/5/2026 or 2026-12-05.`);
    if (!get('time')) return fail('No time.');
    if (start < 0) return fail(`The time "${get('time')}" is not understood. Use a form like 4:30 PM, and include AM or PM.`);
    for (const key of ['home', 'away', 'venue']) {
      if (!game[key]) return fail(`${LABEL[key]} is empty.`);
    }
    for (const key of Object.keys(LIMITS)) {
      if (game[key].length > LIMITS[key]) return fail(`${LABEL[key]} is longer than ${LIMITS[key]} characters.`);
    }
    if (game.home.toLowerCase() === game.away.toLowerCase()) return fail('The home and away teams are the same.');
    if (get('miles')) {
      const miles = Number(get('miles'));
      if (!Number.isInteger(miles) || miles < 0 || miles > 1000) return fail(`Miles "${get('miles')}" is not a whole number from 0 to 1000.`);
      game.miles = miles;
    }
    return { line, game, error: '' };
  });
  return { rows };
}

module.exports = { parseSchedule, parseCsv, parseDate, parseTime, MAX_ROWS };
