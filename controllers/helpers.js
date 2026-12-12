import * as db from '../db/queries.js';

const ONLINE_WINDOW = 5 * 60 * 1000;
const SEEN_UPDATE_GAP = 60 * 1000;

export const isOnline = (user) => Boolean(user.lastSeenAt) && Date.now() - new Date(user.lastSeenAt) < ONLINE_WINDOW;

export function requireLogin(req, res, next) {
  if (req.isAuthenticated()) return next();
  if (req.accepts(['html', 'json']) === 'json') return res.status(401).json({ error: 'Log in first.' });
  return res.redirect('/log-in');
}

export function redirectIfLoggedIn(req, res, next) {
  if (req.isAuthenticated()) return res.redirect('/messages');
  return next();
}

// Records that the logged-in user is active, at most once a minute
export async function trackActivity(req, res, next) {
  const { user } = req;
  if (user && (!user.lastSeenAt || Date.now() - new Date(user.lastSeenAt) > SEEN_UPDATE_GAP)) {
    user.lastSeenAt = new Date();
    await db.markSeen(user.id, user.lastSeenAt);
  }
  next();
}

export function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

export function renderNotFound(res) {
  res.status(404).render('404', { title: 'Page not found' });
}

// Finds the user named in the URL, or answers 404
export async function findUser(req, res) {
  const username = req.params.username;
  const user = /^[A-Za-z0-9_.-]{3,30}$/.test(username) ? await db.getUserByUsername(username) : null;
  if (!user) {
    if (req.accepts(['html', 'json']) === 'json') res.status(404).json({ error: 'User not found.' });
    else renderNotFound(res);
    return null;
  }
  return user;
}
