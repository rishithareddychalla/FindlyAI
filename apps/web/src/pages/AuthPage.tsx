import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import type { Institution } from '@/types';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile, needsProfileSetup, supabaseConfigured, refreshProfile } = useAuth();

  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : searchParams.get('mode') === 'forgot' ? 'forgot' : 'signin';
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'profile'>(
    searchParams.get('setup') === 'profile' || needsProfileSetup ? 'profile' : initialMode
  );

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [institutionId, setInstitutionId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [department, setDepartment] = useState('');
  const [preferredRole, setPreferredRole] = useState<'student' | 'finder'>('student');

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: instData } = useQuery({
    queryKey: ['public-institutions'],
    queryFn: () => api.get<{ institutions: Institution[] }>('/campuses/institutions', { skipAuth: true }),
    enabled: supabaseConfigured,
    retry: false,
  });

  const institutions = instData?.institutions ?? [];
  const selectedInst = institutions.find((i) => i.id === institutionId) ?? institutions[0];
  const campuses = selectedInst?.campuses ?? [];

  useEffect(() => {
    if (institutions.length > 0 && !institutionId) {
      setInstitutionId(institutions[0].id);
      if (institutions[0].campuses?.[0]) {
        setCampusId(institutions[0].campuses[0].id);
      }
    }
  }, [institutions, institutionId]);

  useEffect(() => {
    if (user && profile) {
      const nextPath = searchParams.get('next') || '/dashboard';
      navigate(nextPath, { replace: true });
    } else if (user && needsProfileSetup) {
      setMode('profile');
    }
  }, [user, profile, needsProfileSetup, navigate, searchParams]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setSubmitting(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({ email, password });
      if (authErr) throw authErr;
      await refreshProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const { data, error: authErr } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: `${window.location.origin}/auth`,
        },
      });
      if (authErr) throw authErr;

      if (data.session) {
        await api.post('/auth/profile', {
          fullName,
          institutionId: institutionId || undefined,
          campusId: campusId || undefined,
          inviteCode: inviteCode || undefined,
          department: department || undefined,
          preferredRole,
        });
        await refreshProfile();
      } else {
        setInfo('Account created! Please check your email to verify your address, then sign in.');
        setMode('signin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth`,
      });
      if (resetErr) throw resetErr;
      setInfo('Password reset link sent to your email if an account exists.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.post('/auth/profile', {
        fullName: fullName || user?.user_metadata?.full_name || email.split('@')[0] || 'Campus User',
        institutionId: institutionId || undefined,
        campusId: campusId || undefined,
        inviteCode: inviteCode || undefined,
        department: department || undefined,
        preferredRole,
      });
      await refreshProfile();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Profile setup failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <Link to="/" className="flex items-center justify-center gap-2.5">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white shadow-lg">
            <Sparkles className="h-5 w-5" />
          </div>
          <span className="text-xl font-bold tracking-tight">Findly AI</span>
        </Link>

        {!supabaseConfigured && (
          <Card className="border-amber-500/40 bg-amber-500/10">
            <CardContent className="p-4 flex gap-3 text-xs">
              <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold text-amber-300">Supabase Auth Not Configured</p>
                <p className="text-muted-foreground">
                  Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
                  <code>apps/web/.env</code> and restart Vite to enable authentication and persistence.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <Card className="border-border/90 shadow-xl">
          <CardHeader>
            <CardTitle>
              {mode === 'signin'
                ? 'Sign in to Findly AI'
                : mode === 'signup'
                  ? 'Create campus account'
                  : mode === 'forgot'
                    ? 'Reset password'
                    : 'Complete your campus profile'}
            </CardTitle>
            <CardDescription>
              {mode === 'profile'
                ? 'Link your account to your university or institution.'
                : 'Institution-verified access for lost & found intelligence.'}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                {error}
              </div>
            )}
            {info && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                {info}
              </div>
            )}

            {mode === 'signin' && (
              <form onSubmit={handleSignIn} className="space-y-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">Campus Email</label>
                  <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@campus.edu" />
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Password</label>
                  <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
                </div>
                <Button type="submit" className="w-full" disabled={submitting || !supabaseConfigured}>
                  {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
                <div className="flex items-center justify-between text-xs pt-2">
                  <button type="button" className="text-primary hover:underline" onClick={() => setMode('forgot')}>
                    Forgot password?
                  </button>
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setMode('signup')}>
                    Need an account? Sign up
                  </button>
                </div>
              </form>
            )}

            {(mode === 'signup' || mode === 'profile') && (
              <form onSubmit={mode === 'signup' ? handleSignUp : handleCompleteProfile} className="space-y-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">Full Name</label>
                  <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Rivera" />
                </div>
                {mode === 'signup' && (
                  <>
                    <div>
                      <label className="text-xs font-medium mb-1 block">Institutional Email</label>
                      <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@campus.edu" />
                    </div>
                    <div>
                      <label className="text-xs font-medium mb-1 block">Password</label>
                      <Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 6 characters" />
                    </div>
                  </>
                )}
                {institutions.length > 0 && (
                  <div>
                    <label className="text-xs font-medium mb-1 block">Institution</label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                      value={institutionId}
                      onChange={(e) => {
                        setInstitutionId(e.target.value);
                        const inst = institutions.find((i) => i.id === e.target.value);
                        setCampusId(inst?.campuses?.[0]?.id ?? '');
                      }}
                    >
                      {institutions.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {campuses.length > 0 && (
                  <div>
                    <label className="text-xs font-medium mb-1 block">Campus</label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                      value={campusId}
                      onChange={(e) => setCampusId(e.target.value)}
                    >
                      {campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium mb-1 block">Invite Code (optional)</label>
                    <Input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} placeholder="CAMPUS2026" />
                  </div>
                  <div>
                    <label className="text-xs font-medium mb-1 block">Role</label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-surface/60 px-3 text-sm"
                      value={preferredRole}
                      onChange={(e) => setPreferredRole(e.target.value as 'student' | 'finder')}
                    >
                      <option value="student">Student</option>
                      <option value="finder">Finder / Staff</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium mb-1 block">Department (optional)</label>
                  <Input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Computer Science" />
                </div>
                <Button type="submit" className="w-full" disabled={submitting || !supabaseConfigured}>
                  {submitting ? 'Saving...' : mode === 'signup' ? 'Create Account' : 'Save Campus Profile'}
                </Button>
                {mode === 'signup' && (
                  <button
                    type="button"
                    className="w-full text-center text-xs text-muted-foreground hover:text-foreground pt-1"
                    onClick={() => setMode('signin')}
                  >
                    Already have an account? Sign in
                  </button>
                )}
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-3">
                <div>
                  <label className="text-xs font-medium mb-1 block">Email</label>
                  <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@campus.edu" />
                </div>
                <Button type="submit" className="w-full" disabled={submitting || !supabaseConfigured}>
                  {submitting ? 'Sending...' : 'Send Reset Link'}
                </Button>
                <button
                  type="button"
                  className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setMode('signin')}
                >
                  Back to Sign in
                </button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
