export interface Session {
  userId: string;
  token: string;
  expiresAt: number;
}

export function validateSession(session: Session, now: number): boolean {
  if (!session.token || session.token.length === 0) {
    return false;
  }
  if (session.expiresAt <= now) {
    return false;
  }
  return true;
}

export function refreshSession(session: Session, now: number, ttlMs: number): Session {
  return {
    userId: session.userId,
    token: session.token,
    expiresAt: now + ttlMs,
  };
}

export function isExpired(session: Session, now: number): boolean {
  return session.expiresAt <= now;
}
