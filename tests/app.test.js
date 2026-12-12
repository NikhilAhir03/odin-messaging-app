import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import request from 'supertest';

// The tests delete all data first, so they only run against a test database
const databaseName = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/').pathname;
if (!/test/i.test(databaseName)) {
  throw new Error('Set DATABASE_URL to a separate test database whose name contains "test".');
}
process.env.SESSION_SECRET ||= 'secret-for-tests-only';

const { default: app, shutdown } = await import('../app.js');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const ada = request.agent(app);
const grace = request.agent(app);
const alan = request.agent(app);
const guest = request.agent(app);

const json = (req) => req.set('Accept', 'application/json');
const listErrors = (html) => [...html.matchAll(/<li>\s*([^<]*?)\s*<\/li>/g)].map((m) => m[1]);

async function signUp(agent, username) {
  const res = await agent.post('/sign-up').type('form').send({ username, password: 'password123', confirmPassword: 'password123' });
  assert.equal(res.status, 302);
  return res;
}

async function flashAfter(agent, res) {
  assert.equal(res.status, 302, `expected a redirect, got ${res.status}`);
  const page = await agent.get(res.headers.location);
  return page.text.match(/class="flash flash-(\w+)"[^>]*>([^<]*)</)?.slice(1, 3) ?? null;
}

before(async () => {
  await pool.query('TRUNCATE users, messages RESTART IDENTITY CASCADE');
});

after(async () => {
  await pool.end();
  await shutdown();
});

describe('accounts', () => {
  it('keep guests out', async () => {
    assert.match((await guest.get('/')).text, /Simple, friendly messaging/);
    for (const url of ['/messages', '/messages/ada', '/people', '/people/ada', '/profile']) {
      const res = await guest.get(url);
      assert.equal(res.headers.location, '/log-in', url);
    }
    assert.equal((await guest.post('/messages/ada').type('form').send({ body: 'hi' })).headers.location, '/log-in');
    assert.equal((await json(guest.get('/messages/ada/new'))).status, 401);
  });

  it('validate sign-up', async () => {
    const res = await guest.post('/sign-up').type('form').send({ username: 'a!', password: 'short', confirmPassword: 'x' });
    assert.equal(res.status, 400);
    assert.equal(listErrors(res.text).length, 3);
    assert.equal((await guest.post('/sign-up')).status, 400);
  });

  it('sign up, starting on the profile page', async () => {
    const res = await signUp(ada, 'ada');
    assert.equal(res.headers.location, '/profile');
    const page = await ada.get('/profile');
    assert.match(page.text, /Welcome to Pigeon!/);
    assert.match(page.text, /name="displayName" value="ada"/);
    await signUp(grace, 'grace');
    await signUp(alan, 'alan');
  });

  it('reject taken usernames in any capitalisation', async () => {
    const res = await guest.post('/sign-up').type('form').send({ username: 'ADA', password: 'password123', confirmPassword: 'password123' });
    assert.equal(res.status, 400);
    assert.ok(listErrors(res.text).includes('That username is already taken.'));
  });

  it('log out and in again', async () => {
    await alan.post('/log-out');
    assert.equal((await alan.get('/messages')).headers.location, '/log-in');
    let res = await alan.post('/log-in').type('form').send({ username: 'alan', password: 'wrong-password' });
    assert.equal(res.headers.location, '/log-in');
    assert.match((await alan.get('/log-in')).text, /Incorrect username or password\./);
    res = await alan.post('/log-in').type('form').send({ username: 'Alan', password: 'password123' });
    assert.equal(res.headers.location, '/messages');
    assert.equal((await alan.get('/')).headers.location, '/messages');
  });
});

