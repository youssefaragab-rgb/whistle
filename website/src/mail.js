// Sending email. There are two "drivers":
//   outbox  messages are written to a file on this Mac instead of being delivered (the default; nothing leaves the computer)
//   resend  messages are delivered by the Resend email service (needs an account, an API key and a verified sending domain)
// The rest of the site only calls mail.send(), so switching drivers changes nothing else.
const fs = require('fs');
const path = require('path');

const oneLine = (value) => String(value).replace(/[\r\n]+/g, ' ').trim(); // keeps names from adding extra email headers

function outboxMailer({ dataDir }) {
  const file = path.join(dataDir, 'outbox.jsonl');
  return {
    driver: 'outbox',
    // True when messages are really delivered. The outbox never delivers.
    delivers: false,
    async send({ to, subject, text }) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), to, subject, text })}\n`, { mode: 0o600 });
      console.log(`[mail] saved a message for ${to}: ${oneLine(subject)}`);
    },
  };
}

function resendMailer({ apiKey, from, replyTo, fetchFn = fetch }) {
  if (!apiKey) throw new Error('RESEND_API_KEY is not set.');
  if (!from) throw new Error('MAIL_FROM is not set (for example: Whistle <hello@yourdomain.com>).');
  return {
    driver: 'resend',
    delivers: true,
    async send({ to, subject, text }) {
      const response = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: oneLine(subject), text, ...(replyTo ? { reply_to: replyTo } : {}) }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(`The email service refused the message (${response.status}${detail.message ? `: ${detail.message}` : ''})`);
      }
      console.log(`[mail] sent a message to ${to}: ${oneLine(subject)}`); // never log the message body, it contains links
    },
  };
}

function createMailer({ driver, dataDir, apiKey, from, replyTo, fetchFn }) {
  if (driver === 'outbox') return outboxMailer({ dataDir });
  if (driver === 'resend') return resendMailer({ apiKey, from, replyTo, fetchFn });
  throw new Error(`Unknown mail driver "${driver}". Use "outbox" or "resend".`);
}

function inviteEmail({ name, inviterName, leagueName, link, role }) {
  const what = role === 'assignor' ? 'help assign referees' : 'work games as a referee';
  return {
    subject: `${oneLine(inviterName)} invited you to Whistle`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(inviterName)} invited you to join ${oneLine(leagueName)} on Whistle to ${what}.\n\n`
      + `Create your account here (the link works for 7 days):\n${link}\n\n`
      + `If you were not expecting this, you can ignore this email.\n`,
  };
}

function resetEmail({ name, link }) {
  return {
    subject: 'Reset your Whistle password',
    text: `Hi ${oneLine(name)},\n\nUse this link to choose a new Whistle password (it works once, for 1 hour):\n${link}\n\n`
      + `If you did not ask for this, ignore this email. Your password has not changed.\n`,
  };
}

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;

function offerEmail({ name, assignorName, leagueName, game, role, fee, link, answerLink }) {
  const day = new Date(`${game.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return {
    subject: `Game offer: ${oneLine(game.home)} vs ${oneLine(game.away)}, ${day}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) offered you a game:\n\n`
      + `${oneLine(game.home)} vs ${oneLine(game.away)}\n${day} at ${clock(game.start_min)}\n`
      + `${oneLine([game.venue, game.field].filter(Boolean).join(', '))}\nRole: ${role}   Pay: $${fee}\n\n`
      + `Accept or decline here (no sign-in needed, the link works for 7 days):\n${answerLink}\n\n`
      + `Or sign in to Whistle:\n${link}\n`,
  };
}

const dayLong = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
// A game as three short lines: who plays, when, and where.
const gameLines = (game) => `${oneLine(game.home)} vs ${oneLine(game.away)}\n${dayLong(game.date)} at ${clock(game.start_min)}\n${oneLine([game.venue, game.field].filter(Boolean).join(', '))}`;

// Sent when the assignor takes a referee off a game.
function unassignedEmail({ name, assignorName, leagueName, game, role, status }) {
  return {
    subject: `You were taken off a game: ${oneLine(game.home)} vs ${oneLine(game.away)}, ${dayLong(game.date)}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) ${status === 'offered' ? 'withdrew the offer for' : 'took you off'} this game (${role}):\n\n`
      + `${gameLines(game)}\n\nYou do not need to do anything. If you think this is a mistake, contact your assignor.\n`,
  };
}

// Sent when the assignor changes the teams, date, time or place of a game a referee holds.
function gameChangedEmail({ name, assignorName, leagueName, before, after, role, status, link }) {
  return {
    subject: `Game changed: ${oneLine(after.home)} vs ${oneLine(after.away)}, ${dayLong(after.date)}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) changed a game you ${status === 'offered' ? 'were offered' : 'are confirmed for'} (${role}).\n\n`
      + `Before:\n${gameLines(before)}\n\nNow:\n${gameLines(after)}\n\n`
      + `${status === 'offered' ? 'Check the new details before you accept.' : 'If the change does not work for you, contact your assignor.'}\nSign in to Whistle:\n${link}\n`,
  };
}

// Sent to everyone offered or confirmed on a game when the assignor cancels it.
function cancelledEmail({ name, assignorName, leagueName, game, role, status }) {
  return {
    subject: `Cancelled: ${oneLine(game.home)} vs ${oneLine(game.away)}, ${dayLong(game.date)}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) cancelled a game you ${status === 'offered' ? 'were offered' : 'were confirmed for'} (${role}). Do not go.\n\n`
      + `${gameLines(game)}\n\n${status === 'offered' ? 'There is nothing to answer.' : 'Contact your assignor if you have questions.'}\n`,
  };
}

// Sent when a cancelled game is put back on.
function restoredEmail({ name, assignorName, leagueName, game, role, status, link }) {
  return {
    subject: `Back on: ${oneLine(game.home)} vs ${oneLine(game.away)}, ${dayLong(game.date)}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) put this cancelled game back on. You are still ${status === 'offered' ? 'offered it' : 'confirmed for it'} (${role}).\n\n`
      + `${gameLines(game)}\n\n${status === 'offered' ? 'Sign in to accept or decline:' : 'If you can no longer make it, contact your assignor. Sign in to Whistle:'}\n${link}\n`,
  };
}

// Sent when an assignor undoes taking a referee off a game, so the earlier email is cleared up.
function stillAssignedEmail({ name, assignorName, leagueName, game, role, link }) {
  return {
    subject: `Correction: you are still on ${oneLine(game.home)} vs ${oneLine(game.away)}, ${dayLong(game.date)}`,
    text: `Hi ${oneLine(name)},\n\n${oneLine(assignorName)} (${oneLine(leagueName)}) put you back on this game (${role}). Ignore the earlier message that said you were taken off:\n\n`
      + `${gameLines(game)}\n\nSign in to Whistle:\n${link}\n`,
  };
}

module.exports = { createMailer, inviteEmail, offerEmail, resetEmail, unassignedEmail, gameChangedEmail, stillAssignedEmail, cancelledEmail, restoredEmail };
