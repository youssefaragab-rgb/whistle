// The schedule reader: dates, times, quotes and bad rows. Plain functions, no server needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseSchedule, parseCsv, parseDate, parseTime } = require('../src/schedule');

test('dates are understood in the forms spreadsheets use, and impossible dates are refused', () => {
  assert.equal(parseDate('2026-12-05'), '2026-12-05');
  assert.equal(parseDate('12/5/2026'), '2026-12-05');
  assert.equal(parseDate('12/5/26'), '2026-12-05');
  assert.equal(parseDate('Dec 5, 2026'), '2026-12-05');
  assert.equal(parseDate('December 5 2026'), '2026-12-05');
  assert.equal(parseDate('5 Dec 2026'), '2026-12-05');
  assert.equal(parseDate('2/29/2028'), '2028-02-29', 'a real leap day');
  for (const bad of ['2/30/2026', '13/1/2026', '0/5/2026', 'soon', '', '2026-12-5x', 'Foo 5 2026']) assert.equal(parseDate(bad), '', bad);
});

test('times are understood, and ones that could mean morning or evening are refused', () => {
  assert.equal(parseTime('4:30 PM'), 990);
  assert.equal(parseTime('4:30pm'), 990);
  assert.equal(parseTime('9am'), 540);
  assert.equal(parseTime('12:00 PM'), 720);
  assert.equal(parseTime('12:15 AM'), 15);
  assert.equal(parseTime('16:30'), 990);
  assert.equal(parseTime('1630'), 990);
  assert.equal(parseTime('9:00'), 540, 'a morning-looking 24-hour time is taken as written');
  for (const bad of ['4:30', '4', '9', '25:00', '13:00 PM', '4:75 PM', 'noon', '']) assert.equal(parseTime(bad), -1, bad);
});

test('CSV: quotes, commas and line breaks inside quotes, blank lines, tabs and a leading BOM', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n\r\nlast,row\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['last', 'row']]);
  assert.deepEqual(parseCsv('a,b\n"line one\nline two",z'), [['a', 'b'], ['line one\nline two', 'z']]);
  assert.deepEqual(parseCsv('﻿a\tb\n1\t2'), [['a', 'b'], ['1', '2']], 'pasted spreadsheet text is tab separated');
  assert.throws(() => parseCsv('a,b\n"never closed,1'), /never closed/);
});

test('a good file becomes games; header names can vary and columns can be in any order', () => {
  const { rows } = parseSchedule('Home Team,Away Team,Start Time,Game Date,Location,Division\nHarbor FC,Summit,4:30 PM,12/5/2026,Cal Expo,U19\n');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].game, { date: '2026-12-05', start: 990, home: 'Harbor FC', away: 'Summit', venue: 'Cal Expo', field: '', level: 'U19', miles: null, preset: '' });
  assert.equal(rows[0].error, '');
});

test('problems are reported per row, with the row number, and good rows still come through', () => {
  const { rows } = parseSchedule([
    'Date,Time,Home,Away,Venue,Miles',
    '12/5/2026,4:30 PM,A,B,Park,5',
    'tomorrow,4:30 PM,A,B,Park,',
    '12/5/2026,4:30,A,B,Park,',
    '12/5/2026,4:30 PM,,B,Park,',
    '12/5/2026,4:30 PM,Same,same,Park,',
    '12/5/2026,4:30 PM,A,B,Park,far',
    `12/5/2026,4:30 PM,${'x'.repeat(61)},B,Park,`,
  ].join('\n'));
  assert.deepEqual(rows.map((r) => r.line), [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(rows[0].error, '');
  assert.equal(rows[0].game.miles, 5);
  assert.match(rows[1].error, /date "tomorrow" is not understood/);
  assert.match(rows[2].error, /AM or PM/);
  assert.match(rows[3].error, /Home team is empty/);
  assert.match(rows[4].error, /same/);
  assert.match(rows[5].error, /Miles/);
  assert.match(rows[6].error, /longer than 60/);
});

test('a file that cannot be used at all gives one clear message', () => {
  assert.match(parseSchedule('').problem, /empty/);
  assert.match(parseSchedule('Date,Time,Home\n12/5/2026,4 PM,A').problem, /missing: Away team, Venue/);
  assert.match(parseSchedule('Date,Time,Home,Away,Venue').problem, /at least one game/);
  assert.match(parseSchedule(`Date,Time,Home,Away,Venue\n${'12/5/2026,4 PM,A,B,P\n'.repeat(501)}`).problem, /more than 500/);
  assert.match(parseSchedule('x'.repeat(90001)).problem, /too large/);
});

test('the sample file that ships with the site imports cleanly', () => {
  const sample = fs.readFileSync(path.join(__dirname, '..', 'public', 'sample-schedule.csv'), 'utf8');
  const { rows } = parseSchedule(sample);
  assert.equal(rows.length, 8);
  assert.ok(rows.every((r) => r.error === ''), 'no problems in the sample');
  assert.equal(rows[6].game.home, 'Harbor FC "Blue"', 'quotes inside a name survive');
  assert.deepEqual(rows.map((r) => r.game.preset), ['Base', 'Base', 'High Level', 'High Level', 'Base', '', 'High Level', 'High Level'], 'the sample shows the Preset column');
});
