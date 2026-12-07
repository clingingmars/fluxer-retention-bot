/**
 * Resolve whether a scan should stay dry-run.
 * `forceLive` (e.g. `!retain run --live`) overrides the global DRY_RUN env.
 */
export function resolveEffectiveDryRun({globalDryRun = false, dryRun = false, forceLive = false} = {}) {
  if (forceLive) return false;
  return Boolean(globalDryRun) || Boolean(dryRun);
}