describe('profiles', () => {
  it('can be customised', async () => {
    const res = await ada.post('/profile').type('form').send({ displayName: '  Ada Lovelace ', bio: 'Maths & machines <3', color: '#7c3aed' });
    assert.equal(res.headers.location, '/people/ada');
    const page = await ada.get('/people/ada');
    assert.match(page.text, /Your profile has been saved\./);
    assert.match(page.text, /<h1>Ada Lovelace<\/h1>/);
    assert.match(page.text, /Maths &amp; machines &lt;3/);
    assert.match(page.text, /background-color: #7c3aed/);
    assert.match(page.text, /Edit your profile/);
  });

  it('are validated', async () => {
    const res = await ada.post('/profile').type('form').send({ displayName: '', bio: 'x'.repeat(201), color: 'red; background: url(x)' });
    assert.equal(res.status, 400);
    assert.deepEqual(listErrors(res.text), [
      'Display names must be 1 to 40 characters.',
      'Bios can be up to 200 characters.',
      'Choose one of the avatar colours.',
    ]);
    assert.equal((await ada.post('/profile')).status, 400);
    assert.match((await ada.get('/people/ada')).text, /<h1>Ada Lovelace<\/h1>/);
  });

  it('are visible to other users, who can also browse people', async () => {
    const profile = await grace.get('/people/ADA');
    assert.match(profile.text, /Ada Lovelace/);
    assert.match(profile.text, /href="\/messages\/ada">Send a message/);
    assert.doesNotMatch(profile.text, /Edit your profile/);

    const people = await grace.get('/people');
    assert.match(people.text, /Ada Lovelace/);
    assert.match(people.text, /@alan/);
    assert.doesNotMatch(people.text, /@grace/);
    assert.equal((await grace.get('/people/nobody')).status, 404);
    assert.equal((await grace.get('/people/bad%20name')).status, 404);
  });

  it('show who is online', async () => {
    let people = await grace.get('/people');
    assert.equal((people.text.match(/Online/g) || []).length, 2);
    await pool.query("UPDATE users SET last_seen_at = now() - interval '10 minutes' WHERE username = 'alan'");
    people = await grace.get('/people');
    assert.equal((people.text.match(/Online/g) || []).length, 1);
    assert.ok(people.text.indexOf('Ada Lovelace') < people.text.indexOf('@alan'), 'online people come first');

    // Being active again brings a user back online
    await alan.get('/messages');
    assert.equal(((await grace.get('/people')).text.match(/Online/g) || []).length, 2);
  });
});

describe('messages', () => {
  it('start with an empty inbox', async () => {
    const res = await ada.get('/messages');
    assert.match(res.text, /No conversations yet\./);
    const thread = await ada.get('/messages/grace');
    assert.match(thread.text, /No messages yet\. Say hello!/);
  });

  it('can be sent with a form', async () => {
    const res = await ada.post('/messages/grace').type('form').send({ body: '  Hello Grace! <b>hi</b>  ' });
    assert.equal(res.headers.location, '/messages/grace');
    const thread = await ada.get('/messages/grace');
    assert.match(thread.text, /<li class="bubble mine" data-id="1">\s*<p>Hello Grace! &lt;b&gt;hi&lt;\/b&gt;<\/p>/);
  });

  it('can be sent as JSON', async () => {
    const res = await json(grace.post('/messages/ada')).send({ body: 'Hi Ada!\nHow are you?' });
    assert.equal(res.status, 201);
    assert.equal(res.body.message.body, 'Hi Ada!\nHow are you?');
    assert.equal(res.body.message.mine, true);
    assert.equal(res.body.message.id, 2);
  });

  it('are validated', async () => {
    let res = await json(ada.post('/messages/grace')).send({ body: '   ' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Write a message first.');
    res = await json(ada.post('/messages/grace')).send({ body: 'x'.repeat(2001) });
    assert.equal(res.body.error, 'Messages can be up to 2,000 characters.');
    res = await ada.post('/messages/grace').type('form').send({});
    assert.deepEqual(await flashAfter(ada, res), ['error', 'Write a message first.']); // this also opens the thread
    assert.equal((await json(ada.post('/messages/nobody')).send({ body: 'hi' })).status, 404);
    res = await json(ada.post('/messages/ada')).send({ body: 'me' });
    assert.equal(res.body.error, "You can't message yourself.");
    assert.equal((await ada.get('/messages/ada')).headers.location, '/messages');
  });

  it('show unread counts until the conversation is opened', async () => {
    await json(grace.post('/messages/ada')).send({ body: 'Are you there?' });
    let inbox = await ada.get('/messages');
    assert.match(inbox.text, /<span class="unread">1<span/);
    assert.match(inbox.text, /class="conversation-preview">Are you there\?</);

    const thread = await ada.get('/messages/grace');
    assert.doesNotMatch(thread.text, /class="unread"/);
    assert.equal((thread.text.match(/class="bubble/g) || []).length, 3);
    assert.equal((thread.text.match(/class="bubble mine"/g) || []).length, 1);
    inbox = await ada.get('/messages');
    assert.doesNotMatch(inbox.text, /class="unread"/);

    const graceInbox = await grace.get('/messages');
    assert.match(graceInbox.text, /class="conversation-preview">You: Are you there\?</);
  });

  it('can be fetched as they arrive', async () => {
    let res = await json(ada.get('/messages/grace/new?after=3'));
    assert.deepEqual(res.body, { messages: [], online: true });

    await json(grace.post('/messages/ada')).send({ body: 'Ping' });
    res = await json(ada.get('/messages/grace/new?after=3'));
    assert.equal(res.body.messages.length, 1);
    assert.equal(res.body.messages[0].body, 'Ping');
    assert.equal(res.body.messages[0].mine, false);
    assert.doesNotMatch((await ada.get('/messages')).text, /class="unread"/, 'fetched messages count as read');

    res = await json(ada.get('/messages/grace/new?after=abc'));
    assert.equal(res.body.messages.length, 4);
    assert.equal((await json(ada.get('/messages/nobody/new'))).status, 404);
  });

  it('stay private to the two people in the conversation', async () => {
    const inbox = await alan.get('/messages');
    assert.match(inbox.text, /No conversations yet\./);
    const thread = await alan.get('/messages/ada');
    assert.doesNotMatch(thread.text, /Hello Grace|Ping/);
    const res = await json(alan.get('/messages/grace/new?after=0'));
    assert.deepEqual(res.body.messages, []);

    await json(alan.post('/messages/ada')).send({ body: 'Hello from Alan' });
    const adaInbox = await ada.get('/messages');
    assert.ok(adaInbox.text.indexOf('alan') < adaInbox.text.indexOf('grace'), 'newest conversation is listed first');
    assert.doesNotMatch((await grace.get('/messages')).text, /Hello from Alan/);
  });

  it('are removed with the account', async () => {
    await pool.query("DELETE FROM users WHERE username = 'alan'");
    const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM messages WHERE body = 'Hello from Alan'");
    assert.equal(rows[0].n, 0);
    assert.equal((await alan.get('/messages')).headers.location, '/log-in');
  });
});
