import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  ClipboardCheck,
  CheckCircle2,
  RefreshCw,
  Store,
  Lock,
  Info,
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

function pickRiskWeightedParts(
  parts,
  billItems = [],
  pastMismatches = new Set(),
  count = 10
) {
  const salesMap = new Map();
  for (const item of billItems) {
    const key = item.part_id;
    salesMap.set(key, (salesMap.get(key) || 0) + Number(item.qty || 0));
  }

  const scored = (parts || []).map((p) => {
    const price = Number(
      p.cost_price ?? p.purchase_price ?? p.retail_price ?? 0
    );
    const soldQty = salesMap.get(p.id) || 0;
    const mismatchBonus = pastMismatches.has(p.id) ? 25 : 0;
    const priceWeight = Math.min(30, price / 50);
    const salesWeight = Math.min(25, soldQty * 2);
    const jitter = Math.random() * 45;
    return {
      part: p,
      score: priceWeight + salesWeight + mismatchBonus + jitter,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, count).map((x) => x.part);
}

export default function BlindAudit({ onAuditLockChange }) {
  const { profile, isOwner } = useAuth();
  const role = String(profile?.role || '').toLowerCase();
  const isPrivileged =
    Boolean(isOwner) || role === 'owner' || role === 'super_admin';

  const todayIso = todayIsoLocal();
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const isToday = selectedDate === todayIso;

  const [shift, setShift] = useState(null);
  const [audits, setAudits] = useState([]);
  const [staffProfiles, setStaffProfiles] = useState([]);
  const [selectedStaffFilter, setSelectedStaffFilter] = useState('ALL');
  const [counts, setCounts] = useState({});
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const shiftStatusUpper = String(shift?.status || '').toUpperCase();
  const isShopOpen = shiftStatusUpper === 'OPEN';
  const isShopClosedAfterOpen =
    Boolean(shift?.id) && shiftStatusUpper === 'CLOSED';

  // Role নির্বিশেষে (Owner/Super Admin/Staff) আজকের অডিট বাকি থাকলে অন্য ট্যাবে লক হবে
  const hasPendingAudit = useMemo(() => {
    if (!isToday || !isShopClosedAfterOpen || !profile?.id) return false;

    if (isPrivileged) {
      return audits.some((a) => {
        const statusLower = String(a.status || '').toLowerCase();
        return statusLower === 'pending' || statusLower === 'assigned';
      });
    }

    return audits.some((a) => {
      const assigneeId = a.assigned_user_id || a.staff_id;
      const statusLower = String(a.status || '').toLowerCase();
      return (
        assigneeId === profile.id &&
        (statusLower === 'pending' || statusLower === 'assigned')
      );
    });
  }, [isToday, isShopClosedAfterOpen, profile?.id, isPrivileged, audits]);

  useEffect(() => {
    if (typeof onAuditLockChange === 'function') {
      onAuditLockChange(hasPendingAudit);
    }
    return () => {
      if (typeof onAuditLockChange === 'function') {
        onAuditLockChange(false);
      }
    };
  }, [hasPendingAudit, onAuditLockChange]);

  const fetchShiftForDate = useCallback(async (dateVal, fallbackLatest) => {
    const { data: dateRows, error: dateErr } = await supabase
      .from('shop_shifts')
      .select('*')
      .eq('shift_date', dateVal)
      .order('id', { ascending: false })
      .limit(1);

    if (dateErr) throw dateErr;
    if (dateRows?.[0]) return dateRows[0];

    if (fallbackLatest) {
      const { data: latestRows, error: latestErr } = await supabase
        .from('shop_shifts')
        .select('*')
        .order('opened_at', { ascending: false })
        .limit(1);
      if (latestErr) throw latestErr;
      return latestRows?.[0] || null;
    }

    return null;
  }, []);

  const loadAudits = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    setError('');

    try {
      const targetShift = await fetchShiftForDate(
        selectedDate,
        selectedDate === todayIso
      );
      setShift(targetShift || null);

      if (isPrivileged) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, email, role');
        setStaffProfiles(profs || []);
      }

      if (!targetShift) {
        setAudits([]);
        return;
      }

      const statusUpper = String(targetShift.status || '').toUpperCase();
      if (statusUpper !== 'CLOSED' && selectedDate === todayIso) {
        setAudits([]);
        return;
      }

      let query = supabase
        .from('blind_audits')
        .select('*')
        .or(`shift_id.eq.${targetShift.id},shift_date.eq.${selectedDate}`)
        .order('created_at', { ascending: true });

      if (!isPrivileged) {
        query = query.or(
          `assigned_user_id.eq.${profile.id},staff_id.eq.${profile.id}`
        );
      }

      const { data, error: auditErr } = await query;
      if (auditErr) throw auditErr;
      setAudits(data || []);
    } catch (err) {
      setError(err?.message || 'অডিট লিস্ট লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [profile?.id, selectedDate, todayIso, isPrivileged, fetchShiftForDate]);

  useEffect(() => {
    loadAudits();
  }, [loadAudits]);

  const profileNameMap = useMemo(() => {
    const map = new Map();
    for (const p of staffProfiles) {
      map.set(p.id, p.full_name || p.email || p.id);
    }
    return map;
  }, [staffProfiles]);

  const visibleAudits = useMemo(() => {
    if (!isPrivileged || selectedStaffFilter === 'ALL') return audits;
    return audits.filter(
      (a) => (a.assigned_user_id || a.staff_id) === selectedStaffFilter
    );
  }, [audits, isPrivileged, selectedStaffFilter]);

  const upsertTodayShift = useCallback(
    async (nextStatus, extraFields = {}) => {
      const { data: existingRows, error: findErr } = await supabase
        .from('shop_shifts')
        .select('id, drawer_mode')
        .eq('shift_date', todayIso)
        .order('id', { ascending: false })
        .limit(1);
      if (findErr) throw findErr;

      const existing = existingRows?.[0] || null;
      if (existing?.id) {
        const { data: updated, error: updErr } = await supabase
          .from('shop_shifts')
          .update({
            status: nextStatus,
            ...extraFields,
          })
          .eq('id', existing.id)
          .select()
          .single();
        if (updErr) throw updErr;
        return updated;
      }

      const { data: inserted, error: insErr } = await supabase
        .from('shop_shifts')
        .insert([
          {
            shift_date: todayIso,
            drawer_mode: 'separate',
            status: nextStatus,
            ...extraFields,
          },
        ])
        .select()
        .single();
      if (insErr) throw insErr;
      return inserted;
    },
    [todayIso]
  );

  const handleOpenShop = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের শিফট খোলা যাবে।');
      return;
    }

    setShiftLoading(true);
    setError('');
    setMessage('');
    try {
      const { error: rpcErr } = await supabase.rpc('set_shop_shift_status', {
        p_action: 'OPEN',
      });

      if (rpcErr) {
        await upsertTodayShift('OPEN', {
          opened_by: profile?.id || null,
          opened_at: new Date().toISOString(),
        });
      }

      setMessage(
        'দোকান খোলা হয়েছে। (দিনশেষে দোকান বন্ধ করলে স্টক গণনার তালিকা তৈরি হবে)'
      );
      await loadAudits();
    } catch (err) {
      await loadAudits();
      setError(err?.message || 'দোকান খুলতে সমস্যা হয়েছে।');
    } finally {
      setShiftLoading(false);
    }
  };

  async function generateEveningAuditsForShift(activeShift) {
    if (!activeShift?.id) return 0;

    const { data: rpcCount, error: rpcErr } = await supabase.rpc(
      'generate_daily_blind_audits',
      {
        p_shift_id: activeShift.id,
        p_per_user_count: 10,
        p_cooldown_days: 7,
      }
    );

    if (!rpcErr) {
      const { data: checkRows } = await supabase
        .from('blind_audits')
        .select('id')
        .eq('shift_id', activeShift.id);
      if ((checkRows || []).length > 0) {
        return Number(rpcCount ?? checkRows.length);
      }
    }

    const [
      { data: staffRows },
      { data: partsRows },
      { data: recentItems },
      { data: pastMismatches },
    ] = await Promise.all([
      supabase.from('profiles').select('id, role, full_name, email'),
      supabase
        .from('parts')
        .select(
          'id, name, part_name, rack_location, stock_qty, current_stock, cost_price, purchase_price, retail_price'
        ),
      supabase.from('bill_items').select('part_id, qty').limit(1000),
      supabase
        .from('blind_audits')
        .select('part_id')
        .eq('status', 'mismatch_alert')
        .limit(300),
    ]);

    const targets = (staffRows || []).filter((p) => {
      const r = String(p.role || '').toLowerCase();
      return r !== 'owner' && r !== 'super_admin' && r !== 'admin';
    });

    const assignees = targets.length > 0 ? targets : [profile].filter(Boolean);
    const mismatchSet = new Set(
      (pastMismatches || []).map((x) => x.part_id)
    );
    const usedPartIds = new Set();
    const rowsToInsert = [];

    for (const staff of assignees) {
      const pool = (partsRows || []).filter((p) => !usedPartIds.has(p.id));
      const picked = pickRiskWeightedParts(
        pool.length >= 10 ? pool : partsRows || [],
        recentItems || [],
        mismatchSet,
        10
      );

      for (const part of picked) {
        usedPartIds.add(part.id);
        const expected = Number(part.stock_qty ?? part.current_stock ?? 0);
        rowsToInsert.push({
          shift_id: activeShift.id,
          shift_date: activeShift.shift_date || todayIso,
          assigned_user_id: staff.id,
          staff_id: staff.id,
          part_id: part.id,
          part_name: part.part_name || part.name || 'Part',
          rack_location: part.rack_location || 'Main Rack',
          expected_stock: expected,
          system_qty_snapshot: expected,
          status: 'pending',
        });
      }
    }

    if (rowsToInsert.length === 0) return 0;

    const { error: insErr } = await supabase
      .from('blind_audits')
      .insert(rowsToInsert);
    if (insErr) throw insErr;

    return rowsToInsert.length;
  }

  const handleConfirmCloseShop = async () => {
    setConfirmCloseOpen(false);
    if (!isToday) {
      setError('শুধু আজকের তারিখের শিফট বন্ধ করা যাবে।');
      return;
    }

    setShiftLoading(true);
    setError('');
    setMessage('');

    try {
      const { error: closeRpcErr } = await supabase.rpc(
        'set_shop_shift_status',
        {
          p_action: 'CLOSE',
        }
      );

      let latestShift = shift;
      if (closeRpcErr) {
        latestShift = await upsertTodayShift('CLOSED', {
          closed_by: profile?.id || null,
          closed_at: new Date().toISOString(),
        });
      } else {
        latestShift =
          (await fetchShiftForDate(todayIso, true)) || latestShift;
      }

      const createdCount = await generateEveningAuditsForShift(latestShift);
      await loadAudits();
      setMessage(
        `দোকান বন্ধ হয়েছে। স্টক গণনার জন্য ${createdCount}টি আইটেম যুক্ত করা হয়েছে।`
      );
    } catch (err) {
      await loadAudits();
      setError(err?.message || 'দোকান বন্ধ করতে সমস্যা হয়েছে।');
    } finally {
      setShiftLoading(false);
    }
  };

  const handleSubmitCount = async (audit) => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের অডিট জমা দেওয়া যাবে।');
      return;
    }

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

    const expected = Number(
      audit.expected_stock ?? audit.system_qty_snapshot ?? 0
    );
    const discrepancy = counted - expected;
    const status = discrepancy === 0 ? 'matched' : 'mismatch_alert';

    try {
      const { error: updateError } = await supabase
        .from('blind_audits')
        .update({
          counted_qty: counted,
          counted_stock: counted,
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

      setMessage(`"${audit.part_name}"-এর গণনা সেভ হয়েছে। ধন্যবাদ!`);
      await loadAudits();
    } catch (err) {
      setError(err?.message || 'গণনা সেভ করা যায়নি।');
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
            {isToday ? 'আজকের স্টক গণনা' : `${selectedDate} স্টক গণনা`}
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

        <div className="flex flex-wrap items-center gap-2">
          {isToday &&
            (!isShopOpen ? (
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
                onClick={() => setConfirmCloseOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Store className="h-3.5 w-3.5" />
                {shiftLoading ? 'বন্ধ হচ্ছে...' : 'দোকান বন্ধ করুন'}
              </button>
            ))}

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              setError('');
              setMessage('');
              setConfirmCloseOpen(false);
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
          />

          <button
            type="button"
            onClick={loadAudits}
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
            {selectedDate} তারিখের অডিট শুধু দেখা যাবে (আজকের তারিখ {todayIso} নয়, তাই কোনো পরিবর্তন বা নতুন এন্ট্রি করা যাবে না)।
          </span>
        </div>
      )}

      {hasPendingAudit && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            আজকের স্টক গণনার সব আইটেম জমা না দেওয়া পর্যন্ত অন্য ট্যাবে যাওয়া
            যাবে না।
          </span>
        </div>
      )}

      {confirmCloseOpen && isToday && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="space-y-2">
              <p className="font-bold">
                আজকের শিফট বন্ধ করবেন? বন্ধ করলে স্টক গণনার জন্য নিয়মিত তালিকা
                তৈরি হবে।
              </p>
              <p className="text-xs text-amber-800">
                POS Billing ও Parts আগের মতোই চালু থাকবে।
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmCloseShop}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  নিশ্চিত করুন
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCloseOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
                >
                  বাতিল
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isPrivileged && audits.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700">
            <Lock className="h-4 w-4 text-blue-600" />
            <span>তালিকা ফিল্টার:</span>
          </div>
          <select
            value={selectedStaffFilter}
            onChange={(e) => setSelectedStaffFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-800"
          >
            <option value="ALL">সব তালিকা ({audits.length})</option>
            {staffProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || p.email || p.id}
              </option>
            ))}
          </select>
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
          তালিকা লোড হচ্ছে...
        </p>
      ) : isToday && isShopOpen ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          দোকান খোলা আছে। দিনশেষে{' '}
          <span className="font-bold text-slate-900">দোকান বন্ধ করুন</span>{' '}
          চাপলে স্টক গণনার তালিকা তৈরি হবে। (POS Billing ও Parts আগের মতোই চালু
          আছে।)
        </div>
      ) : isToday && !isShopClosedAfterOpen ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          এই সেকশন এখন বন্ধ আছে। শুরু করতে উপরে{' '}
          <span className="font-bold text-slate-900">দোকান খুলুন</span> চাপুন।
          (POS Billing ও Parts আগের মতোই চালু আছে।)
        </div>
      ) : visibleAudits.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {selectedDate} তারিখের জন্য কোনো অডিট রেকর্ড পাওয়া যায়নি।
        </p>
      ) : (
        <div className="space-y-3">
          {visibleAudits.map((audit) => {
            const statusLower = String(audit.status || '').toLowerCase();
            const isPending =
              statusLower === 'pending' || statusLower === 'assigned';
            const isMismatch = statusLower === 'mismatch_alert';
            const assigneeId = audit.assigned_user_id || audit.staff_id;
            const assigneeName =
              profileNameMap.get(assigneeId) ||
              audit.audited_by_name ||
              'Staff';
            const expectedVal = Number(
              audit.expected_stock ?? audit.system_qty_snapshot ?? 0
            );
            const countedVal = Number(
              audit.counted_stock ?? audit.counted_qty ?? 0
            );
            const computedDiscrepancy =
              audit.discrepancy ?? countedVal - expectedVal;

            return (
              <div
                key={audit.id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {audit.part_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Rack: {audit.rack_location || 'N/A'}
                      {isPrivileged ? ` • দায়িত্বে: ${assigneeName}` : ''}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      isPending
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {isPending
                      ? 'গণনা বাকি'
                      : isMismatch
                      ? 'যাচাই বাকি'
                      : 'সম্পন্ন'}
                  </span>
                </div>

                {isPrivileged && !isPending && (
                  <p className="mt-2 text-xs font-semibold text-slate-700">
                    সিস্টেম স্টক: {expectedVal} | গোনা হয়েছে: {countedVal} |
                    পার্থক্য:{' '}
                    <span
                      className={
                        computedDiscrepancy !== 0
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }
                    >
                      {computedDiscrepancy}
                    </span>
                  </p>
                )}

                {isPending && isToday ? (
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
                ) : !isPending ? (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      জমা দিয়েছেন: {audit.audited_by_name || assigneeName}
                    </span>
                  </div>
                ) : (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Read-only (শুধু আজকের তারিখে গণনা জমা দেওয়া যাবে)</span>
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
