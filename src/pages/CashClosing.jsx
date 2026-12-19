import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  Wallet,
  CheckCircle2,
  AlertTriangle,
  Lock,
  ShieldCheck,
  EyeOff,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

function toIsoDateLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function CashClosing() {
  const { profile, isOwner } = useAuth();

  const [closingDate, setClosingDate] = useState(() => toIsoDateLocal(new Date()));
  const [myRecord, setMyRecord] = useState(null);

  const [openingInput, setOpeningInput] = useState('');
  const [physicalCash, setPhysicalCash] = useState('');
  const [notes, setNotes] = useState('');

  const [summary, setSummary] = useState({
    cashSales: 0,
    upiSales: 0,
    dueAdded: 0,
    billsCount: 0,
  });

  const [closings, setClosings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isPrivileged = useMemo(() => {
    const role = String(profile?.role || '').toLowerCase();
    return Boolean(isOwner) || ['owner', 'super_admin', 'admin'].includes(role);
  }, [isOwner, profile?.role]);

  const loadData = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    setError('');

    try {
      const fromTs = `${closingDate}T00:00:00`;
      const toTs = `${closingDate}T23:59:59.999`;

      const { data: salesData, error: salesErr } = await supabase
        .from('bills')
        .select('payment_method, paid_amount, due_amount, created_by')
        .eq('created_by', profile.id)
        .gte('created_at', fromTs)
        .lte('created_at', toTs);

      if (salesErr) throw salesErr;

      const nextSummary = (salesData || []).reduce(
        (acc, b) => {
          const method = String(b.payment_method || '').toLowerCase();
          const paid = Number(b.paid_amount || 0);
          const due = Number(b.due_amount || 0);
          if (method === 'cash') acc.cashSales += paid;
          if (method === 'upi') acc.upiSales += paid;
          acc.dueAdded += due;
          acc.billsCount += 1;
          return acc;
        },
        { cashSales: 0, upiSales: 0, dueAdded: 0, billsCount: 0 }
      );
      setSummary(nextSummary);

      const { data: mine, error: mineErr } = await supabase
        .from('cash_closings')
        .select('*')
        .eq('closing_date', closingDate)
        .eq('user_id', profile.id)
        .maybeSingle();

      if (mineErr) throw mineErr;
      setMyRecord(mine || null);

      if (mine) {
        setOpeningInput(String(mine.opening_cash ?? ''));
        const prevClosing = mine.closing_cash ?? mine.physical_cash_entered;
        setPhysicalCash(prevClosing != null ? String(prevClosing) : '');
        setNotes(mine.notes || '');
      } else {
        setOpeningInput('');
        setPhysicalCash('');
        setNotes('');
      }

      const { data: closingRows, error: closingErr } = await supabase
        .from('cash_closings')
        .select('*')
        .order('closing_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(30);

      if (closingErr) throw closingErr;
      setClosings(closingRows || []);
    } catch (err) {
      setError(err?.message || 'ক্যাশ ডেটা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [closingDate, profile?.id]);

  useEffect(() => {
    if (profile?.id) loadData();
  }, [profile?.id, loadData]);

  const openingLocked = Boolean(myRecord?.opening_locked);
  const isClosed = myRecord?.status === 'closed';

  const openingCashNum = openingLocked
    ? Number(myRecord?.opening_cash || 0)
    : Number(openingInput || 0);

  const expectedCash = Number(
    (openingCashNum + summary.cashSales).toFixed(2)
  );

  const handleLockOpening = async (e) => {
    e.preventDefault();
    if (openingLocked) return;

    const val = Number(openingInput);
    if (openingInput === '' || !Number.isFinite(val) || val < 0) {
      setError('সঠিক Opening Drawer Cash লিখুন।');
      return;
    }

    const ok = window.confirm(
      `Opening Cash ₹${val} লক করবেন? একবার লক হয়ে গেলে আর পরিবর্তন করা যাবে না।`
    );
    if (!ok) return;

    setSubmitting(true);
    setError('');
    setMessage('');

    const staffLabel = profile?.full_name || profile?.email || 'Staff';
    const nextExpected = Number((val + summary.cashSales).toFixed(2));

    try {
      const payload = {
        closing_date: closingDate,
        user_id: profile.id,
        user_name: staffLabel,
        staff_name: staffLabel,
        opening_cash: val,
        opening_locked: true,
        opening_locked_at: new Date().toISOString(),
        system_cash_sales: summary.cashSales,
        system_upi_sales: summary.upiSales,
        system_due_added: summary.dueAdded,
        system_expected_cash: nextExpected,
        expected_cash: nextExpected,
        notes: notes.trim() || null,
        status: 'open',
      };

      const { error: upsertErr } = await supabase
        .from('cash_closings')
        .upsert(payload, { onConflict: 'closing_date,user_id' });

      if (upsertErr) throw upsertErr;

      await recordActivityLog({
        userId: profile.id,
        userName: staffLabel,
        userRole: profile.role,
        actionType: 'LOCK_OPENING_DRAWER',
        entityType: 'cash_closings',
        description: `Opening cash ₹${val} locked for ${closingDate}`,
        metadata: { closing_date: closingDate, opening_cash: val },
      });

      setMessage(`Opening Cash ₹${val} লক হয়ে গেছে।`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Opening Cash লক করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!openingLocked) {
      setError('আগে দোকান খোলার সময় Opening Cash লক করুন।');
      return;
    }
    if (physicalCash === '') {
      setError('ড্রয়ারে থাকা আসল ক্যাশ টাকা লিখুন।');
      return;
    }

    const entered = Number(physicalCash);
    if (!Number.isFinite(entered) || entered < 0) {
      setError('সঠিক ফাইনাল ক্যাশ লিখুন।');
      return;
    }

    const diff = Number((entered - expectedCash).toFixed(2));
    const ok = window.confirm(
      `Final Cash ₹${entered} আপলোড করবেন? সাবমিট করার পর হিসাব লক হয়ে যাবে।`
    );
    if (!ok) return;

    setSubmitting(true);
    setError('');
    setMessage('');

    const staffLabel = profile?.full_name || profile?.email || 'Staff';

    try {
      const updatePayload = {
        user_name: staffLabel,
        staff_name: staffLabel,
        system_cash_sales: summary.cashSales,
        system_upi_sales: summary.upiSales,
        system_due_added: summary.dueAdded,
        system_expected_cash: expectedCash,
        expected_cash: expectedCash,
        physical_cash_entered: entered,
        closing_cash: entered,
        cash_difference: diff,
        difference: diff,
        notes: notes.trim() || null,
        status: 'closed',
        closed_at: new Date().toISOString(),
      };

      const { error: updErr } = await supabase
        .from('cash_closings')
        .update(updatePayload)
        .eq('id', myRecord.id);

      if (updErr) throw updErr;

      await recordActivityLog({
        userId: profile.id,
        userName: staffLabel,
        userRole: profile.role,
        actionType: 'CASH_CLOSING',
        entityType: 'cash_closings',
        entityId: myRecord.id,
        description: `Blind cash closing submitted for ${closingDate}. Opening: ₹${openingCashNum}, Cash: ₹${summary.cashSales}, Due: ₹${summary.dueAdded}, Expected: ₹${expectedCash}, Entered: ₹${entered}, Diff: ₹${diff}`,
        metadata: {
          closing_date: closingDate,
          opening_cash: openingCashNum,
          cash_sales: summary.cashSales,
          due_added: summary.dueAdded,
          expected: expectedCash,
          entered,
          diff,
        },
      });

      setMessage('আজকের ফাইনাল ক্যাশ ক্লোজিং সেভ ও লক হয়েছে।');
      await loadData();
    } catch (err) {
      setError(err?.message || 'ক্যাশ ক্লোজিং সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const savedGot = myRecord?.closing_cash ?? myRecord?.physical_cash_entered;
  const savedExpected = Number(
    myRecord?.expected_cash ?? myRecord?.system_expected_cash ?? expectedCash
  );
  const savedDiff = Number(
    myRecord?.difference ??
      myRecord?.cash_difference ??
      (savedGot != null ? Number(savedGot) - savedExpected : 0)
  );

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-700">
          <ShieldCheck className="h-4 w-4 text-blue-600" />
          <span>
            {isPrivileged
              ? 'Owner / Super Admin: সবার ড্রয়ার দেখা যাচ্ছে'
              : 'Staff: শুধু নিজের ড্রয়ার দেখা যাচ্ছে'}
          </span>
        </div>
        <input
          type="date"
          value={closingDate}
          onChange={(e) => setClosingDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
        />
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

      {/* Blind Summary Cards (Expected Cash লুকানো যতক্ষণ না Final Closing সাবমিট হয়) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">Opening Cash</p>
          <p className="text-base font-extrabold text-slate-900">
            ₹{openingCashNum}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">আমার Cash Bills</p>
          <p className="text-base font-extrabold text-blue-700">
            ₹{summary.cashSales}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">আমার Due (বাকি)</p>
          <p className="text-base font-extrabold text-rose-600">
            ₹{summary.dueAdded}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] text-slate-500">Expected Cash</p>
          {isClosed || isPrivileged ? (
            <p className="text-base font-extrabold text-emerald-700">
              ₹{isClosed ? savedExpected : expectedCash}
            </p>
          ) : (
            <p className="inline-flex items-center gap-1 text-xs font-bold text-slate-400">
              <EyeOff className="h-3.5 w-3.5" /> ক্লোজিংয়ের পর
            </p>
          )}
        </div>
      </div>

      {/* Step 1: Opening Cash Lock */}
      <form
        onSubmit={handleLockOpening}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">
              ১. দোকান খোলার Opening Cash
            </h2>
          </div>
          {openingLocked && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
              <Lock className="h-3.5 w-3.5" /> Locked
            </span>
          )}
        </div>

        <input
          type="number"
          min="0"
          step="0.01"
          required
          disabled={openingLocked || submitting}
          placeholder="যেমন: 1000"
          value={openingInput}
          onChange={(e) => setOpeningInput(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 focus:border-blue-600 focus:outline-none"
        />

        {!openingLocked && (
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-amber-600 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {submitting ? 'লক হচ্ছে...' : 'Opening Cash লক করুন'}
          </button>
        )}
      </form>

      {/* Step 2: Final Cash Closing */}
      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card"
      >
        <h2 className="text-base font-bold text-slate-900">
          ২. দিনের শেষে Final Cash আপলোড
        </h2>

        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {isClosed || isPrivileged ? (
            <>
              হিসাব: Opening <strong>₹{openingCashNum}</strong> + Cash Bills{' '}
              <strong>₹{summary.cashSales}</strong> = Expected{' '}
              <strong className="text-sm text-slate-900">
                ₹{isClosed ? savedExpected : expectedCash}
              </strong>{' '}
              • UPI: <strong>₹{summary.upiSales}</strong> • Due:{' '}
              <strong className="text-rose-700">₹{summary.dueAdded}</strong>
            </>
          ) : (
            <>
              Blind Audit চালু: আগে ড্রয়ারের আসল ক্যাশ গুনে বসান। UPI:{' '}
              <strong>₹{summary.upiSales}</strong> • Due:{' '}
              <strong className="text-rose-700">₹{summary.dueAdded}</strong>
            </>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            ড্রয়ারে হাতে গোনা ফাইনাল ক্যাশ (₹)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            required
            disabled={!openingLocked || (isClosed && !isPrivileged) || submitting}
            placeholder="যেমন: 4500"
            value={physicalCash}
            onChange={(e) => setPhysicalCash(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            নোট (ঐচ্ছিক)
          </label>
          <input
            type="text"
            disabled={isClosed && !isPrivileged}
            placeholder="যেমন: খুচরো বা খরচের বিবরণ"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!openingLocked || (isClosed && !isPrivileged) || submitting}
          className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {isClosed
            ? 'ফাইনাল ক্যাশ জমা দেওয়া আছে'
            : submitting
            ? 'সেভ হচ্ছে...'
            : 'ক্যাশ জমা নিশ্চিত করুন'}
        </button>

        {isClosed && savedGot != null && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <p className="font-semibold text-slate-800">
              Expected: ₹{savedExpected} | Got: ₹{savedGot}
            </p>
            <p
              className={`mt-0.5 inline-flex items-center gap-1 font-bold ${
                savedDiff === 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {savedDiff === 0 ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              Diff: ₹{savedDiff}
            </p>
          </div>
        )}
      </form>

      {/* History */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card">
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          {isPrivileged ? 'সবার ক্যাশ ক্লোজিং ইতিহাস' : 'আপনার আগের ক্লোজিং'}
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
              const opening = Number(row.opening_cash || 0);
              const cashSales = Number(row.system_cash_sales || 0);
              const dueAdded = Number(row.system_due_added || 0);
              const expected = Number(
                row.expected_cash ?? row.system_expected_cash ?? opening + cashSales
              );
              const got = row.closing_cash ?? row.physical_cash_entered;
              const diff = Number(
                row.difference ??
                  row.cash_difference ??
                  (got != null ? Number(got) - expected : 0)
              );
              const staffName = row.staff_name || row.user_name || 'Staff';
              const rowClosed = row.status === 'closed' || got != null;

              return (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">{staffName}</p>
                    <p className="text-slate-500">
                      {row.closing_date || '-'} • Opening ₹{opening} • Due ₹
                      {dueAdded}
                      {(isPrivileged || rowClosed) && ` • Cash ₹${cashSales}`}
                    </p>
                  </div>
                  <div className="text-right">
                    {isPrivileged || rowClosed ? (
                      <>
                        <p className="font-semibold text-slate-800">
                          Expected: ₹{expected} | Got: ₹{got ?? '-'}
                        </p>
                        {got != null && (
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
                        )}
                      </>
                    ) : (
                      <p className="font-semibold text-amber-700">
                        Opening Locked (Pending Close)
                      </p>
                    )}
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
