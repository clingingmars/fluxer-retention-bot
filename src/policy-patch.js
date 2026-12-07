/**
 * Build the upsert patch for `add` / `set`.
 * Defaults for enabled/skipPinned are only seeded when creating a new policy,
 * so `set` does not wipe prior pins/disable settings.
 */
export function buildRetainPolicyPatch({existing, retain, label = null, updatedAt, updatedBy}) {
  const patch = {
    retain,
    label,
    updatedAt,
    updatedBy,
  };
  if (!existing) {
    patch.enabled = true;
    patch.skipPinned = true;
  }
  return patch;
}
