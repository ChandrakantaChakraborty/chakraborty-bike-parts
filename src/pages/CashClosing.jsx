import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  Wallet,
  Lock,
  CheckCircle2,
  RefreshCw,
  Users,
  Store,
  Unlock,
  Eye,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CashClosing() {
  const { profile, isOwner } = useAuth();
  const rawRole = String(profile?.role || '').toLowerCase();

  // Strictly Owner-only for Drawer Mode toggle & Final Cash override
  const isStrictOwner = rawRole === 'owner' || Boolean(isOwner);
  const isPrivilegedViewer =
    isStrictOwner || rawRole === 'super_admin' || rawRole === 'admin';

  const currentUserName =
    profile?.full_name || profile?.name || profile?.email || 'User';

  const todayIso = todayIsoLocal();
  const [closeDate, setCloseDate] = useState(todayIso);
  const isToday = closeDate === todayIso;

  const [dateColName, setDateColName] = useState('close_date');
  const [drawerMode, setDrawerMode] = useState('separate');
  const [modeSaving, setModeSaving] = useState(false);

  const [openingCashInput, setOpeningCashInput] = useState('');
  const [openingLocked, setOpeningLocked] = useState(false);
  const [closingRow, setClosingRow] = useState(null);

  const [finalCashInput, setFinalCashInput] = useState('');
  const [ownerOverrideUnlocked, setOwnerOverrideUnlocked] = useState(false);
  const [upiTotal, setUpiTotal] = useState(0);
  const [dueTotal, setDueTotal] = useState(0);
  const [cashBillsTotal, setCashBillsTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [savingOpening, setSavingOpening] = useState(false);
  const [savingClosing, setSavingClosing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const isSubmitted = Boolean(
    closingRow &&
      (closingRow.status === 'submitted' ||
        closingRow.status === 'closed' ||
        closingRow.closed_at ||
        (closingRow.closing_cash !== null &&
          closingRow.closing_cash !== undefined))
  );

  // একবার জমা হয়ে গেলে সাধারণত লক; শুধু Owner আজকের দিনে Unlock করলে এডিট করতে পারবে
  const finalLocked =
    !isToday || (isSubmitted && !(isStrictOwner && ownerOverrideUnlocked));

  const canViewSummary = isSubmitted || (!isToday && Boolean(closingRow));

  const expectedCash = useMemo(() => {
    if (
      !isToday &&
      closingRow?.expected_cash !== null &&
      closingRow?.expected_cash !== undefined
    ) {
      return Number(closingRow.expected_cash);
    }
    const openAmt = Number(openingCashInput || closingRow?.opening_cash || 0);
    return Number((openAmt + Number(cashBillsTotal || 0)).toFixed(2));
  }, [
    isToday,
    closingRow?.expected_cash,
    closingRow?.opening_cash,
    openingCashInput,
    cashBillsTotal,
  ]);

  const fetchClosingForDate = useCallback(
    async (dateVal, activeMode, isPriv, userId) => {
      const candidates = ['close_date', 'closing_date', 'shift_date'];
      for (const col of candidates) {
        let q = supabase.from('cash_closings').select('*').eq(col, dateVal);
        if (activeMode === 'separate' && !isPriv) {
          q = q.eq('user_id', userId);
        }
        const { data, error: qErr } = await q
          .order('created_at', { ascending: false })
          .limit(1);

        if (!qErr) {
          return { row: data?.[0] || null, colName: col };
        }
        const msg = String(qErr.message || '').toLowerCase();
        if (!msg.includes('does not exist') && !msg.includes('schema cache')) {
          throw qErr;
        }
      }
      return { row: null, colName: 'close_date' };
    },
    []
  );

  const loadCashData = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    setError('');

    try {
      const { data: shiftRows } = await supabase
        .from('shop_shifts')
        .select('id, shift_date, drawer_mode, status')
        .eq('shift_date', closeDate)
        .order('id', { ascending: false })
        .limit(1);

      const shiftRow = shiftRows?.[0] || null;
      const activeMode =
        shiftRow?.drawer_mode === 'shared' ? 'shared' : 'separate';
      setDrawerMode(activeMode);

      const { row: current, colName } = await fetchClosingForDate(
        closeDate,
        activeMode,
        isPrivilegedViewer,
        profile.id
      );
      setDateColName(colName);
      setClosingRow(current);

      const accountForBills = current?.user_id || profile.id;
      const fromIso = `${closeDate}T00:00:00`;
      const toIso = `${closeDate}T23:59:59.999`;

      let billsQuery = supabase
        .from('bills')
        .select('payment_method, paid_amount, due_amount, created_by')
        .gte('created_at', fromIso)
        .lte('created_at', toIso);

      if (activeMode === 'separate' && accountForBills) {
        billsQuery = billsQuery.eq('created_by', accountForBills);
      }

      const { data: billsData, error: billsErr } = await billsQuery;
      if (billsErr) throw billsErr;

      let cashSum = 0;
      let upiSum = 0;
      let dueSum = 0;
      for (const b of billsData || []) {
        const method = String(b.payment_method || '').toLowerCase();
        const paid = Number(b.paid_amount || 0);
        const due = Number(b.due_amount || 0);
        if (method === 'cash') cashSum += paid;
        if (method === 'upi') upiSum += paid;
        dueSum += due;
      }

      setCashBillsTotal(Number(cashSum.toFixed(2)));
      setUpiTotal(Number(upiSum.toFixed(2)));
      setDueTotal(Number(dueSum.toFixed(2)));

      if (current) {
        const openVal = Number(current.opening_cash ?? 0);
        setOpeningCashInput(String(openVal));
        setOpeningLocked(openVal > 0 || Boolean(current.opening_locked));
        if (
          current.closing_cash !== null &&
          current.closing_cash !== undefined
        ) {
          setFinalCashInput(String(current.closing_cash));
        } else {
          setFinalCashInput('');
        }
      } else {
        setOpeningCashInput('');
        setOpeningLocked(false);
        setFinalCashInput('');
      }

      setOwnerOverrideUnlocked(false);
    } catch (err) {
      setError(err?.message || 'ক্যাশ তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [profile?.id, closeDate, isPrivilegedViewer, fetchClosingForDate]);

  useEffect(() => {
    loadCashData();
  }, [loadCashData]);

  const handleDateChange = (nextDate) => {
    setError('');
    setMessage('');
    setOwnerOverrideUnlocked(false);
    if (!nextDate) return;
    setCloseDate(nextDate);
  };

  const handleToggleDrawerMode = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের ড্রয়ার মোড পরিবর্তন করা যাবে।');
      return;
    }
    if (!isStrictOwner || openingLocked || modeSaving) return;

    const nextMode = drawerMode === 'separate' ? 'shared' : 'separate';
    setModeSaving(true);
    setError('');
    setMessage('');

    try {
      const { data: existingRows, error: findErr } = await supabase
        .from('shop_shifts')
        .select('id, status')
        .eq('shift_date', todayIso)
        .order('id', { ascending: false })
        .limit(1);
      if (findErr) throw findErr;

      const existingShift = existingRows?.[0] || null;

      if (existingShift?.id) {
        const { error: updErr } = await supabase
          .from('shop_shifts')
          .update({
            drawer_mode: nextMode,
            status: existingShift.status || 'OPEN',
          })
          .eq('id', existingShift.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase.from('shop_shifts').insert([
          {
            shift_date: todayIso,
            drawer_mode: nextMode,
            status: 'OPEN',
            opened_by: profile?.id || null,
            opened_at: new Date().toISOString(),
          },
        ]);
        if (insErr) throw insErr;
      }

      setDrawerMode(nextMode);
      setMessage(
        nextMode === 'shared'
          ? 'আজকের ড্রয়ার মোড: একই ড্রয়ার (Shared)।'
          : 'আজকের ড্রয়ার মোড: আলাদা ড্রয়ার (Staff-wise)।'
      );
      await loadCashData();
    } catch (err) {
      setError(err?.message || 'ড্রয়ার মোড পরিবর্তন করা যায়নি।');
    } finally {
      setModeSaving(false);
    }
  };

  const handleSaveOpeningCash = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের Opening Cash সেভ করা যাবে।');
      return;
    }
    if (openingLocked) return;

    const amt = Number(openingCashInput);
    if (openingCashInput === '' || !Number.isFinite(amt) || amt < 0) {
      setError('সঠিক Opening Cash লিখুন।');
      return;
    }

    setSavingOpening(true);
    setError('');
    setMessage('');

    try {
      const payload = {
        [dateColName]: todayIso,
        user_id: profile?.id,
        user_name: currentUserName,
        opening_cash: amt,
        opening_locked: true,
        drawer_mode: drawerMode,
      };

      if (closingRow?.id) {
        const { error: updErr } = await supabase
          .from('cash_closings')
          .update(payload)
          .eq('id', closingRow.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase
          .from('cash_closings')
          .insert([payload]);
        if (insErr) throw insErr;
      }

      setOpeningLocked(true);
      setMessage('Opening Cash সংরক্ষিত ও লক হয়েছে।');
      await loadCashData();
    } catch (err) {
      setError(err?.message || 'Opening Cash সেভ করা যায়নি।');
    } finally {
      setSavingOpening(false);
    }
  };

  const handleSaveFinalCash = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের Final Cash জমা দেওয়া যাবে।');
      return;
    }
    if (finalLocked) {
      setError('Final Cash ইতিমধ্যেই জমা ও লক হয়ে গেছে।');
      return;
    }

    const counted = Number(finalCashInput);
    if (finalCashInput === '' || !Number.isFinite(counted) || counted < 0) {
      setError('ড্রয়ারে গোনা ক্যাশের পরিমাণ লিখুন।');
      return;
    }

    setSavingClosing(true);
    setError('');
    setMessage('');

    try {
      const accountId = closingRow?.user_id || profile?.id;
      const accountName = closingRow?.user_name || currentUserName;
      const fromIso = `${todayIso}T00:00:00`;
      const toIso = `${todayIso}T23:59:59.999`;

      let billsQuery = supabase
        .from('bills')
        .select('payment_method, paid_amount, due_amount')
        .gte('created_at', fromIso)
        .lte('created_at', toIso);

      if (drawerMode === 'separate' && accountId) {
        billsQuery = billsQuery.eq('created_by', accountId);
      }

      const { data: billsData, error: billsErr } = await billsQuery;
      if (billsErr) throw billsErr;

      let cashSum = 0;
      let upiSum = 0;
      let dueSum = 0;
      for (const b of billsData || []) {
        const method = String(b.payment_method || '').toLowerCase();
        const paid = Number(b.paid_amount || 0);
        const due = Number(b.due_amount || 0);
        if (method === 'cash') cashSum += paid;
        if (method === 'upi') upiSum += paid;
        dueSum += due;
      }

      const openAmt = Number(openingCashInput || closingRow?.opening_cash || 0);
      const computedExpected = Number((openAmt + cashSum).toFixed(2));
      const wasOverride = isSubmitted && isStrictOwner && ownerOverrideUnlocked;

      const payload = {
        [dateColName]: todayIso,
        user_id: accountId,
        user_name: accountName,
        opening_cash: openAmt,
        closing_cash: counted,
        expected_cash: computedExpected,
        upi_total: Number(upiSum.toFixed(2)),
        due_total: Number(dueSum.toFixed(2)),
        drawer_mode: drawerMode,
        status: 'submitted',
        closed_at: new Date().toISOString(),
      };

      if (closingRow?.id) {
        const { error: updErr } = await supabase
          .from('cash_closings')
          .update(payload)
          .eq('id', closingRow.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase
          .from('cash_closings')
          .insert([payload]);
        if (insErr) throw insErr;
      }

      await recordActivityLog({
        userId: profile?.id,
        userName: currentUserName,
        userRole: profile?.role,
        actionType: wasOverride ? 'CASH_CLOSING_OVERRIDE' : 'CASH_CLOSING',
        entityType: 'cash_closings',
        entityId: closingRow?.id || todayIso,
        description: `${
          wasOverride ? 'Owner override updated' : 'Submitted'
        } cash closing for ${todayIso} (${drawerMode})`,
        metadata: {
          drawer_mode: drawerMode,
          account_user_id: accountId,
          opening_cash: openAmt,
          closing_cash: counted,
          expected_cash: computedExpected,
        },
      });

      setCashBillsTotal(Number(cashSum.toFixed(2)));
      setUpiTotal(Number(upiSum.toFixed(2)));
      setDueTotal(Number(dueSum.toFixed(2)));
      setOwnerOverrideUnlocked(false);
      setMessage(
        wasOverride
          ? 'Owner সংশোধন সেভ ও পুনরায় লক হয়েছে।'
          : 'ফাইনাল ক্যাশ সংরক্ষিত ও লক হয়েছে। ধন্যবাদ।'
      );
      await loadCashData();
    } catch (err) {
      setError(err?.message || 'ফাইনাল ক্যাশ সেভ করা যায়নি।');
    } finally {
      setSavingClosing(false);
    }
  };

  const diffAfterSubmit = useMemo(() => {
    if (!canViewSummary) return 0;
    const counted = Number(closingRow?.closing_cash ?? finalCashInput ?? 0);
    return Number((counted - expectedCash).toFixed(2));
  }, [canViewSummary, closingRow?.closing_cash, finalCashInput, expectedCash]);

  const displayedDue =
    !isToday && closingRow?.due_total !== undefined
      ? Number(closingRow.due_total || 0)
      : dueTotal;
  const displayedUpi =
    !isToday && closingRow?.upi_total !== undefined
      ? Number(closingRow.upi_total || 0)
      : upiTotal;

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
          <Users className="h-4 w-4 text-blue-600" />
          <span>
            {drawerMode === 'shared'
              ? 'ড্রয়ার মোড: একই ড্রয়ার (Shared)'
              : 'ড্রয়ার মোড: আলাদা ড্রয়ার (Staff-wise)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isStrictOwner && !openingLocked && isToday && (
            <button
              type="button"
              disabled={modeSaving}
              onClick={handleToggleDrawerMode}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {drawerMode === 'separate'
                ? 'আজ একই ড্রয়ার করুন'
                : 'আজ আলাদা ড্রয়ার করুন'}
            </button>
          )}

          <input
            type="date"
            value={closeDate}
            onChange={(e) => handleDateChange(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
          />

          <button
            type="button"
            onClick={loadCashData}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" /> রিফ্রেশ
          </button>
        </div>
      </div>

      {!isToday && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 p-3 text-xs font-semibold text-slate-800">
          <Eye className="h-4 w-4 shrink-0 text-slate-600" />
          <span>
            {closeDate} তারিখের হিসাব শুধু দেখা যাবে (আজকের তারিখ {todayIso}{' '}
            নয়, তাই কোনো পরিবর্তন বা নতুন এন্ট্রি করা যাবে না)।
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
          ক্যাশ তথ্য লোড হচ্ছে...
        </p>
      ) : (
        <>
          {canViewSummary && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Opening Cash</p>
                <p className="text-base font-extrabold text-slate-900">
                  ₹{Number(openingCashInput || 0).toFixed(0)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Cash Bills</p>
                <p className="text-base font-extrabold text-blue-700">
                  ₹{cashBillsTotal.toFixed(0)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Due (বাকি)</p>
                <p className="text-base font-extrabold text-rose-600">
                  ₹{displayedDue.toFixed(0)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-xs text-slate-500">Expected Cash</p>
                <p className="text-base font-extrabold text-slate-900">
                  ₹{expectedCash.toFixed(0)}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Wallet className="h-4 w-4 text-blue-600" />
                ১. দোকান খোলার Opening Cash
              </h3>
              {(openingLocked || !isToday) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                  <Lock className="h-3 w-3" />{' '}
                  {isToday ? 'Locked' : 'Read-only'}
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="number"
                min="0"
                disabled={openingLocked || !isToday}
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                placeholder="Opening Cash (₹)"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              />
              {!openingLocked && isToday && (
                <button
                  type="button"
                  disabled={savingOpening}
                  onClick={handleSaveOpeningCash}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {savingOpening ? 'সেভ...' : 'Opening সেভ'}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                ২. দিনের শেষে Final Cash আপলোড
              </h3>
              {isSubmitted && isToday && isStrictOwner && !ownerOverrideUnlocked && (
                <button
                  type="button"
                  onClick={() => setOwnerOverrideUnlocked(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Unlock className="h-3.5 w-3.5" /> Owner Unlock
                </button>
              )}
              {isSubmitted && !ownerOverrideUnlocked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                  <Lock className="h-3 w-3" /> Locked
                </span>
              )}
            </div>

            {canViewSummary ? (
              <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                <p className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  {isSubmitted
                    ? `${closeDate} তারিখের ক্যাশ গণনা জমা ও লক হয়েছে।`
                    : `${closeDate} তারিখের সংরক্ষিত রেকর্ড।`}
                </p>
                <p>
                  Opening ₹{Number(openingCashInput || 0).toFixed(0)} + Cash
                  Bills ₹{cashBillsTotal.toFixed(0)} = Expected ₹
                  {expectedCash.toFixed(0)} • UPI: ₹{displayedUpi.toFixed(0)} •
                  Due: ₹{displayedDue.toFixed(0)}
                </p>
                <p>
                  গোনা ক্যাশ: ₹{Number(closingRow?.closing_cash || 0).toFixed(0)}{' '}
                  • পার্থক্য: ₹{diffAfterSubmit.toFixed(0)}
                </p>
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {isToday
                  ? 'ড্রয়ারে গোনা ক্যাশ জমা দেওয়ার পর সিস্টেমের হিসাব ও মিলানো দেখানো হবে।'
                  : 'এই তারিখের কোনো সংরক্ষিত ক্যাশ ক্লোজিং রেকর্ড পাওয়া যায়নি।'}
              </p>
            )}

            {!finalLocked && (
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  value={finalCashInput}
                  onChange={(e) => setFinalCashInput(e.target.value)}
                  placeholder="ড্রয়ারে হাতে গোনা ফাইনাল ক্যাশ (₹)"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={savingClosing}
                  onClick={handleSaveFinalCash}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingClosing
                    ? 'সেভ...'
                    : isSubmitted
                    ? 'Override সেভ'
                    : 'জমা দিন'}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
