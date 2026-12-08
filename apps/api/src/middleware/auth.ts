import type { NextFunction, Request, Response } from 'express';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from './errorHandler.js';

export type UserRole = 'student' | 'finder' | 'moderator' | 'admin';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  institutionId: string;
  campusId: string | null;
  isSuspended: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      accessToken?: string;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication token is required.', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('Authentication token is empty.', 401, 'UNAUTHORIZED');
    }

    const supabase = getSupabaseAdmin();
    const { data: userData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !userData?.user) {
      throw new AppError('Invalid or expired authentication token.', 401, 'UNAUTHORIZED');
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, institution_id, campus_id, is_suspended')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileError) {
      throw new AppError('Failed to verify user profile.', 500, 'PROFILE_FETCH_FAILED');
    }

    if (!profile) {
      throw new AppError(
        'User profile not initialized. Complete profile registration via POST /api/v1/auth/profile.',
        403,
        'PROFILE_REQUIRED'
      );
    }

    if (profile.is_suspended) {
      throw new AppError('Your account has been suspended by an institution administrator.', 403, 'ACCOUNT_SUSPENDED');
    }

    req.accessToken = token;
    req.user = {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role as UserRole,
      institutionId: profile.institution_id,
      campusId: profile.campus_id,
      isSuspended: profile.is_suspended,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAuthAllowNoProfile(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication token is required.', 401, 'UNAUTHORIZED');
    }
    const token = authHeader.slice(7).trim();
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      throw new AppError('Invalid or expired authentication token.', 401, 'UNAUTHORIZED');
    }
    req.accessToken = token;
    req.user = {
      id: data.user.id,
      email: data.user.email ?? '',
      fullName: (data.user.user_metadata?.full_name as string) ?? '',
      role: 'student',
      institutionId: '',
      campusId: null,
      isSuspended: false,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN'));
      return;
    }
    next();
  };
}
