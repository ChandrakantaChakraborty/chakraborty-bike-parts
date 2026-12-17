import React, { useEffect, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  ClipboardCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

export default function BlindAudit() {
  const { profile, isOwner } = useAuth();
  const [audits, setAudits] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadAudits = async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc(
        'generate_daily_blind_audit'
      );
      if (rpcError) throw rpcError;
      setAudits(data || []);
    } catch (err) {
      setError(err?.message || 'অডিট লিস্ট লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudits();
  }, []);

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

    const status =
      counted === audit.expected_stock ? 'matched' : 'mismatch_alert';

    try {
      const { error: updateError } = await supabase
        .from('blind_audits')
        .update({
          counted_stock: counted,
          status,
          audited_by: profile?.id,
          audited_by_name: profile?.full_name || 'Staff',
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
        metadata: { expected: audit.expected_stock, counted, status },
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
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            আজকের ৫টি ব্লাইন্ড অডিট
          </h2>
        </div>
        <button
          type="button"
          onClick={loadAudits}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> রিফ্রেশ
        </button>
      </div>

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
      ) : audits.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          আজকের জন্য কোনো স্টকযুক্ত পার্টস পাওয়া যায়নি। আগে `Parts`-এ কিছু স্টক
          যোগ করুন।
        </p>
      ) : (
        <div className="space-y-3">
          {audits.map((audit) => {
            const isPending = audit.status === 'pending';
            const isMismatch = audit.status === 'mismatch_alert';

            return (
              <div
                key={audit.id}
                className={`rounded-xl border p-4 shadow-sm simple-card ${
                  isMismatch
                    ? 'border-rose-300 bg-rose-50/40'
                    : audit.status === 'matched'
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

                {isOwner && !isPending && (
                  <p className="mt-2 text-xs font-semibold text-slate-700">
                    সিস্টেম স্টক: {audit.expected_stock} | গোনা হয়েছে:{' '}
                    {audit.counted_stock} | পার্থক্য:{' '}
                    <span
                      className={
                        audit.discrepancy !== 0
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }
                    >
                      {audit.discrepancy}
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
