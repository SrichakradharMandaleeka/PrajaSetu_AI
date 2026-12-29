import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Building2, Eye, LogIn, UserPlus, Users } from 'lucide-react';
import { usePlatform, type UnifiedPortal } from '../context/PlatformContext';
import { BrandLogo } from './BrandLogo';
import { SignIn } from './SignIn';
import { SignUp } from './SignUp';

export const UnifiedAuthGate: React.FC = () => {
  const { enterGuestMode, setActivePortal, activePortal, authMode, setAuthMode } = usePlatform();
  const [selectedPortal, setSelectedPortal] = useState<UnifiedPortal>(activePortal);
  const [prefilledEmail, setPrefilledEmail] = useState('');
  const [signupSuccess, setSignupSuccess] = useState(false);
  const authCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedPortal(activePortal);
  }, [activePortal]);

  const handleLoginPortalSwitch = (portal: UnifiedPortal) => {
    setSelectedPortal(portal);
    setActivePortal(portal);
    try {
      sessionStorage.setItem('prajasetu_preferred_portal', portal);
    } catch {
      // Ignore storage errors
    }
  };

  const focusAuthCard = (portal: UnifiedPortal = 'citizen', mode: 'signin' | 'signup' = 'signin') => {
    setSelectedPortal(portal);
    setActivePortal(portal);
    setAuthMode(mode);
    setSignupSuccess(false);
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col justify-center px-4 py-10">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Clear Brand Intro & Three Prominent Home Entry Points */}
        <div className="lg:col-span-6 space-y-6">
          <div className="flex items-center gap-3">
            <BrandLogo className="w-10 h-10 shrink-0" />
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#102A43]">
                PrajaSetu AI
              </h1>
              <p className="text-xs font-medium text-[#0D9488]">
                Citizen &amp; Government Grievance Platform · Andhra Pradesh
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight text-[#102A43]">
              Report civic issues and track them easily.
            </h2>
            <p className="text-sm sm:text-base text-[#475569] leading-relaxed max-w-lg">
              Speak or type in English, Telugu, or Tenglish. Explore the platform right away in{' '}
              <strong className="text-[#102A43]">Guest Demo Mode</strong> with sample data, or sign in
              for real citizen &amp; government services.
            </p>
          </div>

          {/* Three Clear Options */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488]">
              <Eye className="w-4 h-4 shrink-0" />
              <span>Public Demo Access · Guest Demo Mode</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => enterGuestMode('citizen')}
                className="flex flex-col items-start justify-between gap-2 p-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between w-full">
                  <Users className="w-5 h-5 shrink-0" />
                  <ArrowRight className="w-4 h-4 opacity-80" />
                </div>
                <div>
                  <span className="block text-sm font-bold leading-tight">Citizen Portal</span>
                  <span className="block text-[11px] text-teal-100 mt-0.5">
                    Guest Demo Mode
                  </span>
                </div>
              </button>

              <div className="flex flex-col justify-between gap-2.5 p-4 rounded-xl bg-[#102A43] text-white text-left transition-colors">
                <button
                  type="button"
                  onClick={() => enterGuestMode('government')}
                  className="flex flex-col items-start gap-1 w-full text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <Building2 className="w-5 h-5 shrink-0" />
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-300">Gov Portal</span>
                  </div>
                  <div>
                    <span className="block text-sm font-bold leading-tight">Government Portal</span>
                    <span className="block text-[11px] text-slate-300 mt-0.5">
                      Explore Guest Demo
                    </span>
                  </div>
                </button>
                <div className="pt-2 border-t border-white/15 grid grid-cols-2 gap-1.5 w-full">
                  <button
                    type="button"
                    onClick={() => focusAuthCard('government', 'signin')}
                    className="py-1 px-1.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-[11px] font-bold text-center cursor-pointer shadow-xs"
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => focusAuthCard('government', 'signup')}
                    className="py-1 px-1.5 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold text-center border border-white/20 cursor-pointer"
                  >
                    Create Account
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => focusAuthCard('citizen', 'signin')}
                className="flex flex-col items-start justify-between gap-2 p-4 rounded-xl bg-white border border-slate-300 hover:border-[#102A43] text-[#102A43] text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between w-full">
                  <LogIn className="w-5 h-5 text-[#0D9488] shrink-0" />
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                </div>
                <div>
                  <span className="block text-sm font-bold leading-tight">Login / Register</span>
                  <span className="block text-[11px] text-[#64748B] mt-0.5">
                    Real Citizen &amp; Officer Access
                  </span>
                </div>
              </button>
            </div>

            <p className="text-xs text-[#64748B]">
              Guest Demo Mode uses clearly labelled sample records only and never modifies real
              citizen complaints or confidential government data.
            </p>
          </div>
        </div>

        {/* Right: Login / Register Card */}
        <div ref={authCardRef} className="lg:col-span-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
            {/* Two clearly visible options: Login / Create an Account */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 gap-1">
              <button
                type="button"
                onClick={() => {
                  setSignupSuccess(false);
                  setAuthMode('signin');
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  authMode === 'signin'
                    ? 'bg-white text-[#102A43] shadow-xs'
                    : 'text-[#64748B] hover:text-[#102A43]'
                }`}
              >
                <LogIn className="w-4 h-4 text-[#0D9488]" />
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setSignupSuccess(false);
                  setAuthMode('signup');
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  authMode === 'signup'
                    ? 'bg-white text-[#102A43] shadow-xs'
                    : 'text-[#64748B] hover:text-[#102A43]'
                }`}
              >
                <UserPlus className="w-4 h-4 text-[#0D9488]" />
                Create an Account
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0D9488]">
                  {selectedPortal === 'government' ? 'Government Portal' : 'Citizen Portal'}
                </p>
                <h3 className="font-display text-xl font-bold text-[#102A43]">
                  {authMode === 'signin'
                    ? selectedPortal === 'government'
                      ? 'Government Officer Sign In'
                      : 'Citizen Sign In'
                    : selectedPortal === 'government'
                      ? 'Create Government Account'
                      : 'Create Citizen Account'}
                </h3>
              </div>

              <div className="inline-flex rounded-lg bg-slate-100 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => handleLoginPortalSwitch('citizen')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    selectedPortal === 'citizen'
                      ? 'bg-white text-[#102A43] shadow-xs'
                      : 'text-slate-600 hover:text-[#102A43]'
                  }`}
                >
                  Citizen
                </button>
                <button
                  type="button"
                  onClick={() => handleLoginPortalSwitch('government')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    selectedPortal === 'government'
                      ? 'bg-white text-[#102A43] shadow-xs'
                      : 'text-slate-600 hover:text-[#102A43]'
                  }`}
                >
                  Officer
                </button>
              </div>
            </div>

            {selectedPortal === 'government' ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-xs text-[#64748B]">
                <p>
                  {authMode === 'signin'
                    ? 'For authorized Government Officers, Department Heads, and Super Admins.'
                    : 'Register official email. Pre-authorized staff roles link automatically; first user can claim Super Admin.'}
                </p>
                <p className="text-[11px] text-[#0D9488] font-medium">
                  Note: Super Admin accounts hold dual access and can freely use both the Government Portal and Citizen Portal.
                </p>
              </div>
            ) : (
              <div className="text-xs text-[#64748B] flex items-center justify-between gap-2">
                <span>Citizen services for residents of Andhra Pradesh.</span>
                <span className="text-[11px] text-[#0D9488] font-medium hidden sm:inline">
                  Super Admins have citizen access enabled.
                </span>
              </div>
            )}

            {authMode === 'signin' ? (
              <SignIn
                initialEmail={prefilledEmail}
                signupSuccess={signupSuccess}
                onSuccessRedirect={() => {
                  window.location.assign('/');
                }}
                onSwitchToSignUp={() => {
                  setSignupSuccess(false);
                  setAuthMode('signup');
                }}
              />
            ) : (
              <SignUp
                onSwitchToSignIn={() => setAuthMode('signin')}
                onSignUpSuccess={(email) => {
                  setPrefilledEmail(email);
                  setSignupSuccess(true);
                  setAuthMode('signin');
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
