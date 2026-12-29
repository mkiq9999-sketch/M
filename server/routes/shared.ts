import type { Request, Response } from 'express';
import { loadUsers } from '../auth.ts';
import { detectClientOwnerTampering, type AuthSubject } from '../permissions.ts';

/**
 * Rejects any attempt to spoof another user's ID in query/body parameters.
 */
export function rejectOwnerTampering(
  req: Request,
  res: Response,
  authUser: AuthSubject,
): boolean {
  const tamperedKey = detectClientOwnerTampering(req, authUser.userId);
  if (tamperedKey) {
    res.status(403).json({
      error: `غير مسموح بتمرير معرف مستخدم مختلف (${tamperedKey}).`,
    });
    return true;
  }
  return false;
}

export function sanitizeSharedWithInput(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const validUserIds = new Set(loadUsers().map((u) => u.id));
  const out = new Set<string>();
  for (const item of raw.slice(0, 100)) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed === '*' || validUserIds.has(trimmed)) {
      out.add(trimmed);
    }
  }
  return Array.from(out);
}
