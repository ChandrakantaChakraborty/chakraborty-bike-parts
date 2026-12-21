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
  ShieldCheck,
  X,
  History,
  AlertTriangle,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatMoney(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', {
    maximumFractionDigits: 2,
  });
}

function isCashPayment(method) {
  const m = String(method || '').trim().toLowerCase();
  return m === 'cash' || m === 'নগদ';
}

function isUpiPayment(method) {
  const m = String(method || '').trim().toLowerCase();
  return (
    m === 'upi' ||
    m.includes('upi') ||
    m.includes('qr') ||
    m.includes('gpay') ||
    m.includes('phonepe')
  );
}

export default function CashClosing() {
  const { profile, isOwner } = useAuth();
  const rawRole = String(profile?.role || '').toLowerCase();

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

  // Owner password modal for Drawer Mode & Locked Entry Override
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPurpose, setAuthPurpose] = useState(null); // 'DRAWER_MODE' | 'UNLOCK_CLOSING'
  const [ownerPasswordInput, setOwnerPasswordInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authChecking, setAuthChecking] = useState(false);

  const [openingCashInput, setOpeningCashInput] = useState('');
  const [openingLocked, setOpeningLocked] = useState(false);
  const [closingRow, setClosingRow] = useState(null);

  const [finalCashInput, setFinalCashInput] = useState('');
  const [ownerOverrideUnlocked, setOwnerOverrideUnlocked] = useState(false);

  // Cash calculation components (strictly cash only; UPI & new Due excluded)
  const [cashBillsTotal, setCashBillsTotal] = useState(0);
  const [cashDueReceivedTotal, setCashDueReceivedTotal] = useState(0);
  const [cashExpenseTotal, setCashExpenseTotal] = useState(0);
  const [upiTotal, setUpiTotal] = useState(0);
  const [dueTotal, setDueTotal] = useState(0);

  // Owner master list & Staff personal read-only history
  const [allClosingsForDate, setAllClosingsForDate] = useState([]);
  const [myHistoryRows, setMyHistoryRows] = useState([]);
  const [activeTab, setActiveTab] = useState('CLOSING'); // 'CLOSING' | 'HISTORY' | 'MASTER'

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

  // একবার সাবমিট হলে স্থায়ী লক; শুধু Owner পাসওয়ার্ড দিয়ে Unlock করলে এডিট করা যাবে
  const finalLocked =
    !isToday || (isSubmitted && !(isStrictOwner && ownerOverrideUnlocked));

  const canViewSummary = isSubmitted || (!isToday && Boolean(closingRow));

  const computeCashBreakdownForDate = useCallback(
    async (dateVal, activeMode, accountId) => {
      const fromIso = `${dateVal}T00:00:00`;
      const toIso = `${dateVal}T23:59:59.999`;

      // 1. Bills (Cash sales vs UPI vs new Due)
      let billsQuery = supabase
        .from('bills')
        .select('payment_method, paid_amount, due_amount, created_by')
        .gte('created_at', fromIso)
        .lte('created_at', toIso);

      if (activeMode === 'separate' && accountId) {
        billsQuery = billsQuery.eq('created_by', accountId);
      }

      const { data: billsData, error: billsErr } = await billsQuery;
      if (billsErr) throw billsErr;

      let cashSales = 0;
      let upiSum = 0;
      let dueSum = 0;

      for (const b of billsData || []) {
        const paid = Number(b.paid_amount || 0);
        const due = Number(b.due_amount || 0);
        if (isCashPayment(b.payment_method)) {
          cashSales += paid;
        } else if (isUpiPayment(b.payment_method)) {
          upiSum += paid;
        }
        dueSum += due;
      }

      // 2. Old Due Received (strictly cash only; UPI due payments excluded)
      let cashDueReceived = 0;
      try {
        const { data: dueRows, error: dueErr } = await supabase
          .from('due_payments')
          .select('amount, payment_method, collected_by, created_by, received_by')
          .gte('created_at', fromIso)
          .lte('created_at', toIso);

        if (!dueErr && Array.isArray(dueRows)) {
          for (const row of dueRows) {
            const collector =
              row.collected_by || row.received_by || row.created_by;
            if (
              activeMode === 'separate' &&
              accountId &&
              collector !== accountId
            ) {
              continue;
            }
            if (isCashPayment(row.payment_method)) {
              cashDueReceived += Number(row.amount || 0);
            }
          }
        }
      } catch {
        // Optional table fallback
      }

      // 3. Cash Expenses (strictly cash only)
      let cashExpense = 0;
      try {
        const { data: expRows, error: expErr } = await supabase
          .from('expenses')
          .select('amount, payment_method, created_by, user_id')
          .gte('created_at', fromIso)
          .lte('created_at', toIso);

        if (!expErr && Array.isArray(expRows)) {
          for (const row of expRows) {
            const actor = row.created_by || row.user_id;
            if (activeMode === 'separate' && accountId && actor !== accountId) {
              continue;
            }
            if (isCashPayment(row.payment_method || 'cash')) {
              cashExpense += Number(row.amount || 0);
            }
          }
        }
      } catch {
        // Optional table fallback
      }

      return {
        cashSales: Number(cashSales.toFixed(2)),
        cashDueReceived: Number(cashDueReceived.toFixed(2)),
        cashExpense: Number(cashExpense.toFixed(2)),
        upiSum: Number(upiSum.toFixed(2)),
        dueSum: Number(dueSum.toFixed(2)),
      };
    },
    []
  );

  const expectedCash = useMemo(() => {
    const savedExpected =
      closingRow?.system_expected_cash ?? closingRow?.expected_cash;
    if (!isToday && savedExpected !== null && savedExpected !== undefined) {
      return Number(savedExpected);
    }
    const openAmt = Number(openingCashInput || closingRow?.opening_cash || 0);
    return Number(
      (
        openAmt +
        Number(cashBillsTotal || 0) +
        Number(cashDueReceivedTotal || 0) -
        Number(cashExpenseTotal || 0)
      ).toFixed(2)
    );
  }, [
    isToday,
    closingRow?.system_expected_cash,
    closingRow?.expected_cash,
    closingRow?.opening_cash,
    openingCashInput,
    cashBillsTotal,
    cashDueReceivedTotal,
    cashExpenseTotal,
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
          .limit(20);

        if (!qErr) {
          const rows = data || [];
          const mine = rows.find((r) => r.user_id === userId) || null;
          const chosen =
            activeMode === 'separate'
              ? mine || (!isPriv ? rows[0] || null : null)
              : mine || rows[0] || null;
          return { row: chosen, allRows: rows, colName: col };
        }
        const msg = String(qErr.message || '').toLowerCase();
        if (!msg.includes('does not exist') && !msg.includes('schema cache')) {
          throw qErr;
        }
      }
      return { row: null, allRows: [], colName: 'close_date' };
    },
    []
  );

  const loadPersonalHistory = useCallback(async (userId) => {
    if (!userId) return;
    const candidates = ['close_date', 'closing_date', 'shift_date'];
    for (const col of candidates) {
      const { data, error: hErr } = await supabase
        .from('cash_closings')
        .select('*')
        .eq('user_id', userId)
        .order(col, { ascending: false })
        .limit(60);
      if (!hErr) {
        setMyHistoryRows(data || []);
        return;
      }
    }
  }, []);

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

      const { row: current, allRows, colName } = await fetchClosingForDate(
        closeDate,
        activeMode,
        isPrivilegedViewer,
        profile.id
      );
      setDateColName(colName);
      setClosingRow(current);
      setAllClosingsForDate(allRows);

      const accountForBills =
        activeMode === 'shared' ? null : current?.user_id || profile.id;

      const breakdown = await computeCashBreakdownForDate(
        closeDate,
        activeMode,
        accountForBills
      );

      setCashBillsTotal(breakdown.cashSales);
      setCashDueReceivedTotal(breakdown.cashDueReceived);
      setCashExpenseTotal(breakdown.cashExpense);
      setUpiTotal(breakdown.upiSum);
      setDueTotal(breakdown.dueSum);

      if (current) {
        const openVal = Number(current.opening_cash ?? 0);
        setOpeningCashInput(String(openVal));
        setOpeningLocked(openVal > 0 || Boolean(current.opening_locked));
        const savedActual = current.closing_cash ?? current.actual_cash;
        if (savedActual !== null && savedActual !== undefined) {
          setFinalCashInput(String(savedActual));
        } else {
          setFinalCashInput('');
        }
      } else {
        setOpeningCashInput('');
        setOpeningLocked(false);
        setFinalCashInput('');
      }

      setOwnerOverrideUnlocked(false);
      await loadPersonalHistory(profile.id);
    } catch (err) {
      setError(err?.message || 'ক্যাশ তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [
    profile?.id,
    closeDate,
    isPrivilegedViewer,
    fetchClosingForDate,
    computeCashBreakdownForDate,
    loadPersonalHistory,
  ]);

  useEffect(() => {
    loadCashData();
  }, [loadCashData]);

  const handleDateChange = (nextDate) => {
    setError('');
    setMessage('');
    setOwnerOverrideUnlocked(false);
    if (!nextDate) return;
    if (!isPrivilegedViewer && nextDate !== todayIso) {
      setError('স্টাফ শুধুমাত্র আজকের তারিখের হিসাব দেখতে ও এন্ট্রি করতে পারবেন।');
      setCloseDate(todayIso);
      return;
    }
    setCloseDate(nextDate);
  };

  const openOwnerAuthModal = (purpose) => {
    if (!isStrictOwner) {
      setError('শুধুমাত্র Owner এই কাজটি করতে পারবেন।');
      return;
    }
    setAuthPurpose(purpose);
    setOwnerPasswordInput('');
    setAuthError('');
    setAuthModalOpen(true);
  };

  const executeDrawerModeToggle = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের ড্রয়ার মোড পরিবর্তন করা যাবে।');
      return;
    }
    if (!isStrictOwner || modeSaving) return;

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

      await recordActivityLog({
        userId: profile?.id,
        userName: currentUserName,
        userRole: profile?.role,
        actionType: 'DRAWER_MODE_CHANGE',
        entityType: 'shop_shifts',
        entityId: existingShift?.id || todayIso,
        description: `Drawer mode changed to ${nextMode} for ${todayIso}`,
        metadata: { drawer_mode: nextMode },
      });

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

  const handleVerifyOwnerPassword = async (e) => {
    e.preventDefault();
    const pwd = String(ownerPasswordInput || '').trim();
    if (!pwd) {
      setAuthError('Owner লগইন পাসওয়ার্ড দিন।');
      return;
    }
    const email = profile?.email;
    if (!email) {
      setAuthError('Owner অ্যাকাউন্টের ইমেইল পাওয়া যাচ্ছে না।');
      return;
    }

    setAuthChecking(true);
    setAuthError('');
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email,
        password: pwd,
      });
      if (authErr) {
        setAuthError('ভুল Owner পাসওয়ার্ড! অনুমোদন দেওয়া যায়নি।');
        return;
      }

      const purpose = authPurpose;
      setAuthModalOpen(false);
      setOwnerPasswordInput('');
      setAuthPurpose(null);

      if (purpose === 'DRAWER_MODE') {
        await executeDrawerModeToggle();
      } else if (purpose === 'UNLOCK_CLOSING') {
        setOwnerOverrideUnlocked(true);
        setMessage(
          'Owner পাসওয়ার্ড যাচাই হয়েছে। এখন Final Cash এডিট করতে পারবেন।'
        );
      }
    } catch {
      setAuthError('পাসওয়ার্ড যাচাই করা যায়নি।');
    } finally {
      setAuthChecking(false);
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
      // NOT NULL constraints safe defaults on initial opening save
      const payload = {
        [dateColName]: todayIso,
        user_id: profile?.id,
        user_name: currentUserName,
        opening_cash: amt,
        opening_locked: true,
        system_expected_cash: amt,
        expected_cash: amt,
        actual_cash: 0,
        difference: 0,
        drawer_mode: drawerMode,
        status: 'open',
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
        actionType: 'OPENING_CASH_LOCKED',
        entityType: 'cash_closings',
        entityId: closingRow?.id || todayIso,
        description: `Opening cash ₹${amt} locked for ${todayIso} (${drawerMode})`,
      });

      setOpeningLocked(true);
      setMessage('✅ Opening Cash সেভ করা হয়েছে ও স্থায়ীভাবে লক হয়েছে।');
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
      const accountId =
        drawerMode === 'shared' ? null : closingRow?.user_id || profile?.id;
      const ownerRowId = closingRow?.user_id || profile?.id;
      const accountName = closingRow?.user_name || currentUserName;

      const breakdown = await computeCashBreakdownForDate(
        todayIso,
        drawerMode,
        accountId
      );

      const openAmt = Number(openingCashInput || closingRow?.opening_cash || 0);
      const computedExpected = Number(
        (
          openAmt +
          breakdown.cashSales +
          breakdown.cashDueReceived -
          breakdown.cashExpense
        ).toFixed(2)
      );
      const diff = Number((counted - computedExpected).toFixed(2));
      const wasOverride = isSubmitted && isStrictOwner && ownerOverrideUnlocked;

      const payload = {
        [dateColName]: todayIso,
        user_id: ownerRowId,
        user_name: accountName,
        opening_cash: openAmt,
        opening_locked: true,
        cash_sales: breakdown.cashSales,
        cash_due_received: breakdown.cashDueReceived,
        cash_expense: breakdown.cashExpense,
        closing_cash: counted,
        actual_cash: counted,
        system_expected_cash: computedExpected,
        expected_cash: computedExpected,
        difference: diff,
        upi_total: breakdown.upiSum,
        due_total: breakdown.dueSum,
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
        } cash closing for ${todayIso} (${
          drawerMode === 'shared' ? 'Shared' : accountName
        }) | Expected ₹${computedExpected}, Actual ₹${counted}, Diff ₹${diff}`,
        metadata: {
          date: todayIso,
          drawer_mode: drawerMode,
          account_user_id: ownerRowId,
          account_name: accountName,
          opening_cash: openAmt,
          cash_sales: breakdown.cashSales,
          cash_due_received: breakdown.cashDueReceived,
          cash_expense: breakdown.cashExpense,
          system_expected_cash: computedExpected,
          expected_cash: computedExpected,
          closing_cash: counted,
          actual_cash: counted,
          difference: diff,
          upi_excluded: breakdown.upiSum,
          due_excluded: breakdown.dueSum,
        },
      });

      setCashBillsTotal(breakdown.cashSales);
      setCashDueReceivedTotal(breakdown.cashDueReceived);
      setCashExpenseTotal(breakdown.cashExpense);
      setUpiTotal(breakdown.upiSum);
      setDueTotal(breakdown.dueSum);
      setOwnerOverrideUnlocked(false);
      setMessage(
        wasOverride
          ? '✅ Owner সংশোধন সেভ ও পুনরায় লক হয়েছে।'
          : '✅ ফাইনাল ক্যাশ সেভ করা হয়েছে ও স্থায়ীভাবে লক হয়েছে।'
      );
      await loadCashData();
    } catch (err) {
      setError(err?.message || 'ফাইনাল ক্যাশ সেভ করা যায়নি।');
    } finally {
      setSavingClosing(false);
    }
  };

  const displayedOpening = Number(
    closingRow?.opening_cash ?? openingCashInput ?? 0
  );
  const displayedCashSales =
    !isToday && closingRow?.cash_sales !== undefined
      ? Number(closingRow.cash_sales || 0)
      : cashBillsTotal;
  const displayedCashDueReceived =
    !isToday && closingRow?.cash_due_received !== undefined
      ? Number(closingRow.cash_due_received || 0)
      : cashDueReceivedTotal;
  const displayedCashExpense =
    !isToday && closingRow?.cash_expense !== undefined
      ? Number(closingRow.cash_expense || 0)
      : cashExpenseTotal;
  const displayedActualCash = Number(
    closingRow?.closing_cash ?? closingRow?.actual_cash ?? finalCashInput ?? 0
  );
  const diffAfterSubmit = Number(
    (displayedActualCash - expectedCash).toFixed(2)
  );

  return (
    <div className="space-y-4 pb-6">
      {/* Top Drawer Mode & Date Bar */}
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
          {isStrictOwner && isToday && (
            <button
              type="button"
              disabled={modeSaving}
              onClick={() => openOwnerAuthModal('DRAWER_MODE')}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-900 hover:bg-blue-100 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {drawerMode === 'separate'
                ? 'আজ একই ড্রয়ার করুন (Shared)'
                : 'আজ আলাদা ড্রয়ার করুন'}
            </button>
          )}

          <input
            type="date"
            min={isPrivilegedViewer ? undefined : todayIso}
            max={isPrivilegedViewer ? undefined : todayIso}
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

      {/* Tabs: Closing / My History (Read-only) / Owner Master Chart */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('CLOSING')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
            activeTab === 'CLOSING'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <Wallet className="h-3.5 w-3.5" /> ক্যাশ ক্লোজিং
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('HISTORY')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
            activeTab === 'HISTORY'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <History className="h-3.5 w-3.5" /> আমার হিস্ট্রি ({myHistoryRows.length})
        </button>

        {isStrictOwner && (
          <button
            type="button"
            onClick={() => setActiveTab('MASTER')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
              activeTab === 'MASTER'
                ? 'bg-blue-600 text-white'
                : 'border border-blue-200 bg-blue-50 text-blue-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Owner মাস্টার চার্ট (
            {allClosingsForDate.length})
          </button>
        )}
      </div>

      {/* Owner Password Verification Modal */}
      {authModalOpen && isStrictOwner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleVerifyOwnerPassword}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {authPurpose === 'DRAWER_MODE'
                    ? 'ড্রয়ার মোড বদলাতে Owner পাসওয়ার্ড দিন'
                    : 'লকড ক্যাশ এডিট করতে Owner পাসওয়ার্ড দিন'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-slate-500">
                অ্যাকাউন্ট:{' '}
                <strong className="text-slate-800">{profile?.email}</strong>
              </p>
              <input
                type="password"
                autoFocus
                value={ownerPasswordInput}
                onChange={(e) => setOwnerPasswordInput(e.target.value)}
                placeholder="Owner login password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              {authError && (
                <p className="text-xs font-semibold text-rose-700">
                  {authError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={authChecking}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {authChecking ? 'যাচাই হচ্ছে...' : 'অনুমোদন দিন'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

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
      ) : activeTab === 'HISTORY' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2">তারিখ</th>
                <th className="px-3 py-2">ড্রয়ার</th>
                <th className="px-3 py-2">Opening</th>
                <th className="px-3 py-2">জমা দেওয়া Final Cash</th>
                <th className="px-3 py-2">স্ট্যাটাস</th>
              </tr>
            </thead>
            <tbody>
              {myHistoryRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    আপনার পুরনো কোনো ক্যাশ ক্লোজিং রেকর্ড পাওয়া যায়নি।
                  </td>
                </tr>
              ) : (
                myHistoryRows.map((row) => {
                  const actualVal = row.closing_cash ?? row.actual_cash;
                  return (
                    <tr key={row.id} className="border-b border-slate-100">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {row.close_date ||
                          row.closing_date ||
                          row.shift_date ||
                          '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {row.drawer_mode === 'shared' ? 'Shared' : 'Separate'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        ₹{formatMoney(row.opening_cash)}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900">
                        {actualVal !== null && actualVal !== undefined
                          ? `₹${formatMoney(actualVal)}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          <Lock className="h-3 w-3" /> Read-only
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'MASTER' && isStrictOwner ? (
        <div className="space-y-3">
          {allClosingsForDate.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              {closeDate} তারিখের কোনো ক্যাশ ক্লোজিং রেকর্ড পাওয়া যায়নি।
            </div>
          ) : (
            allClosingsForDate.map((row) => {
              const rOpen = Number(row.opening_cash || 0);
              const rSales = Number(row.cash_sales ?? cashBillsTotal ?? 0);
              const rDueRec = Number(
                row.cash_due_received ?? cashDueReceivedTotal ?? 0
              );
              const rExp = Number(row.cash_expense ?? cashExpenseTotal ?? 0);
              const rExpected = Number(
                row.system_expected_cash ??
                  row.expected_cash ??
                  rOpen + rSales + rDueRec - rExp
              );
              const rawActual = row.closing_cash ?? row.actual_cash;
              const rActual = Number(rawActual || 0);
              const rDiff = Number((rActual - rExpected).toFixed(2));
              const isRowSubmitted =
                row.status === 'submitted' ||
                row.status === 'closed' ||
                Boolean(row.closed_at);

              return (
                <div
                  key={row.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {row.drawer_mode === 'shared'
                          ? 'একই ড্রয়ার (Shared)'
                          : `স্টাফ: ${row.user_name || row.user_id}`}
                      </p>
                      <p className="text-xs text-slate-500">
                        তারিখ: {closeDate} • UPI ও নতুন Due ড্রয়ার হিসাবে যুক্ত হয়নি
                      </p>
                    </div>
                    {isRowSubmitted ? (
                      rDiff === 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                          ✅ হিসাব মিলেছে (₹0)
                        </span>
                      ) : rDiff < 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-800">
                          <AlertTriangle className="h-3.5 w-3.5" /> ⚠️ কম আছে
                          (Short): ₹{formatMoney(Math.abs(rDiff))}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-800">
                          <AlertTriangle className="h-3.5 w-3.5" /> বেশি আছে
                          (Excess): ₹{formatMoney(rDiff)}
                        </span>
                      )
                    ) : (
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                        Final Cash বাকি
                      </span>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">Opening Cash:</span>
                      <p className="font-bold text-slate-900">
                        ₹{formatMoney(rOpen)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">
                        (+) আজকের নগদ বিক্রি:
                      </span>
                      <p className="font-bold text-blue-700">
                        ₹{formatMoney(rSales)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">
                        (+) আজকের বাকি আদায়:
                      </span>
                      <p className="font-bold text-emerald-700">
                        ₹{formatMoney(rDueRec)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">
                        (-) আজকের নগদ খরচ:
                      </span>
                      <p className="font-bold text-amber-700">
                        ₹{formatMoney(rExp)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">
                        (=) ড্রয়ারে থাকা উচিত:
                      </span>
                      <p className="font-extrabold text-slate-900">
                        ₹{formatMoney(rExpected)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <span className="text-slate-500">
                        হাতে গোনা জমা (Actual):
                      </span>
                      <p className="font-extrabold text-slate-900">
                        {isRowSubmitted ? `₹${formatMoney(rActual)}` : '—'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <>
          {/* Blind cash count rule: Staff sees summary ONLY after submit */}
          {canViewSummary && isStrictOwner && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Owner বিস্তারিত ক্যাশ চার্ট (
                  {drawerMode === 'shared' ? 'Shared' : currentUserName})
                </h3>
                {isSubmitted &&
                  (diffAfterSubmit === 0 ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      ✅ হিসাব মিলেছে (₹0)
                    </span>
                  ) : diffAfterSubmit < 0 ? (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800">
                      ⚠️ কম আছে (Short): ₹
                      {formatMoney(Math.abs(diffAfterSubmit))}
                    </span>
                  ) : (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-bold text-rose-800">
                      ⚠️ বেশি আছে (Excess): ₹{formatMoney(diffAfterSubmit)}
                    </span>
                  ))}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">Opening Cash</span>
                  <p className="text-sm font-bold text-slate-900">
                    ₹{formatMoney(displayedOpening)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">(+) আজকের নগদ বিক্রি</span>
                  <p className="text-sm font-bold text-blue-700">
                    ₹{formatMoney(displayedCashSales)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">(+) আজকের বাকি আদায়</span>
                  <p className="text-sm font-bold text-emerald-700">
                    ₹{formatMoney(displayedCashDueReceived)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">(-) আজকের নগদ খরচ</span>
                  <p className="text-sm font-bold text-amber-700">
                    ₹{formatMoney(displayedCashExpense)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">(=) Expected Cash</span>
                  <p className="text-sm font-extrabold text-slate-900">
                    ₹{formatMoney(expectedCash)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <span className="text-slate-500">Actual Final Cash</span>
                  <p className="text-sm font-extrabold text-slate-900">
                    ₹{formatMoney(displayedActualCash)}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                * তথ্যসূত্রে UPI: ₹{formatMoney(upiTotal)} এবং নতুন Due: ₹
                {formatMoney(dueTotal)} (কোনোটিই ড্রয়ারের ক্যাশে যুক্ত হয়নি)।
              </p>
            </div>
          )}

          {/* Step 1: Opening Cash */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Wallet className="h-4 w-4 text-blue-600" />
                ১. দোকান খোলার Opening Cash
              </h3>
              {(openingLocked || !isToday) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />{' '}
                  {isToday ? '✅ সেভ করা হয়েছে (Locked)' : 'Read-only'}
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

          {/* Step 2: Final Cash */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                ২. দিনের শেষে Final Cash আপলোড
              </h3>
              {isSubmitted &&
                isToday &&
                isStrictOwner &&
                !ownerOverrideUnlocked && (
                  <button
                    type="button"
                    onClick={() => openOwnerAuthModal('UNLOCK_CLOSING')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    <Unlock className="h-3.5 w-3.5" /> Owner Unlock
                  </button>
                )}
              {isSubmitted && !ownerOverrideUnlocked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" /> ✅
                  সেভ করা হয়েছে (Locked)
                </span>
              )}
            </div>

            {canViewSummary ? (
              <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                <p className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  ✅ সেভ করা হয়েছে — {closeDate} তারিখের ক্যাশ গণনা স্থায়ীভাবে
                  লকড।
                </p>
                <p>
                  হাতে গোনা জমা (Actual Final Cash):{' '}
                  <strong>₹{formatMoney(displayedActualCash)}</strong>
                </p>
                {isStrictOwner && (
                  <p>
                    Expected: ₹{formatMoney(expectedCash)} • পার্থক্য:{' '}
                    <span
                      className={
                        diffAfterSubmit === 0
                          ? 'font-bold text-emerald-700'
                          : 'font-bold text-rose-700'
                      }
                    >
                      {diffAfterSubmit === 0
                        ? '✅ হিসাব মিলেছে (₹0)'
                        : diffAfterSubmit < 0
                        ? `⚠️ কম আছে (Short): ₹${formatMoney(
                            Math.abs(diffAfterSubmit)
                          )}`
                        : `⚠️ বেশি আছে (Excess): ₹${formatMoney(
                            diffAfterSubmit
                          )}`}
                    </span>
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {isToday
                  ? 'ব্লাইন্ড কাউন্ট: ড্রয়ারে হাতে গোনা ক্যাশ জমা না দেওয়া পর্যন্ত সিস্টেমের Expected Cash দেখাবে না।'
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
