import React, { useState } from 'react';
import { supabase } from '../supabaseClient.js';

interface SignUpProps {
  onSwitchToSignIn?: () => void;
  onSignUpSuccess?: (email: string) => void;
}

export const SignUp: React.FC<SignUpProps> = ({ onSwitchToSignIn, onSignUpSuccess }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const trimmedEmail = email.trim();
    const trimmedName = fullName.trim();

    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: trimmedName
          ? {
              data: {
                full_name: trimmedName,
              },
            }
          : undefined,
      });

      if (signUpError) {
        setError(signUpError.message);
        return;
      }

      // Ensure the user is not auto-logged in even if email confirmation is disabled
      if (data.session) {
        await supabase.auth.signOut();
      }

      const params = new URLSearchParams({
        signup: 'success',
        email: trimmedEmail,
      });
      const loginUrl = `/login?${params.toString()}`;

      if (onSignUpSuccess) {
        window.history.replaceState({}, '', loginUrl);
        onSignUpSuccess(trimmedEmail);
      } else {
        window.location.assign(loginUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="signup-name" className="block text-xs font-medium text-[#334155]">
            Full Name
          </label>
          <input
            id="signup-name"
            type="text"
            required
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Your full name"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="signup-email" className="block text-xs font-medium text-[#334155]">
            Email
          </label>
          <input
            id="signup-email"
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
          <label htmlFor="signup-password" className="block text-xs font-medium text-[#334155]">
            Password
          </label>
          <input
            id="signup-password"
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Create a password (min. 6 characters)"
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-slate-400 focus:border-[#0D9488] focus:outline-none focus:ring-2 focus:ring-[#0D9488]/20"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#0D9488] hover:bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
        >
          {loading ? 'Creating account...' : 'Create an Account'}
        </button>
      </form>

      {error && (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      )}

      {onSwitchToSignIn && (
        <p className="text-center text-xs text-[#64748B]">
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToSignIn}
            className="font-semibold text-[#0D9488] hover:underline cursor-pointer"
          >
            Sign In
          </button>
        </p>
      )}
    </div>
  );
};

export default SignUp;
