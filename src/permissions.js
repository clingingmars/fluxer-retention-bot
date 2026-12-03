/** Retention permission checks: manager roles. */

const MANAGER_ROLE_NAMES = (
  process.env.MANAGER_ROLE_NAMES || 'Admin,Moderator'
)
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

export async function memberHasManagerRole(guild, userId) {
  if (!guild || !userId) return false;
  try {
    const member = await guild.members.resolve(String(userId));
    const roleIds = member?.roles?.roleIds ? [...member.roles.roleIds] : [];
    let roles = [];
    if (member?.roles) {
      try {
        roles = [...(member.roles.cache?.values?.() || [])];
      } catch {}
    }
    if (!roles.length) {
      const all = await guild.fetchRoles().catch(() => []);
      roles = all.filter((r) => roleIds.includes(String(r.id)));
    }
    return roles.some((r) => MANAGER_ROLE_NAMES.includes(String(r.name || '').toLowerCase()));
  } catch (err) {
    console.error('manager role check failed', err);
    return false;
  }
}

export async function canManageRetention(guild, userId) {
  return memberHasManagerRole(guild, userId);
}
