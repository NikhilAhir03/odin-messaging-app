import { body, validationResult } from 'express-validator';
import * as db from '../db/queries.js';
import { findUser, isOnline, setFlash } from './helpers.js';

const messageRules = [
  body('body')
    .isString()
    .withMessage('Write a message first.')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Write a message first.')
    .bail()
    .isLength({ max: 2000 })
    .withMessage('Messages can be up to 2,000 characters.'),
];

const wantsJson = (req) => req.accepts(['html', 'json']) === 'json';

// What the browser needs to show one message
const present = (message, userId) => ({
  id: message.id,
  body: message.body,
  createdAt: message.createdAt,
  mine: message.senderId === userId,
});

async function sidebar(userId) {
  const conversations = await db.getConversations(userId);
  return conversations.map((conversation) => ({
    ...conversation,
    online: isOnline(conversation.user),
    lastMessage: present(conversation.lastMessage, userId),
  }));
}

export async function showInbox(req, res) {
  res.render('messages', { title: 'Messages', conversations: await sidebar(req.user.id), other: null, messages: [] });
}

export async function showThread(req, res) {
  const other = await findUser(req, res);
  if (!other) return;
  if (other.id === req.user.id) {
    setFlash(req, 'error', "You can't message yourself.");
    res.redirect('/messages');
    return;
  }
  await db.markRead(req.user.id, other.id);
  const [conversations, messages] = await Promise.all([sidebar(req.user.id), db.getThread(req.user.id, other.id)]);
  res.render('messages', {
    title: `Chat with ${other.displayName}`,
    conversations,
    other: { ...other, online: isOnline(other) },
    messages: messages.map((message) => present(message, req.user.id)),
  });
}

// New messages in a thread since the given id. The page asks for these every few seconds.
export async function listNewMessages(req, res) {
  const other = await findUser(req, res);
  if (!other) return;
  const after = /^\d{1,10}$/.test(req.query.after ?? '') ? Number(req.query.after) : 0;
  const messages = await db.getThreadAfter(req.user.id, other.id, Math.min(after, 2147483647));
  if (messages.some((message) => message.senderId === other.id)) await db.markRead(req.user.id, other.id);
  res.json({ messages: messages.map((message) => present(message, req.user.id)), online: isOnline(other) });
}

export const sendMessage = [
  ...messageRules,
  async (req, res) => {
    const other = await findUser(req, res);
    if (!other) return;

    const errors = validationResult(req).array();
    const problem = other.id === req.user.id ? "You can't message yourself." : errors[0]?.msg;
    if (problem) {
      if (wantsJson(req)) {
        res.status(400).json({ error: problem });
      } else {
        setFlash(req, 'error', problem);
        res.redirect(other.id === req.user.id ? '/messages' : `/messages/${other.username}`);
      }
      return;
    }

    const message = await db.createMessage(req.user.id, other.id, req.body.body);
    if (wantsJson(req)) res.status(201).json({ message: present(message, req.user.id) });
    else res.redirect(`/messages/${other.username}`);
  },
];
