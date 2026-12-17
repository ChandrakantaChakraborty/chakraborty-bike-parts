import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { verifyOwnerPassword } from '../utils/ownerDeleteGuard';

export function OwnerPasswordModal({
  title = 'Owner পাসওয়ার্ড দিন',
  description = 'এই ডেটা স্থায়ীভাবে ডিলিট করতে চাইলে Owner পাসওয়ার্ড দিয়ে কনফার্ম করুন।',
  onConfirm,
  onClose,
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    const check = await verifyOwnerPassword(password);
    if (!check.ok) {
      setError(check.error);
      setSubmitting(false);
      return;
    }

    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err?.message || 'ডিলিট করা যায়নি।');
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Lock className="h-4 w-4 text-rose-600" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600">{description}</p>

        <input
          type="password"
          placeholder="Owner পাসওয়ার্ড লিখুন"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          autoFocus
        />

        {error && (
          <p className="text-xs font-semibold text-rose-700">{error}</p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            বাতিল
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {submitting ? 'যাচাই ও ডিলিট হচ্ছে...' : 'কনফার্ম ও ডিলিট'}
          </button>
        </div>
      </form>
    </div>
  );
}
