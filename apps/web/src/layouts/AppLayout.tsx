import { useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { AppHeader } from '@/components/findly/AppHeader';
import { AppSidebar } from '@/components/findly/AppSidebar';
import { LoadingSkeleton } from '@/components/findly/LoadingSkeleton';
import { useAuth } from '@/contexts/AuthContext';

export function AppLayout() {
  const { user, profile, loading, needsProfileSetup, supabaseConfigured } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-background p-8 max-w-4xl mx-auto">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!supabaseConfigured) {
    return <Navigate to="/auth" replace />;
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (needsProfileSetup || !profile) {
    return <Navigate to="/auth?setup=profile" replace />;
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <div className="hidden lg:block shrink-0">
        <div className="sticky top-0 h-screen">
          <AppSidebar />
        </div>
      </div>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-50 h-full">
            <AppSidebar onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader onMenuClick={() => setMobileNavOpen(true)} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
