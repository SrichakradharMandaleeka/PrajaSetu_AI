import type { Request, Response, NextFunction } from 'express';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  createSupabaseAnonClient,
  createSupabaseForToken,
  isMissingSchemaError,
} from '../../server/supabaseServer.ts';

export type GovRole = 'citizen' | 'government_officer' | 'department_head' | 'super_admin';

export interface ProfileRow {
  id: string;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: string;
  departmentId: string | null;
  district: string | null;
  constituency: string | null;
  jurisdiction: string | null;
  preferredLanguage: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthRequest extends Request {
  supabaseUser?: User;
  accessToken?: string;
  sb?: SupabaseClient;
  profile?: ProfileRow;
}

export function isStaffRole(role: string): boolean {
  return role === 'government_officer' || role === 'department_head' || role === 'super_admin';
}

export function isAdminRole(role: string): boolean {
  return role === 'department_head' || role === 'super_admin';
}

interface DbProfileRecord {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  role: string;
  department_id: string | null;
  district: string | null;
  constituency: string | null;
  jurisdiction: string | null;
  preferred_language: string | null;
  is_active: boolean | null;
  created_at: string;
  updated_at: string;
}

function mapDbProfile(row: DbProfileRecord): ProfileRow {
  return {
    id: row.id,
    uid: row.id,
    email: row.email,
    fullName: row.full_name?.trim() || row.email.split('@')[0] || 'Citizen',
    phone: row.phone ?? null,
    role: row.role || 'citizen',
    departmentId: row.department_id ?? null,
    district: row.district ?? null,
    constituency: row.constituency ?? null,
    jurisdiction: row.jurisdiction ?? null,
    preferredLanguage: row.preferred_language || 'english',
    isActive: row.is_active ?? true,
    createdAt: new Date(row.created_at || Date.now()),
    updatedAt: new Date(row.updated_at || Date.now()),
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const anon = createSupabaseAnonClient();
    const { data: userData, error: userErr } = await anon.auth.getUser(token);
    if (userErr || !userData.user) {
      res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
      return;
    }

    const sb = createSupabaseForToken(token);
    const { data: profileData, error: profErr } = await sb.rpc('ensure_my_profile');

    if (profErr) {
      if (isMissingSchemaError(profErr)) {
        res.status(503).json({
          error:
            'PrajaSetu database tables are not created yet. Run supabase/schema.sql in your Supabase SQL Editor.',
          code: 'SCHEMA_SETUP_REQUIRED',
        });
        return;
      }
      console.error('[auth] ensure_my_profile failed:', profErr);
      res.status(500).json({ error: 'Could not synchronize user profile. Please try again.' });
      return;
    }

    const row = Array.isArray(profileData) ? profileData[0] : profileData;
    if (!row) {
      res.status(500).json({ error: 'Could not load user profile.' });
      return;
    }

    const profile = mapDbProfile(row as DbProfileRecord);
    if (!profile.isActive) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    req.supabaseUser = userData.user;
    req.accessToken = token;
    req.sb = sb;
    req.profile = profile;
    next();
  } catch (error) {
    console.error('[auth] Supabase token verification error:', error);
    res.status(401).json({ error: 'Invalid or expired sign-in session. Please sign in again.' });
  }
};

export function requireRoles(...allowedRoles: GovRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    void requireAuth(req, res, () => {
      const role = req.profile?.role as GovRole | undefined;
      if (!role || !allowedRoles.includes(role)) {
        res.status(403).json({
          error: 'You do not have permission to access this administrative action.',
        });
        return;
      }
      next();
    });
  };
}

export function canViewGrievance(
  profile: ProfileRow,
  grievance: { citizenId: string; departmentId: string | null; assignedOfficerId: string | null; district?: string | null }
): boolean {
  if (profile.role === 'super_admin') return true;
  if (profile.role === 'citizen') return grievance.citizenId === profile.id;
  if (profile.role === 'department_head') {
    return Boolean(profile.departmentId && grievance.departmentId === profile.departmentId);
  }
  if (profile.role === 'government_officer') {
    const scope = (profile.jurisdiction || profile.district || '').trim().toLowerCase();
    const gDistrict = (grievance.district || '').trim().toLowerCase();
    return (
      grievance.assignedOfficerId === profile.id ||
      Boolean(profile.departmentId && grievance.departmentId === profile.departmentId) ||
      Boolean(scope && gDistrict && scope === gDistrict)
    );
  }
  return false;
}

export function canManageGrievance(
  profile: ProfileRow,
  grievance: { departmentId: string | null; assignedOfficerId: string | null; district?: string | null }
): boolean {
  if (profile.role === 'super_admin') return true;
  if (profile.role === 'department_head') {
    return Boolean(profile.departmentId && grievance.departmentId === profile.departmentId);
  }
  if (profile.role === 'government_officer') {
    const scope = (profile.jurisdiction || profile.district || '').trim().toLowerCase();
    const gDistrict = (grievance.district || '').trim().toLowerCase();
    return (
      grievance.assignedOfficerId === profile.id ||
      Boolean(profile.departmentId && grievance.departmentId === profile.departmentId) ||
      Boolean(scope && gDistrict && scope === gDistrict)
    );
  }
  return false;
}
