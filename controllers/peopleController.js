import { body, validationResult } from 'express-validator';
import * as db from '../db/queries.js';
import { findUser, isOnline, setFlash } from './helpers.js';

export const COLORS = ['#0f766e', '#1d4ed8', '#7c3aed', '#be185d', '#b91c1c', '#c2410c', '#4d7c0f', '#334155'];

const profileRules = [
  body('displayName')
    .isString()
    .withMessage('Enter a display name.')
    .bail()
    .trim()
    .isLength({ min: 1, max: 40 })
    .withMessage('Display names must be 1 to 40 characters.'),
  body('bio')
    .default('')
    .isString()
    .withMessage('The bio must be text.')
    .bail()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Bios can be up to 200 characters.'),
  body('color').isIn(COLORS).withMessage('Choose one of the avatar colours.'),
];

export async function listPeople(req, res) {
  const people = await db.getOtherUsers(req.user.id);
  const withStatus = people.map((person) => ({ ...person, online: isOnline(person) }));
  // People who are online come first
  withStatus.sort((a, b) => Number(b.online) - Number(a.online));
  res.render('people', { title: 'People', people: withStatus });
}

export async function showPerson(req, res) {
  const person = await findUser(req, res);
  if (!person) return;
  res.render('person', {
    title: person.displayName,
    person: { ...person, online: isOnline(person) },
    isMe: person.id === req.user.id,
  });
}

export function editProfileGet(req, res) {
  const { displayName, bio, color } = req.user;
  res.render('profile-form', { title: 'Your profile', errors: [], values: { displayName, bio, color }, colors: COLORS });
}

export const editProfilePost = [
  ...profileRules,
  async (req, res) => {
    const errors = validationResult(req).array();
    if (errors.length > 0) {
      const text = (value) => (typeof value === 'string' ? value : '');
      res.status(400).render('profile-form', {
        title: 'Your profile',
        errors,
        values: { displayName: text(req.body?.displayName), bio: text(req.body?.bio), color: text(req.body?.color) },
        colors: COLORS,
      });
      return;
    }
    const { displayName, bio, color } = req.body;
    await db.updateProfile(req.user.id, { displayName, bio, color });
    setFlash(req, 'success', 'Your profile has been saved.');
    res.redirect(`/people/${req.user.username}`);
  },
];
