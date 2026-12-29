import React from 'react';
import { Bell, LogIn, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import { usePlatform, type UnifiedPortal } from '../context/PlatformContext';
import { BrandLogo } from './BrandLogo';

const ROLE_LABEL: Record<string, string> = {
  citizen: 'Citizen',
  government_officer: 'Gov Officer',
  department_head: 'Dept Head',
  super_admin: 'Super Admin (Govt + Citizen)',
};

export const Navbar: React.FC = () => {
  const {
    profile,
    supabaseUser,
    isGuestMode,
    activePortal,
    setActivePortal,
    setSelectedGrievanceId,
    notifications,
    markNotificationsRead,
    exitGuestToAuth,
    signOutUser,
  } = usePlatform();
  const [notifOpen, setNotifOpen] = React.useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const isGuestOnly = Boolean(isGuestMode && !profile && !supabaseUser);
  const isSignedIn = Boolean(profile || supabaseUser || isGuestMode);
  const displayName = profile?.fullName || supabaseUser?.email || (isGuestOnly ? 'Guest Demo' : 'Citizen');
  const displayRole = profile
    ? ROLE_LABEL[profile.role] || profile.role
    : isGuestOnly
      ? 'Guest Demo Mode'
      : 'Citizen';

  const portals: Array<{ id: UnifiedPortal; label: string }> = [
    { id: 'citizen', label: 'Citizen Portal' },
    { id: 'government', label: 'Government Portal' },
  ];

  return (
    <header className="no-print sticky top-0 z-40 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 h-16">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setActivePortal('citizen');
              setSelectedGrievanceId(null);
            }}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandLogo className="w-8 h-8 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-[#102A43] hidden sm:inline">
              PrajaSetu AI
            </span>
          </button>

          {/* Portal Switcher */}
          <nav className="flex items-center gap-5 sm:gap-8 h-full" aria-label="Portals">
            {portals.map((portal) => {
              const isActive = activePortal === portal.id;
              return (
                <button
                  key={portal.id}
                  type="button"
                  onClick={() => {
                    setActivePortal(portal.id);
                    setSelectedGrievanceId(null);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full inline-flex items-center text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#102A43] font-semibold'
                      : 'text-slate-600 hover:text-[#102A43]'
                  }`}
                >
                  {portal.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-[#0D9488]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* User Controls */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {isSignedIn && (
              <>
                {(profile || isGuestOnly) && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setNotifOpen((v) => !v)}
                      aria-label="Notifications"
                      className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#102A43] transition-colors cursor-pointer"
                    >
                      <Bell className="w-4 h-4" />
                      {unreadCount > 0 && (
                        <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500" />
                      )}
                    </button>
                    {notifOpen && (
                      <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#102A43]">
                            {isGuestOnly ? 'Sample Notifications' : 'Notifications'} ({unreadCount} unread)
                          </span>
                          {unreadCount > 0 && (
                            <button
                              type="button"
                              onClick={() => void markNotificationsRead()}
                              className="text-[11px] font-medium text-[#0D9488] hover:underline cursor-pointer"
                            >
                              Mark all read
                            </button>
                          )}
                        </div>
                        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                          {notifications.length === 0 ? (
                            <p className="p-4 text-xs text-[#64748B] text-center">No notifications yet.</p>
                          ) : (
                            notifications.map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => {
                                  void markNotificationsRead(n.id);
                                  if (n.grievanceId) setSelectedGrievanceId(n.grievanceId);
                                  setNotifOpen(false);
                                }}
                                className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                                  n.read ? 'bg-white' : 'bg-teal-50/40'
                                }`}
                              >
                                <p className="text-xs font-semibold text-[#102A43]">{n.title}</p>
                                <p className="text-[11px] text-[#475569] mt-0.5 line-clamp-2">{n.message}</p>
                                <p className="text-[10px] text-[#94A3B8] mt-1">
                                  {new Date(n.createdAt).toLocaleString()}
                                </p>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {isGuestOnly ? (
                  activePortal === 'government' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => exitGuestToAuth('government', 'signin')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer shadow-xs transition-colors"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        Login
                      </button>
                      <button
                        type="button"
                        onClick={() => exitGuestToAuth('government', 'signup')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#102A43] text-[#102A43] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5 text-[#0D9488]" />
                        Create an Account
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => exitGuestToAuth(activePortal)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#102A43] hover:bg-[#1B3A57] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Login / Register
                    </button>
                  )
                ) : (
                  <>
                    <div className="hidden sm:flex flex-col items-end leading-tight">
                      <span className="text-xs font-semibold text-[#102A43] max-w-[160px] truncate">
                        {displayName}
                      </span>
                      <span className="text-[10px] font-medium text-[#0D9488]">{displayRole}</span>
                    </div>

                    {profile?.role === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActivePortal(activePortal === 'citizen' ? 'government' : 'citizen');
                          setSelectedGrievanceId(null);
                        }}
                        className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold transition-colors cursor-pointer"
                        title={activePortal === 'citizen' ? 'Switch to Government Portal' : 'Switch to Citizen Portal'}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                        <span>{activePortal === 'citizen' ? 'Govt Portal' : 'Citizen Portal'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void signOutUser()}
                      title="Sign out"
                      aria-label="Sign out"
                      className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-red-700 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
