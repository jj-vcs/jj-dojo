/**
 * An interface that returns whether a user has access to the currently
 * opened workspace. This is merely used to show which buttons to
 * enable/disable, not as a security feature.
 */
export interface Acl {
  isWorkspaceOwner(): boolean;
}
