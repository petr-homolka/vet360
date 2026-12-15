import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { UserRole } from '@vet360/shared-domain';

export interface AuthSession {
  token: string;
  userId: string;
  practiceId: string;
  clientId?: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSession(
  db: DatabaseSync,
  user: { id: string; practice_id: string },
  deviceLabel = 'web'
): string {
  const token = `v360_${crypto.randomBytes(24).toString('hex')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  db.prepare(
    `INSERT INTO sessions (token, user_id, practice_id, device_label, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(token, user.id, user.practice_id, deviceLabel, now.toISOString(), expires.toISOString());
  return token;
}

export function authenticateToken(db: DatabaseSync, token: string): AuthSession | null {
  const row = db
    .prepare(
      `SELECT s.token, s.expires_at, u.id AS user_id, u.practice_id, u.client_id, u.email, u.full_name, u.role, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as
    | {
        token: string;
        expires_at: string;
        user_id: string;
        practice_id: string;
        client_id: string | null;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: number;
      }
    | undefined;

  if (!row || !row.is_active) return null;
  if (row.expires_at < new Date().toISOString()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  return {
    token: row.token,
    userId: row.user_id,
    practiceId: row.practice_id,
    clientId: row.client_id ?? undefined,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
  };
}

export function revokeAllUserSessions(db: DatabaseSync, userId: string): number {
  const info = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(info.changes);
}
