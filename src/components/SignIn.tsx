import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';

interface SignInProps {
  onSwitchToSignUp?: () => void;
  initialEmail?: string;
  signupSuccess?: boolean;
  onSuccessRedirect?: () => void;
}

export const SignIn: React.FC<SignInProps> = ({
  onSwitchToSignUp,
  initialEmail = '',
  signupSuccess = false,
  onSuccessRedirect,
}) => {
  const [email, setEmail] = useState(() => {
    if (initialEmail) return initialEmail;
    const params = new URLSearchParams(window.location.search);
    return params.get('email') ?? '';
  });
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [showSignupSuccess, setShowSignupSuccess] = useState(() => {
    if (signupSuccess) return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('signup') === 'success';
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialEmail) {
      setEmail(initialEmail);
    }
  }, [initialEmail]);

  useEffect(() => {
    if (signupSuccess) {
      setShowSignupSuccess(true);
      setMode('login');
    }
  }, [signupSuccess]);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setMode('reset');
        setError(null);
        setNotice('Enter your new password below to finish resetting your account.');
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        return;
      }

      if (!data.session) {
        setError('Check your email and confirm your account before logging in.');
        return;
      }

      if (onSuccessRedirect) {
        onSuccessRedirect();
      } else {
        window.location.assign('/');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const redirectTo = `${window.location.origin}/login`;
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setNotice('Password reset link sent. Check your email inbox to choose a new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    setLoading(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      setNewPassword('');
      setMode('login');
      setNotice('Your password has been updated. You can sign in now.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'forgot') {
    return (
      <div className="space-y-4">
        <p className="text-xs text-[#64748B]">
          Enter your registered email and we will send you a password reset link.
        </p>

        {notice && (
          <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800" role="status">
            {notice}
          </div>
        )}

        <form onSubmit={handleForgotPassword} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="reset-email" className="block text-xs font-medium text-[#334155]">
              Email
            </label>
            <input
              id="reset-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#0D9488] hover:bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Sending link...' : 'Send Reset Link'}
          </button>
        </form>

        {error && (
          <p className="text-xs text-red-600" role="alert">
            {error}
          </p>
        )}

        <p className="text-center text-xs text-[#64748B]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setNotice(null);
            }}
            className="font-semibold text-[#0D9488] hover:underline cursor-pointer"
          >
            Back to Sign In
          </button>
        </p>
      </div>
    );
  }

  if (mode === 'reset') {
    return (
      <div className="space-y-4">
        {notice && (
          <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800" role="status">
            {notice}
          </div>
        )}

        <form onSubmit={handleUpdatePassword} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="new-password" className="block text-xs font-medium text-[#334155]">
              New Password
            </label>
            <input
              id="new-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#0D9488] hover:bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Updating...' : 'Update Password'}
          </button>
        </form>

        {error && (
          <p className="text-xs text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showSignupSuccess && (
        <div
          className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800"
          role="status"
        >
          Check your email and confirm your account before logging in.
        </div>
      )}

      {notice && (
        <div
          className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800"
          role="status"
        >
          {notice}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="signin-email" className="block text-xs font-medium text-[#334155]">
            Email
          </label>
          <input
            id="signin-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label htmlFor="signin-password" className="block text-xs font-medium text-[#334155]">
              Password
            </label>
            <button
              type="button"
              onClick={() => {
                setMode('forgot');
                setError(null);
                setNotice(null);
              }}
              className="text-[11px] font-medium text-[#0D9488] hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
          <input
            id="signin-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#0D9488] hover:bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
        >
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
      </form>

      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}

      {onSwitchToSignUp && (
        <p className="text-center text-xs text-[#64748B]">
          Don&apos;t have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToSignUp}
            className="font-semibold text-[#0D9488] hover:underline cursor-pointer"
          >
            Sign Up
          </button>
        </p>
      )}
    </div>
  );
};

export default SignIn;
