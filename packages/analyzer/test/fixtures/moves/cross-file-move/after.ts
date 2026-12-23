export function validateSession(session, now) {
  if (!session.token) {
    return false;
  }
  if (session.expiresAt <= now) {
    return false;
  }
  if (session.revoked === true) {
    return false;
  }
  const remaining = session.expiresAt - now;
  const fresh = remaining > session.minRemaining;
  return fresh;
}
