import React, { useEffect } from 'react';
import { Eye, LogIn, UserPlus } from 'lucide-react';
import { GovernmentPortal } from './components/GovernmentPortal';
import { Navbar } from './components/Navbar';
import { UnifiedAuthGate } from './components/UnifiedAuthGate';
import { UnifiedCitizenPortal } from './components/UnifiedCitizenPortal';
import { AppProvider } from './context/AppContext';
import { PlatformProvider, usePlatform } from './context/PlatformContext';

const AppShell: React.FC = () => {
  const { supabaseUser, profile, isGuestMode, authLoading, activePortal, exitGuestToAuth } =
    usePlatform();

  const isLoginRoute = window.location.pathname === '/login';
  const hasSession = Boolean(supabaseUser || profile || isGuestMode);
  const showGuestBanner = Boolean(isGuestMode && !profile && !supabaseUser);

  useEffect(() => {
    if (authLoading) return;
    if (hasSession && isLoginRoute) {
      window.history.replaceState({}, '', '/');
    }
  }, [authLoading, hasSession, isLoginRoute]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#0D9488] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#64748B]">Loading PrajaSetu AI…</p>
        </div>
      </div>
    );
  }

  if (!hasSession) {
    return <UnifiedAuthGate />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7FA] text-[#172B4D]">
      <Navbar />
      {showGuestBanner && (
        <div className="no-print bg-[#102A43] text-white border-b border-slate-700">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-teal-300 shrink-0" />
              <span>
                <strong>Guest Demo Mode</strong> · Exploring with sample data only. Real complaints,
                officer actions, and confidential records are disabled.
              </span>
            </div>
            {activePortal === 'government' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exitGuestToAuth('government', 'signin')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => exitGuestToAuth('government', 'signup')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold whitespace-nowrap shrink-0 border border-white/20 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 text-teal-300" />
                  Create an Account
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => exitGuestToAuth(activePortal)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                Login / Register
              </button>
            )}
          </div>
        </div>
      )}
      <main className="flex-1">
        {activePortal === 'citizen' ? <UnifiedCitizenPortal /> : <GovernmentPortal />}
      </main>
      <footer className="no-print border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B]">
          <p className="font-medium text-[#102A43]">
            PrajaSetu AI · Unified Citizen &amp; Government Platform
          </p>
          <p>
            Andhra Pradesh · Advisory AI guidance ·{' '}
            {showGuestBanner
              ? 'Guest Demo Mode displays fictional sample records only'
              : 'Connected to shared Supabase governance portal'}
          </p>
        </div>
      </footer>
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <PlatformProvider>
        <AppShell />
      </PlatformProvider>
    </AppProvider>
  );
}

export default App;
