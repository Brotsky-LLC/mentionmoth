// Platform-admin checks shared by every /api/admin route and by extensions (host.admin).
class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function assertAdmin(access) {
  if (!access?.ok) throw new AdminError(access?.reason === 'signed-out' ? 401 : 403, 'Sign in with a platform admin account.');
  if (access.local) throw new AdminError(503, 'Connect Clerk to manage organization billing modes.');
  if (!access.admin || !access.email) throw new AdminError(403, 'Platform admins only.');
}

module.exports = { AdminError, assertAdmin };
