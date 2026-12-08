// lib/email.js's SMTP branch (lib/email.js:85-92) is driven through the REAL nodemailer package
// against a tiny local SMTP stub — no suite previously called transporter.sendMail() for real
// (test-audit-email.js only covers the template renderer in lib/leads/audit-email.js). Written
// while bumping nodemailer 10.6.1 -> 10.6.3, whose changelog names a real bug: attachments from
// one sendMail() call leaking into a later one. This suite proves that specific failure mode is
// closed, the way test-stripe-webhook.js drives the real `stripe` package instead of stubbing it.
const net = require('net');
const { assert, done, requireFinish } = require('./test-util');
requireFinish();

const email = require('../lib/email');

function startStub() {
  const sessions = [];
  const server = net.createServer((sock) => {
    const session = { data: '' };
    let inData = false;
    sessions.push(session);
    sock.write('220 localhost ESMTP stub\r\n');
    sock.on('data', (chunk) => {
      if (inData) {
        session.data += chunk.toString('utf8');
        if (session.data.endsWith('\r\n.\r\n')) { inData = false; sock.write('250 OK: queued\r\n'); }
        return;
      }
      const cmd = chunk.toString('utf8').trim().split(/\r?\n/)[0];
      if (/^EHLO/i.test(cmd)) sock.write('250-localhost\r\n250 OK\r\n');
      else if (/^MAIL FROM/i.test(cmd)) sock.write('250 OK\r\n');
      else if (/^RCPT TO/i.test(cmd)) sock.write('250 OK\r\n');
      else if (/^DATA/i.test(cmd)) { inData = true; sock.write('354 Start mail input\r\n'); }
      else if (/^QUIT/i.test(cmd)) { sock.write('221 Bye\r\n'); sock.end(); }
      else sock.write('250 OK\r\n');
    });
  });
  return { server, sessions };
}

(async () => {
  const { server, sessions } = startStub();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const cfg = { from_email: 'sender@example.com', from_name: 'AI OS', smtp_host: '127.0.0.1', smtp_port: port };

  try {
    assert(email.pickProvider(cfg) === 'smtp', 'an smtp_host with no resend key routes through the SMTP provider');

    const r1 = await email.send({ cfg, to: 'a@example.com', subject: 'First message', text: 'first body', transactional: true, attachments: [{ filename: 'first.txt', content: Buffer.from('first attachment body') }] });
    assert(r1.ok === true && r1.provider === 'smtp', `first send succeeds through the real SMTP transport (${r1.error || 'ok'})`);

    const r2 = await email.send({ cfg, to: 'b@example.com', subject: 'Second message', text: 'second body', transactional: true, attachments: [{ filename: 'second.txt', content: Buffer.from('second attachment body') }] });
    assert(r2.ok === true && r2.provider === 'smtp', `second send succeeds through the real SMTP transport (${r2.error || 'ok'})`);

    assert(sessions.length === 2, `each sendMail() opened its own SMTP session (got ${sessions.length})`);
    const [first, second] = sessions;
    const firstB64 = Buffer.from('first attachment body').toString('base64');
    const secondB64 = Buffer.from('second attachment body').toString('base64');
    assert(first.data.includes('filename=first.txt') && first.data.includes(firstB64), 'first message carries its own attachment (name + base64 body)');
    assert(!first.data.includes('second.txt') && !first.data.includes(secondB64), 'first message does not carry the attachment sent later');
    assert(second.data.includes('filename=second.txt') && second.data.includes(secondB64), 'second message carries its own attachment (name + base64 body)');
    assert(!second.data.includes('first.txt') && !second.data.includes(firstB64), "second message does not carry the FIRST message's attachment — the nodemailer 10.6.3 attachment-leak fix this bump exists for");

    const r3 = await email.send({ cfg: { ...cfg, smtp_port: 1 }, to: 'c@example.com', subject: 'x', text: 'x' });
    assert(r3.ok === false && typeof r3.error === 'string', 'a transport that cannot connect reports ok:false with an error, never throws');
  } finally {
    server.close();
    done();
  }
})();
