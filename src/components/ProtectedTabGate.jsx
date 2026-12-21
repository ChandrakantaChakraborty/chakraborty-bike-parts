import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';

export const SENSITIVE_TABS = new Set(['parts', 'logs', 'ai']);

export function isOwnerOrSuperAdmin(profile, isOwner) {
  const role = String(profile?.role || '').trim().toLowerCase();
  return (
    Boolean(isOwner) ||
    role === 'owner' ||
    role === 'super_admin' ||
    role === 'superadmin' ||
    role === 'admin'
  );
}

export function TabPasswordModal({
  open,
  targetTab,
  onCancel,
  onSuccess,
}) {
  const { profile } = useAuth();
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setPassword('');
      setErrorMsg('');
      setChecking(false);
    }
  }, [open, targetTab]);

  if (!open) return null;

  const labelMap = {
    parts: 'Parts',
    logs: 'Logs',
    ai: 'AI',
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    const entered = String(password || '').trim();
    const email = String(profile?.email || '').trim();

    if (!email) {
      setErrorMsg('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।');
      return;
    }
    if (!entered) {
      setErrorMsg('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।');
      return;
    }

    setChecking(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: entered,
      });

      if (error) {
        setErrorMsg('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।');
        return;
      }

      setPassword('');
      onSuccess?.(targetTab);
    } catch {
      setErrorMsg('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      <form
        onSubmit={handleVerify}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                এই সেকশনে প্রবেশ করতে Owner / Superadmin পাসওয়ার্ড দিন
              </h3>
              <p className="text-xs text-slate-500">
                ট্যাব: <strong>{labelMap[targetTab] || targetTab}</strong> •{' '}
                {profile?.full_name || profile?.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <input
            type="password"
            autoFocus
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (errorMsg) setErrorMsg('');
            }}
            placeholder="Owner / Superadmin পাসওয়ার্ড"
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
          />

          {errorMsg && (
            <p className="text-xs font-bold text-rose-600">{errorMsg}</p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Lock className="h-3.5 w-3.5" />
              {checking ? 'যাচাই হচ্ছে...' : 'প্রবেশ করুন'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
