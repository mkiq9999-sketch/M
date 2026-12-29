import type { Request } from 'express';

/**
 * Extensible fine-grained permission actions.
 * New actions can be added here without rewriting role checks.
 */
export const PERMISSION_ACTIONS = [
  'read',
  'create',
  'update',
  'delete',
  'manage',
  'share',
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/**
 * Protected resource domains.
 */
export const PERMISSION_RESOURCES = [
  'templates',
  'letters',
  'vehicles',
  'memory',
  'staff',
  'history',
  'generate',
  'users',
  'settings',
] as const;

export type PermissionResource = (typeof PERMISSION_RESOURCES)[number];

export type Permission = `${PermissionResource}:${PermissionAction}` | '*:*';

export const OWNER_WILDCARD_PERMISSION: Permission = '*:*';

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_RESOURCES.flatMap(
  (resource) => PERMISSION_ACTIONS.map((action) => `${resource}:${action}` as Permission),
);

const VALID_PERMISSION_SET = new Set<string>([
  OWNER_WILDCARD_PERMISSION,
  ...ALL_PERMISSIONS,
]);

/**
 * Zero-trust default: newly created standard users receive NO permissions
 * until the owner explicitly grants them.
 */
export const STANDARD_DEFAULT_PERMISSIONS: readonly Permission[] = [];

export type ResourceVisibility = 'private' | 'shared';

export interface OwnedResource {
  ownerId?: string;
  createdBy?: string;
  visibility?: ResourceVisibility;
  sharedWith?: string[];
}

export interface AuthSubject {
  userId: string;
  username: string;
  role: 'owner' | 'standard';
  permissions: readonly Permission[];
}

export const LEGACY_OWNER_SENTINEL = '__legacy_owner__';

export function isValidPermission(value: unknown): value is Permission {
  return typeof value === 'string' && VALID_PERMISSION_SET.has(value);
}

/**
 * Filters and deduplicates an untrusted permissions list.
 * Non-owners are never allowed to receive the wildcard '*:*' grant directly.
 */
export function sanitizePermissions(
  raw: unknown,
  allowWildcard = false,
): Permission[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<Permission>();
  for (const item of raw) {
    if (!isValidPermission(item)) continue;
    if (item === OWNER_WILDCARD_PERMISSION && !allowWildcard) continue;
    out.add(item);
  }
  return Array.from(out);
}

/**
 * Evaluates whether an authenticated subject holds a specific permission.
 * Fails closed: returns false if no explicit grant matches.
 */
export function hasPermission(
  subject: AuthSubject | null | undefined,
  required: Permission,
): boolean {
  if (!subject) return false;
  if (subject.role === 'owner') return true;
  if (subject.permissions.includes(OWNER_WILDCARD_PERMISSION)) return true;
  if (subject.permissions.includes(required)) return true;
  const [resource] = required.split(':') as [PermissionResource, PermissionAction];
  // Explicit '<resource>:manage' grants all actions on that same resource only
  if (subject.permissions.includes(`${resource}:manage` as Permission)) {
    return true;
  }
  return false;
}

export function resolveEffectiveOwnerId(resource: OwnedResource): string {
  if (typeof resource.ownerId === 'string' && resource.ownerId.trim().length > 0) {
    return resource.ownerId.trim();
  }
  if (typeof resource.createdBy === 'string' && resource.createdBy.trim().length > 0) {
    return resource.createdBy.trim();
  }
  return LEGACY_OWNER_SENTINEL;
}

export function isResourceOwner(subject: AuthSubject, resource: OwnedResource): boolean {
  const ownerId = resolveEffectiveOwnerId(resource);
  if (ownerId === subject.userId) return true;
  if (ownerId === LEGACY_OWNER_SENTINEL && subject.role === 'owner') return true;
  return false;
}

export function isExplicitlySharedWith(
  subject: AuthSubject,
  resource: OwnedResource,
): boolean {
  if (resource.visibility !== 'shared') return false;
  if (!Array.isArray(resource.sharedWith)) return false;
  return (
    resource.sharedWith.includes('*') || resource.sharedWith.includes(subject.userId)
  );
}

export function canReadResource(
  subject: AuthSubject,
  resource: OwnedResource,
  permissionResource: PermissionResource,
): boolean {
  if (!hasPermission(subject, `${permissionResource}:read`)) return false;
  if (subject.role === 'owner') return true;
  if (isResourceOwner(subject, resource)) return true;
  return isExplicitlySharedWith(subject, resource);
}

export function canUpdateResource(
  subject: AuthSubject,
  resource: OwnedResource,
  permissionResource: PermissionResource,
): boolean {
  if (!hasPermission(subject, `${permissionResource}:update`)) return false;
  if (subject.role === 'owner') return true;
  return isResourceOwner(subject, resource);
}

export function canDeleteResource(
  subject: AuthSubject,
  resource: OwnedResource,
  permissionResource: PermissionResource,
): boolean {
  if (!hasPermission(subject, `${permissionResource}:delete`)) return false;
  if (subject.role === 'owner') return true;
  return isResourceOwner(subject, resource);
}

export function canShareResource(
  subject: AuthSubject,
  resource: OwnedResource,
  permissionResource: PermissionResource,
): boolean {
  if (!hasPermission(subject, `${permissionResource}:share`)) return false;
  if (subject.role === 'owner') return true;
  return isResourceOwner(subject, resource);
}

/**
 * Checks whether a client request attempted to spoof or override another user's identity
 * via body or query parameters (e.g., user_id, userId, ownerId, createdBy, targetUserId).
 */
const IDENTITY_PARAM_KEYS = [
  'user_id',
  'userId',
  'ownerId',
  'owner_id',
  'createdBy',
  'created_by',
  'targetUserId',
  'target_user_id',
] as const;

export function detectClientOwnerTampering(
  req: Request,
  authenticatedUserId: string,
): string | null {
  const sources: Array<Record<string, unknown> | undefined> = [
    req.query && typeof req.query === 'object'
      ? (req.query as Record<string, unknown>)
      : undefined,
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : undefined,
  ];

  for (const src of sources) {
    if (!src) continue;
    for (const key of IDENTITY_PARAM_KEYS) {
      if (!(key in src)) continue;
      const val = src[key];
      if (val === undefined || val === null || val === '') continue;
      if (typeof val !== 'string' || val.trim() !== authenticatedUserId) {
        return key;
      }
    }
  }
  return null;
}

export function buildPermissionCatalog(): Array<{
  permission: Permission;
  resource: PermissionResource;
  action: PermissionAction;
}> {
  return ALL_PERMISSIONS.map((permission) => {
    const [resource, action] = permission.split(':') as [
      PermissionResource,
      PermissionAction,
    ];
    return { permission, resource, action };
  });
}
