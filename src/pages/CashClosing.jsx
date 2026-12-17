import React, { useEffect, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { Wallet, CheckCircle2, AlertTriangle } from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

export default function CashClosing() {
  const { profile, isOwner } = useAuth();
  const [systemCash, setSystemCash] = useState(0);
  const [physicalCash, setPhysicalCash] = useState('');
  const [notes, setNotes] = useState('');
  const [closings, setClosings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { data: salesData } = await supabase
        .from('bills')
        .select('paid_amount, payment_method, created_by')
        .gte('created_at', todayStart.toISOString())
        .eq('payment_method', 'cash');

      const myCash = (salesData || [])
        .filter((b) => !b.created_by || b.created_by === profile?.id)
        .reduce((sum, b) => sum + Number(b.paid_amount || 0), 0);

      setSystemCash(myCash);

      const { data: closingRows, error: closingErr } = await supabase
        .from('cash_closings')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);

      if (closingErr) throw closingErr;
      setClosings(closingRows || []);
    } catch (err) {
      setError(err?.message || 'ক্যাশ ডেটা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile?.id) loadData();
  }, [profile?.id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (physicalCash === '') {
      setError('ড্রয়ারে থাকা আসল ক্যাশ টাকা লিখুন।');
      return;
    }

    setSubmitting(true);
    setError('');
    setMessage('');

    const entered = Number(physicalCash);
    try {
      const { error: insertErr } = await supabase.from('cash_closings').insert({
        user_id: profile.id,
        user_name: profile.full_name,
        system_expected_cash: systemCash,
        physical_cash_entered: entered,
        notes: notes.trim(),
      });

      if (insertErr) throw insertErr;

      await recordActivityLog({
        userId: profile.id,
        userName: profile.full_name,
        userRole: profile.role,
        actionType: 'CASH_CLOSING',
        entityType: 'cash_closings',
        description: `Cash closing submitted. Expected: ₹${systemCash}, Entered: ₹${entered}`,
        metadata: { expected: systemCash, entered, diff: entered - systemCash },
      });

      setPhysicalCash('');
      setNotes('');
      setMessage('আজকের ক্যাশ ক্লোজিং সেভ হয়েছে।');
      await loadData();
    } catch (err) {
      setError(err?.message || 'ক্যাশ ক্লোজিং সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 pb-6">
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

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card space-y-3"
      >
        <div className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            আজকের ক্যাশ ক্লোজিং
          </h2>
        </div>

        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <span className="text-slate-600">
            সিস্টেম অনুযায়ী আপনার আজকের ক্যাশ:{' '}
          </span>
          <strong className="text-lg text-slate-900">₹{systemCash}</strong>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            ড্রয়ারে হাতে গোনা ক্যাশ (₹)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            required
            placeholder="যেমন: 4500"
            value={physicalCash}
            onChange={(e) => setPhysicalCash(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            নোট (ঐচ্ছিক)
          </label>
          <input
            type="text"
            placeholder="যেমন: খুচরো বা খরচের বিবরণ"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {submitting ? 'সেভ হচ্ছে...' : 'ক্যাশ জমা নিশ্চিত করুন'}
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card">
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          {isOwner ? 'সবার ক্যাশ ক্লোজিং ইতিহাস' : 'আপনার আগের ক্লোজিং'}
        </h3>
        {loading ? (
          <p className="text-sm text-slate-500">লোড হচ্ছে...</p>
        ) : closings.length === 0 ? (
          <p className="text-sm text-slate-500">
            এখনো কোনো ক্লোজিং রেকর্ড নেই।
          </p>
        ) : (
          <div className="space-y-2">
            {closings.map((row) => {
              const diff = Number(
                row.cash_difference ??
                  row.physical_cash_entered - row.system_expected_cash
              );
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">{row.user_name}</p>
                    <p className="text-slate-500">{row.closing_date}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-slate-800">
                      Expected: ₹{row.system_expected_cash} | Got: ₹
                      {row.physical_cash_entered}
                    </p>
                    <p
                      className={`inline-flex items-center gap-1 font-bold ${
                        diff === 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {diff === 0 ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      Diff: ₹{diff}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
