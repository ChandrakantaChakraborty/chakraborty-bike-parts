import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  ClipboardCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Store,
  Lock,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

export default function BlindAudit({ onAuditLockChange }) {
  const { profile, isOwner } = useAuth();
  const role = String(profile?.role || '').toLowerCase();
  const isPrivileged =
    Boolean(isOwner) || role === 'owner' || role === 'super_admin';

  const [shift, setShift] = useState(null);
  const [audits, setAudits] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isShopOpen = shift?.status === 'OPEN';

  const hasPendingAudit = useMemo(() => {
    if (!isShopOpen || !profile?.id) return false;
    return audits.some(
      (a) =>
        a.assigned_user_id === profile.id &&
        String(a.status || '').toLowerCase() === 'pending'
    );
  }, [isShopOpen, profile?.id, audits]);

  useEffect(() => {
    if (typeof onAuditLockChange === 'function') {
      onAuditLockChange(isPrivileged && hasPendingAudit);
    }
    return () => {
      if (typeof onAuditLockChange === 'function') {
        onAuditLockChange(false);
      }
    };
  }, [isPrivileged, hasPendingAudit, onAuditLockChange]);

  const loadAudits = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    setError('');
    try {
      const { data: latestShift, error: shiftErr } = await supabase
        .from('shop_shifts')
        .select('*')
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (shiftErr) throw shiftErr;
      setShift(latestShift || null);

      if (!latestShift || latestShift.status !== 'OPEN') {
        setAudits([]);
        return;
      }

      let query = supabase
        .from('blind_audits')
        .select('*')
        .eq('shift_id', latestShift.id)
        .order('created_at', { ascending: true });

      if (!isPrivileged) {
        query = query.eq('assigned_user_id', profile.id);
      }

      const { data, error: auditErr } = await query;
      if (auditErr) throw auditErr;
      setAudits(data || []);
    } catch (err) {
      setError(err?.message || 'অডিট লিস্ট লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [profile?.id, isPrivileged]);

  useEffect(() => {
    loadAudits();
  }, [loadAudits]);

  const handleOpenShop = async () => {
    setShiftLoading(true);
    setError('');
    setMessage('');
    try {
      const { data: openedShift, error: rpcErr } = await supabase.rpc(
        'set_shop_shift_status',
        { p_action: 'OPEN' }
      );
      if (rpcErr) throw rpcErr;

      if (openedShift?.id) {
        const { error: genErr } = await supabase.rpc(
          'generate_daily_blind_audits',
          {
            p_shift_id: openedShift.id,
            p_per_user_count: 5,
            p_cooldown_days: 7,
          }
        );
        if (genErr) throw genErr;
      }

      setMessage('দোকান খোলা হয়েছে এবং আজকের আলাদা অডিট লিস্ট তৈরি হয়েছে।');
      await loadAudits();
    } catch (err) {
      setError(err?.message || 'দোকান খুলতে সমস্যা হয়েছে।');
    } finally {
      setShiftLoading(false);
    }
  };

  const handleCloseShop = async () => {
    const remaining = audits.filter(
      (a) => String(a.status || '').toLowerCase() === 'pending'
    );
    if (remaining.length > 0) {
      setError(
        `আগে বাকি ${remaining.length}টি অডিট জমা দিন, তারপর দোকান বন্ধ করুন।`
      );
      return;
    }

    setShiftLoading(true);
    setError('');
    setMessage('');
    try {
      const { error: closeErr } = await supabase.rpc('set_shop_shift_status', {
        p_action: 'CLOSE',
      });
      if (closeErr) throw closeErr;

      setMessage('দোকান বন্ধ করা হয়েছে। Audit Lock Mode খুলে গেছে।');
      await loadAudits();
    } catch (err) {
      setError(err?.message || 'দোকান বন্ধ করতে সমস্যা হয়েছে।');
    } finally {
      setShiftLoading(false);
    }
  };

  const handleSubmitCount = async (audit) => {
    const rawVal = counts[audit.id];
    if (rawVal === undefined || rawVal === '') {
      setError('আগে র‍্যাকে গোনা আসল সংখ্যাটা লিখুন।');
      return;
    }

    const counted = Number(rawVal);
    if (!Number.isFinite(counted) || counted < 0) {
      setError('সঠিক সংখ্যা লিখুন (0 বা তার বেশি)।');
      return;
    }

    setSubmittingId(audit.id);
    setError('');
    setMessage('');

    const expected = Number(audit.expected_stock ?? 0);
    const discrepancy = counted - expected;
    const status = discrepancy === 0 ? 'matched' : 'mismatch_alert';

    try {
      const { error: updateError } = await supabase
        .from('blind_audits')
        .update({
          counted_qty: counted,
          counted_stock: counted,
          discrepancy,
          counted_by: profile?.id,
          status,
          audited_by: profile?.id,
          audited_by_name: profile?.full_name || profile?.email || 'User',
          completed_at: new Date().toISOString(),
        })
        .eq('id', audit.id);

      if (updateError) throw updateError;

      await recordActivityLog({
        userId: profile?.id,
        userName: profile?.full_name,
        userRole: profile?.role,
        actionType: 'BLIND_AUDIT',
        entityType: 'blind_audits',
        entityId: audit.id,
        description: `${audit.part_name}: Counted ${counted} (${status})`,
        metadata: { expected, counted, discrepancy, status },
      });

      setMessage(
        status === 'matched'
          ? `"${audit.part_name}" একদম মিলে গেছে!`
          : `সতর্কতা! "${audit.part_name}"-এ গরমিল ধরা পড়েছে (Owner-কে অ্যালার্ট পাঠানো হয়েছে)।`
      );
      await loadAudits();
    } catch (err) {
      setError(err?.message || 'অডিট সেভ করা যায়নি।');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            আজকের ব্লাইন্ড অডিট
          </h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              isShopOpen
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            {isShopOpen ? 'Shop OPEN' : 'Shop CLOSED'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isShopOpen ? (
            <button
              type="button"
              disabled={shiftLoading}
              onClick={handleOpenShop}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {shiftLoading ? 'খুলছে...' : 'দোকান খুলুন'}
            </button>
          ) : (
            <button
              type="button"
              disabled={shiftLoading}
              onClick={handleCloseShop}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {shiftLoading ? 'বন্ধ হচ্ছে...' : 'দোকান বন্ধ করুন'}
            </button>
          )}

          <button
            type="button"
            onClick={loadAudits}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> রিফ্রেশ
          </button>
        </div>
      </div>

      {isPrivileged && hasPendingAudit && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            Audit Lock Mode চালু আছে: আপনার অডিট জমা না দেওয়া পর্যন্ত অন্য
            সেকশনে যাওয়া যাবে না।
          </span>
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          অডিট লোড হচ্ছে...
        </p>
      ) : !isShopOpen ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          অডিট সেকশন এখন বন্ধ আছে। শুরু করতে উপরে{' '}
          <span className="font-bold text-slate-900">দোকান খুলুন</span> চাপুন।
          (POS Billing ও Parts আগের মতোই চালু আছে।)
        </div>
      ) : audits.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          আজকের জন্য কোনো অডিট আইটেম পাওয়া যায়নি।
        </p>
      ) : (
        <div className="space-y-3">
          {audits.map((audit) => {
            const statusLower = String(audit.status || '').toLowerCase();
            const isPending = statusLower === 'pending';
            const isMismatch = statusLower === 'mismatch_alert';
            const computedDiscrepancy =
              audit.discrepancy ??
              Number(audit.counted_stock ?? 0) -
                Number(audit.expected_stock ?? 0);

            return (
              <div
                key={audit.id}
                className={`rounded-xl border p-4 shadow-sm simple-card ${
                  isMismatch
                    ? 'border-rose-300 bg-rose-50/40'
                    : statusLower === 'matched'
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {audit.part_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Rack: {audit.rack_location || 'N/A'}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      isPending
                        ? 'bg-amber-100 text-amber-800'
                        : isMismatch
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {isPending
                      ? 'Pending'
                      : isMismatch
                      ? 'Mismatch Alert'
                      : 'Matched'}
                  </span>
                </div>

                {isPrivileged && !isPending && (
                  <p className="mt-2 text-xs font-semibold text-slate-700">
                    সিস্টেম স্টক: {audit.expected_stock} | গোনা হয়েছে:{' '}
                    {audit.counted_stock} | পার্থক্য:{' '}
                    <span
                      className={
                        computedDiscrepancy !== 0
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }
                    >
                      {computedDiscrepancy}
                    </span>
                  </p>
                )}

                {isPending ? (
                  <div className="mt-3 flex gap-2">
                    <input
                      type="number"
                      min="0"
                      placeholder="র‍্যাকে কয় পিস আছে?"
                      value={counts[audit.id] ?? ''}
                      onChange={(e) =>
                        setCounts((prev) => ({
                          ...prev,
                          [audit.id]: e.target.value,
                        }))
                      }
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={submittingId === audit.id}
                      onClick={() => handleSubmitCount(audit)}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {submittingId === audit.id ? 'সেভ...' : 'জমা দিন'}
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                    {isMismatch ? (
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                    <span>গুনেছেন: {audit.audited_by_name}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
