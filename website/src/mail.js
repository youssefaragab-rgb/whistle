// Sending email. Right now the only "driver" is the outbox: messages are written to a file on this
// Mac instead of being delivered. A real email service plugs in here later without changing anything else.
const fs = require('fs');
const path = require('path');

function createMailer({ driver, dataDir }) {
  if (driver !== 'outbox') throw new Error(`Unknown mail driver "${driver}". Only "outbox" exists so far.`);
  const file = path.join(dataDir, 'outbox.jsonl');
  return {
    driver,
    // True when messages are really delivered. The outbox never delivers.
    delivers: false,
    async send({ to, subject, text }) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), to, subject, text })}\n`, { mode: 0o600 });
      console.log(`[mail] saved a message for ${to}: ${subject}`);
    },
  };
}

function inviteEmail({ name, inviterName, leagueName, link, role }) {
  const what = role === 'assignor' ? 'help assign referees' : 'work games as a referee';
  return {
    subject: `${inviterName} invited you to Whistle`,
    text: `Hi ${name},\n\n${inviterName} invited you to join ${leagueName} on Whistle to ${what}.\n\n`
      + `Create your account here (the link works for 7 days):\n${link}\n\n`
      + `If you were not expecting this, you can ignore this email.\n`,
  };
}

module.exports = { createMailer, inviteEmail };
