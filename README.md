# Pigeon

A messaging app, built for the
[Messaging App project](https://www.theodinproject.com/lessons/nodejs-messaging-app)
in The Odin Project's NodeJS course.

## Features

- **Accounts**: sign up, log in and log out with Passport's local strategy.
  Passwords are hashed with bcrypt and sessions are kept in the database with
  the Prisma session store.
- **Direct messages**: send messages to any other user. Conversations are
  listed newest first with a preview of the last message and a count of unread
  messages.
- **Live updates without reloading**: an open conversation asks the server for
  new messages every few seconds, and sending a message doesn't reload the
  page. Without JavaScript the forms still work.
- **Profiles**: choose a display name, a short bio and an avatar colour. Every
  user has a profile page.
- **People and who's online** (extra credit): a list of all users, with the
  ones who were active in the last five minutes shown as online.
- Messages are private to the two people in the conversation, and everything a
  user types is escaped before it is shown.

## Built with

Node.js, Express 5, EJS, PostgreSQL with Prisma ORM, Passport, express-session,
express-validator and a little plain JavaScript in the browser. Tests use
Node's built-in test runner and Supertest.

## Running it locally

You need Node.js 22.12 or newer and PostgreSQL.

```bash
git clone https://github.com/NikhilAhir03/odin-messaging-app.git
cd odin-messaging-app
npm install
cp .env.example .env
```

Fill in `.env` with your database URL and a random `SESSION_SECRET`, then
create the tables, generate the Prisma client and start the app:

```bash
npx prisma migrate dev
npx prisma generate
npm run dev
```

Open http://localhost:3000 and sign up. To try a conversation on one computer,
sign up a second user in a private window.

## Tests

The tests sign up users, send messages between them and check that nobody else
can read them. They delete all data first, so they only run against a database
whose name contains `test`:

```bash
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/pigeon_test npx prisma migrate deploy
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/pigeon_test npm test
```

GitHub Actions runs the migrations and the tests on every push.

## Routes

| Method | Path | What it does |
| --- | --- | --- |
| GET, POST | `/sign-up`, `/log-in` | Account forms |
| POST | `/log-out` | Log out |
| GET | `/messages` | Your conversations |
| GET | `/messages/:username` | A conversation. Opening it marks its messages as read |
| POST | `/messages/:username` | Send a message (form or JSON) |
| GET | `/messages/:username/new?after=ID` | New messages since a message id, as JSON |
| GET | `/people` | Everyone else, online users first |
| GET | `/people/:username` | A user's profile |
| GET, POST | `/profile` | Edit your own profile |
