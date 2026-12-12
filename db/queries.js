import { prisma } from '../lib/prisma.js';

// Prisma's error code for a unique constraint violation
export const isUniqueViolation = (err) => err?.code === 'P2002';

const userFields = { id: true, username: true, displayName: true, bio: true, color: true, lastSeenAt: true, createdAt: true };
const messageFields = { id: true, body: true, createdAt: true, senderId: true, recipientId: true };

// Messages between two users, in either direction
const between = (a, b) => ({
  OR: [
    { senderId: a, recipientId: b },
    { senderId: b, recipientId: a },
  ],
});

/* ===== Users ===== */

export function createUser({ username, passwordHash, displayName }) {
  return prisma.user.create({ data: { username, passwordHash, displayName, lastSeenAt: new Date() }, select: userFields });
}

export function getUserById(id) {
  return prisma.user.findUnique({ where: { id }, select: userFields });
}

// Usernames are matched without caring about capital letters
export function getUserByUsername(username) {
  return prisma.user.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
    select: { ...userFields, passwordHash: true },
  });
}

export function getOtherUsers(userId) {
  return prisma.user.findMany({ where: { id: { not: userId } }, select: userFields, orderBy: { displayName: 'asc' } });
}

export function updateProfile(userId, { displayName, bio, color }) {
  return prisma.user.update({ where: { id: userId }, data: { displayName, bio, color }, select: userFields });
}

export async function markSeen(userId, when) {
  await prisma.user.updateMany({ where: { id: userId }, data: { lastSeenAt: when } });
}

/* ===== Messages ===== */

export function createMessage(senderId, recipientId, body) {
  return prisma.message.create({ data: { senderId, recipientId, body }, select: messageFields });
}

// The latest messages between two users, oldest first
export async function getThread(userId, otherId, limit = 200) {
  const messages = await prisma.message.findMany({
    where: between(userId, otherId),
    select: messageFields,
    orderBy: { id: 'desc' },
    take: limit,
  });
  return messages.reverse();
}

export function getThreadAfter(userId, otherId, afterId) {
  return prisma.message.findMany({
    where: { ...between(userId, otherId), id: { gt: afterId } },
    select: messageFields,
    orderBy: { id: 'asc' },
  });
}

export async function markRead(userId, otherId) {
  await prisma.message.updateMany({
    where: { recipientId: userId, senderId: otherId, readAt: null },
    data: { readAt: new Date() },
  });
}

// One entry per person the user has talked with: the latest message and how many are unread
export async function getConversations(userId) {
  const [messages, unread] = await Promise.all([
    prisma.message.findMany({
      where: { OR: [{ senderId: userId }, { recipientId: userId }] },
      select: { ...messageFields, sender: { select: userFields }, recipient: { select: userFields } },
      orderBy: { id: 'desc' },
      take: 1000,
    }),
    prisma.message.groupBy({
      by: ['senderId'],
      where: { recipientId: userId, readAt: null },
      _count: { _all: true },
    }),
  ]);
  const unreadBySender = new Map(unread.map((row) => [row.senderId, row._count._all]));

  const conversations = new Map();
  for (const { sender, recipient, ...message } of messages) {
    const other = sender.id === userId ? recipient : sender;
    if (!conversations.has(other.id)) {
      conversations.set(other.id, { user: other, lastMessage: message, unread: unreadBySender.get(other.id) ?? 0 });
    }
  }
  return [...conversations.values()];
}
