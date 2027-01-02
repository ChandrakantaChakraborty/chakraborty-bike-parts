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
  Users,
  UserCheck,
  Settings,
  LogIn,
  LogOut,
  History,
  X,
  ShieldCheck,
} from 'lucide-react';
import { recordActivityLog } from '../services/auditService';

const DEFAULT_AUDIT_SETTINGS = {
  auditItemCount: 3, // 0 - 10
  minPriceForAudit: 200, // ₹
};

function getAuditSettingsKey(shopId) {
  return `ck_audit_settings_${shopId || 'default'}`;
}

function getAttendanceKey(shopId, dateIso) {
  return `ck_attendance_${shopId || 'default'}_${dateIso}`;
}

function todayIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeLocal(isoOrTs) {
  if (!isoOrTs) return '—';
  const dt = new Date(isoOrTs);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function loadAuditSettings(shopId) {
  try {
    const raw = localStorage.getItem(getAuditSettingsKey(shopId));
    if (!raw) return { ...DEFAULT_AUDIT_SETTINGS };
    const parsed = JSON.parse(raw);
    const countNum = Number(parsed?.auditItemCount);
    const priceNum = Number(parsed?.minPriceForAudit);
    return {
      auditItemCount: Number.isFinite(countNum)
        ? Math.min(10, Math.max(0, Math.round(countNum)))
        : DEFAULT_AUDIT_SETTINGS.auditItemCount,
      minPriceForAudit: Number.isFinite(priceNum)
        ? Math.max(0, priceNum)
        : DEFAULT_AUDIT_SETTINGS.minPriceForAudit,
    };
  } catch {
    return { ...DEFAULT_AUDIT_SETTINGS };
  }
}

function pickRiskWeightedParts(
  parts,
  billItems = [],
  pastMismatches = new Set(),
  count = 3,
  minPrice = 200
) {
  if (!count || count <= 0) return [];

  // ওজনভিত্তিক (kg) বা owner যেগুলো অডিট থেকে বাদ দিয়েছে সেগুলো নেওয়া হবে না
  const auditable = (parts || []).filter((p) => {
    if (p.enable_blind_audit === false) return false;
    if (p.unit_type === 'weight' && p.enable_blind_audit !== true) return false;
    return true;
  });

  if (auditable.length === 0) return [];

  const salesMap = new Map();
  for (const item of billItems) {
    const key = item.part_id;
    salesMap.set(key, (salesMap.get(key) || 0) + Number(item.qty || 0));
  }

  const eligible = auditable.filter((p) => {
    const price = Number(
      p.retail_price ?? p.retail_mrp ?? p.cost_price ?? p.purchase_price ?? 0
    );
    return price >= minPrice;
  });

  const poolSource = eligible.length > 0 ? eligible : auditable;

  const scored = poolSource.map((p) => {
    const price = Number(
      p.cost_price ?? p.purchase_price ?? p.retail_price ?? p.retail_mrp ?? 0
    );
    const soldQty = salesMap.get(p.id) || 0;
    const mismatchBonus = pastMismatches.has(p.id) ? 25 : 0;
    const priceWeight = Math.min(30, price / 50);
    const salesWeight = Math.min(25, soldQty * 2);
    const lastAuditedMs = p.last_audited_at
      ? new Date(p.last_audited_at).getTime()
      : 0;
    const staleBonus =
      !lastAuditedMs || Number.isNaN(lastAuditedMs)
        ? 15
        : Math.min(15, (Date.now() - lastAuditedMs) / (1000 * 60 * 60 * 24 * 3));
    const jitter = Math.random() * 35;

    return {
      part: p,
      score: priceWeight + salesWeight + mismatchBonus + staleBonus + jitter,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.min(count, scored.length)).map((x) => x.part);
}

export default function BlindAudit({ onAuditLockChange }) {
  const { profile, shop, shopId: authShopId, isOwner } = useAuth();
  const shopId = authShopId || profile?.shop_id || shop?.id || null;
  const role = String(profile?.role || '').toLowerCase();
  const isStrictOwner = role === 'owner';
  const isPrivileged =
    Boolean(isOwner) || role === 'owner' || role === 'super_admin';

  const todayIso = todayIsoLocal();
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const isToday = selectedDate === todayIso;

  const [auditSettings, setAuditSettings] = useState(() =>
    loadAuditSettings(shopId)
  );
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinChecking, setPinChecking] = useState(false);
  const [settingsUnlocked, setSettingsUnlocked] = useState(false);
  const [settingsPanelOpen, setSettingsPanelOpen] = useState(false);
  const [draftCount, setDraftCount] = useState(auditSettings.auditItemCount);
  const [draftMinPrice, setDraftMinPrice] = useState(
    auditSettings.minPriceForAudit
  );

  useEffect(() => {
    const loaded = loadAuditSettings(shopId);
    setAuditSettings(loaded);
    setDraftCount(loaded.auditItemCount);
    setDraftMinPrice(loaded.minPriceForAudit);
  }, [shopId]);

  const [attendanceList, setAttendanceList] = useState([]);
  const [myAttendance, setMyAttendance] = useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  const [shift, setShift] = useState(null);
  const [audits, setAudits] = useState([]);
  const [historyAudits, setHistoryAudits] = useState([]);
  const [staffProfiles, setStaffProfiles] = useState([]);
  const [viewMode, setViewMode] = useState('MY'); // 'MY' | 'ALL' | 'HISTORY'
  const [selectedStaffFilter, setSelectedStaffFilter] = useState('ALL');
  const [counts, setCounts] = useState({});
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutItems, setCheckoutItems] = useState([]);
  const [checkoutCounts, setCheckoutCounts] = useState({});
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);

  const [loading, setLoading] = useState(true);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const shiftStatusUpper = String(shift?.status || '').toUpperCase();
  const isTodayShiftRecord = shift?.shift_date === todayIso;
  const isShopOpen = isTodayShiftRecord && shiftStatusUpper === 'OPEN';
  const isShopClosedToday = isTodayShiftRecord && shiftStatusUpper === 'CLOSED';
  const isShopClosedForSelectedDate =
    Boolean(shift?.id) && shiftStatusUpper === 'CLOSED';

  const isMyAttendanceLocked = Boolean(myAttendance?.is_locked);
  const hasCheckedInToday = Boolean(myAttendance?.check_in_at);
  const hasCheckedOutToday = Boolean(myAttendance?.check_out_at);

  const hasPendingAudit = useMemo(() => {
    if (!isToday || !isShopClosedToday || !profile?.id) return false;
    return audits.some((a) => {
      const assigneeId = a.assigned_user_id || a.staff_id;
      const statusLower = String(a.status || '').toLowerCase();
      const isLocked = Boolean(a.is_locked);
      return (
        assigneeId === profile.id &&
        !isLocked &&
        (statusLower === 'pending' || statusLower === 'assigned')
      );
    });
  }, [isToday, isShopClosedToday, profile?.id, audits]);

  const lockedPartIdsForMe = useMemo(() => {
    if (!profile?.id) return [];
    const ids = new Set();
    for (const a of audits) {
      const assigneeId = a.assigned_user_id || a.staff_id;
      const statusLower = String(a.status || '').toLowerCase();
      if (
        assigneeId === profile.id &&
        !a.is_locked &&
        (statusLower === 'pending' || statusLower === 'assigned') &&
        a.part_id
      ) {
        ids.add(a.part_id);
      }
    }
    for (const item of checkoutItems) {
      if (item.part_id) ids.add(item.part_id);
    }
    return Array.from(ids);
  }, [audits, checkoutItems, profile?.id]);

  useEffect(() => {
    window.__CK_BLIND_AUDIT_LOCKED_PARTS__ = lockedPartIdsForMe;
    return () => {
      window.__CK_BLIND_AUDIT_LOCKED_PARTS__ = [];
    };
  }, [lockedPartIdsForMe]);

  useEffect(() => {
    if (typeof onAuditLockChange === 'function') {
      onAuditLockChange(hasPendingAudit || checkoutModalOpen);
    }
    return () => {
      if (typeof onAuditLockChange === 'function') {
        onAuditLockChange(false);
      }
    };
  }, [hasPendingAudit, checkoutModalOpen, onAuditLockChange]);

  const fetchShiftForDate = useCallback(
    async (dateVal) => {
      if (!shopId) return null;
      const { data: dateRows, error: dateErr } = await supabase
        .from('shop_shifts')
        .select('*')
        .eq('shop_id', shopId)
        .eq('shift_date', dateVal)
        .order('id', { ascending: false })
        .limit(1);

      if (dateErr) throw dateErr;
      return dateRows?.[0] || null;
    },
    [shopId]
  );

  const loadAttendance = useCallback(async () => {
    if (!profile?.id || !shopId) return;
    try {
      const { data: todayRows, error: attErr } = await supabase
        .from('staff_attendance')
        .select('*')
        .eq('shop_id', shopId)
        .eq('attendance_date', todayIso);

      if (attErr) {
        const localKey = getAttendanceKey(shopId, todayIso);
        const localMap = JSON.parse(localStorage.getItem(localKey) || '{}');
        const rows = Object.values(localMap);
        setAttendanceList(rows);
        setMyAttendance(localMap[profile.id] || null);
        return;
      }

      const rows = todayRows || [];
      setAttendanceList(rows);
      const mine = rows.find((r) => r.staff_id === profile.id) || null;
      setMyAttendance(mine);
    } catch {
      const localKey = getAttendanceKey(shopId, todayIso);
      const localMap = JSON.parse(localStorage.getItem(localKey) || '{}');
      const rows = Object.values(localMap);
      setAttendanceList(rows);
      setMyAttendance(localMap[profile.id] || null);
    }
  }, [profile?.id, shopId, todayIso]);

  const loadAudits = useCallback(async () => {
    if (!profile?.id || !shopId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');

    try {
      const targetShift = await fetchShiftForDate(selectedDate);
      setShift(targetShift || null);

      if (isPrivileged) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, email, role')
          .eq('shop_id', shopId);
        setStaffProfiles(profs || []);
      }

      const { data: histRows } = await supabase
        .from('blind_audits')
        .select('*')
        .eq('shop_id', shopId)
        .or(`assigned_user_id.eq.${profile.id},staff_id.eq.${profile.id}`)
        .order('shift_date', { ascending: false })
        .limit(100);
      setHistoryAudits(histRows || []);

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
        .eq('shop_id', shopId)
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
  }, [profile?.id, shopId, selectedDate, todayIso, isPrivileged, fetchShiftForDate]);

  useEffect(() => {
    loadAudits();
    loadAttendance();
  }, [loadAudits, loadAttendance]);

  const profileNameMap = useMemo(() => {
    const map = new Map();
    for (const p of staffProfiles) {
      map.set(p.id, p.full_name || p.email || p.id);
    }
    return map;
  }, [staffProfiles]);

  const attendanceByStaffMap = useMemo(() => {
    const map = new Map();
    for (const r of attendanceList) {
      map.set(r.staff_id, r);
    }
    return map;
  }, [attendanceList]);

  const myAudits = useMemo(() => {
    if (!profile?.id) return [];
    return audits.filter(
      (a) => (a.assigned_user_id || a.staff_id) === profile.id
    );
  }, [audits, profile?.id]);

  const visibleAudits = useMemo(() => {
    if (!isPrivileged) return myAudits;
    if (viewMode === 'MY') return myAudits;
    if (viewMode === 'HISTORY') return historyAudits;
    if (selectedStaffFilter === 'ALL') return audits;
    return audits.filter(
      (a) => (a.assigned_user_id || a.staff_id) === selectedStaffFilter
    );
  }, [isPrivileged, viewMode, myAudits, historyAudits, audits, selectedStaffFilter]);

  const handleOpenAuditSettings = () => {
    if (!isStrictOwner) {
      setError('শুধুমাত্র Owner এই সেটিংস খুলতে পারবেন।');
      return;
    }
    setPinInput('');
    setPinError('');
    setPinModalOpen(true);
  };

  const handleVerifyPin = async (e) => {
    e.preventDefault();
    const enteredPassword = String(pinInput || '').trim();
    if (!enteredPassword) {
      setPinError('Owner লগইন পাসওয়ার্ড দিন।');
      return;
    }

    const ownerEmail = profile?.email;
    if (!ownerEmail) {
      setPinError('Owner অ্যাকাউন্টের ইমেইল পাওয়া যাচ্ছে না।');
      return;
    }

    setPinChecking(true);
    setPinError('');
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: ownerEmail,
        password: enteredPassword,
      });

      if (authErr) {
        setPinError('ভুল Owner লগইন পাসওয়ার্ড! সেটিংস খোলা যাবে না।');
        return;
      }

      setSettingsUnlocked(true);
      setPinModalOpen(false);
      setPinInput('');
      setPinError('');
      setDraftCount(auditSettings.auditItemCount);
      setDraftMinPrice(auditSettings.minPriceForAudit);
      setSettingsPanelOpen(true);
    } catch {
      setPinError('পাসওয়ার্ড যাচাই করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setPinChecking(false);
    }
  };

  const handleSaveAuditSettings = async () => {
    if (!isStrictOwner || !settingsUnlocked) {
      setError('সঠিক লগইন পাসওয়ার্ড ছাড়া সেটিংস সেভ করা যাবে না।');
      return;
    }
    const clampedCount = Math.min(10, Math.max(0, Number(draftCount) || 0));
    const safeMinPrice = Math.max(0, Number(draftMinPrice) || 0);

    const nextSettings = {
      auditItemCount: clampedCount,
      minPriceForAudit: safeMinPrice,
    };

    setAuditSettings(nextSettings);
    localStorage.setItem(
      getAuditSettingsKey(shopId),
      JSON.stringify(nextSettings)
    );

    await recordActivityLog({
      userId: profile?.id,
      userName: profile?.full_name,
      userRole: profile?.role,
      shopId,
      actionType: 'AUDIT_SETTINGS_UPDATE',
      entityType: 'audit_settings',
      entityId: String(shopId || '1'),
      description: `Count=${clampedCount}, MinPrice=₹${safeMinPrice}`,
      metadata: nextSettings,
    });

    setSettingsPanelOpen(false);
    setMessage(
      `অডিট সেটিংস সেভ হয়েছে: প্রতিদিন ${clampedCount}টি আইটেম, সর্বনিম্ন দাম ₹${safeMinPrice}।`
    );
  };

  const persistAttendanceRecord = async (record) => {
    const withShop = { ...record, ...(shopId ? { shop_id: shopId } : {}) };
    const localKey = getAttendanceKey(shopId, todayIso);
    const localMap = JSON.parse(localStorage.getItem(localKey) || '{}');
    localMap[profile.id] = withShop;
    localStorage.setItem(localKey, JSON.stringify(localMap));

    const { error: dbErr } = await supabase
      .from('staff_attendance')
      .upsert(withShop, { onConflict: 'staff_id,attendance_date' });
    if (dbErr && !/relation|does not exist/i.test(dbErr.message || '')) {
      throw dbErr;
    }
  };

  const handleCheckIn = async () => {
    if (!profile?.id || !shopId) return;
    if (isMyAttendanceLocked) {
      setError('আজকের ডিউটি ও অডিট স্থায়ীভাবে লক হয়ে গেছে।');
      return;
    }
    if (hasCheckedInToday) {
      setMessage('আজকের Check-In ইতিমধ্যেই সম্পন্ন হয়েছে।');
      return;
    }

    setAttendanceLoading(true);
    setError('');
    setMessage('');
    try {
      const nowIso = new Date().toISOString();
      const record = {
        shop_id: shopId,
        staff_id: profile.id,
        staff_name: profile?.full_name || profile?.email || 'Staff',
        attendance_date: todayIso,
        check_in_at: nowIso,
        check_out_at: myAttendance?.check_out_at || null,
        is_locked: false,
      };
      await persistAttendanceRecord(record);
      setMyAttendance(record);
      await loadAttendance();

      await recordActivityLog({
        userId: profile?.id,
        userName: profile?.full_name,
        userRole: profile?.role,
        shopId,
        actionType: 'ATTENDANCE_CHECK_IN',
        entityType: 'staff_attendance',
        entityId: `${profile.id}_${todayIso}`,
        description: `Check-In at ${formatTimeLocal(nowIso)}`,
      });

      setMessage('কাজে যোগ দেওয়া (Check-In) সফলভাবে সেভ হয়েছে।');
    } catch (err) {
      setError(err?.message || 'Check-In সেভ করা যায়নি।');
    } finally {
      setAttendanceLoading(false);
    }
  };

  const buildBlindAuditPoolForStaff = async (activeShift) => {
    const count = auditSettings.auditItemCount;
    const minPrice = auditSettings.minPriceForAudit;
    if (!count || count <= 0 || !shopId) return [];

    if (activeShift?.id) {
      const { data: existing } = await supabase
        .from('blind_audits')
        .select('*')
        .eq('shop_id', shopId)
        .eq('shift_id', activeShift.id)
        .or(`assigned_user_id.eq.${profile.id},staff_id.eq.${profile.id}`);
      if (existing && existing.length > 0) {
        return existing;
      }
    }

    const [{ data: partsRows }, { data: recentItems }, { data: pastMismatches }] =
      await Promise.all([
        supabase
          .from('parts')
          .select(
            'id, name, part_name, part_number, sku, rack_location, unit_type, enable_blind_audit, stock_qty, current_stock, cost_price, purchase_price, retail_price, retail_mrp, last_audited_at'
          )
          .eq('shop_id', shopId),
        supabase
          .from('bill_items')
          .select('part_id, qty')
          .eq('shop_id', shopId)
          .limit(1000),
        supabase
          .from('blind_audits')
          .select('part_id')
          .eq('shop_id', shopId)
          .eq('status', 'mismatch_alert')
          .limit(300),
      ]);

    const mismatchSet = new Set((pastMismatches || []).map((x) => x.part_id));
    const picked = pickRiskWeightedParts(
      partsRows || [],
      recentItems || [],
      mismatchSet,
      count,
      minPrice
    );

    const rowsToInsert = picked.map((part) => {
      const expected = Number(part.current_stock ?? part.stock_qty ?? 0);
      return {
        shop_id: shopId,
        shift_id: activeShift?.id || null,
        shift_date: todayIso,
        assigned_user_id: profile.id,
        staff_id: profile.id,
        part_id: part.id,
        part_name: part.part_name || part.name || 'Item',
        part_number: part.part_number || part.sku || 'N/A',
        rack_location: part.rack_location || 'Main Rack',
        expected_stock: expected,
        system_qty_snapshot: expected,
        status: 'pending',
        is_locked: false,
      };
    });

    if (rowsToInsert.length === 0) return [];

    const { data: inserted, error: insErr } = await supabase
      .from('blind_audits')
      .insert(rowsToInsert)
      .select();

    if (insErr) {
      throw insErr;
    }

    return inserted || [];
  };

  const handleStartCheckOutBlindAudit = async () => {
    if (!profile?.id || !shopId) return;
    if (isMyAttendanceLocked) {
      setError('আজকের ডিউটি ও অডিট স্থায়ীভাবে লক হয়ে গেছে।');
      return;
    }

    setAttendanceLoading(true);
    setError('');
    setMessage('');

    try {
      const targetShift = shift || (await fetchShiftForDate(todayIso));
      const count = auditSettings.auditItemCount;

      if (count <= 0) {
        await finalizeCheckOutAndLock([], {});
        return;
      }

      const items = await buildBlindAuditPoolForStaff(targetShift);
      if (items.length === 0) {
        await finalizeCheckOutAndLock([], {});
        return;
      }

      const initialCounts = {};
      for (const item of items) {
        if (item.counted_qty !== undefined && item.counted_qty !== null) {
          initialCounts[item.id] = String(item.counted_qty);
        }
      }
      setCheckoutItems(items);
      setCheckoutCounts(initialCounts);
      setCheckoutModalOpen(true);
    } catch (err) {
      setError(err?.message || 'ব্লাইন্ড অডিট শুরু করা যায়নি।');
    } finally {
      setAttendanceLoading(false);
    }
  };

  const allCheckoutFilled = useMemo(() => {
    if (checkoutItems.length === 0) return true;
    return checkoutItems.every((item) => {
      const val = checkoutCounts[item.id];
      if (val === undefined || val === '') return false;
      const num = Number(val);
      return Number.isFinite(num) && num >= 0;
    });
  }, [checkoutItems, checkoutCounts]);

  const finalizeCheckOutAndLock = async (items, countsMap) => {
    const nowIso = new Date().toISOString();

    for (const item of items) {
      const counted = Number(countsMap[item.id]);
      const expected = Number(
        item.expected_stock ?? item.system_qty_snapshot ?? 0
      );
      const discrepancy = Number((counted - expected).toFixed(3));
      const status = discrepancy === 0 ? 'matched' : 'mismatch_alert';

      if (!String(item.id).startsWith('local_')) {
        const { error: updErr } = await supabase
          .from('blind_audits')
          .update({
            counted_qty: counted,
            counted_stock: counted,
            counted_by: profile.id,
            status,
            is_locked: true,
            audited_by: profile.id,
            audited_by_name: profile?.full_name || profile?.email || 'Staff',
            completed_at: nowIso,
          })
          .eq('id', item.id)
          .eq('shop_id', shopId);
        if (updErr) throw updErr;
      }

      await recordActivityLog({
        userId: profile?.id,
        userName: profile?.full_name,
        userRole: profile?.role,
        shopId,
        actionType: 'BLIND_AUDIT_LOCKED',
        entityType: 'blind_audits',
        entityId: item.id,
        description: `${item.part_name}: Counted ${counted} (${status})`,
        metadata: { expected, counted, discrepancy, status, isLocked: true },
      });
    }

    const record = {
      shop_id: shopId,
      staff_id: profile.id,
      staff_name: profile?.full_name || profile?.email || 'Staff',
      attendance_date: todayIso,
      check_in_at: myAttendance?.check_in_at || nowIso,
      check_out_at: nowIso,
      is_locked: true,
    };
    await persistAttendanceRecord(record);
    setMyAttendance(record);
    setCheckoutModalOpen(false);
    setCheckoutItems([]);
    setCheckoutCounts({});
    setMessage('✅ আজকের ডিউটি ও অডিট সম্পন্ন হয়েছে (স্থায়ীভাবে লক)।');
    await loadAttendance();
    await loadAudits();
  };

  const handleSubmitCheckoutAudit = async () => {
    if (!allCheckoutFilled || checkoutSubmitting) return;
    setCheckoutSubmitting(true);
    setError('');
    try {
      await finalizeCheckOutAndLock(checkoutItems, checkoutCounts);
    } catch (err) {
      setError(err?.message || 'অডিট ও Check-Out জমা দেওয়া যায়নি।');
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const upsertTodayShift = useCallback(
    async (nextStatus, extraFields = {}) => {
      if (!shopId) throw new Error('দোকানের তথ্য (shop_id) পাওয়া যায়নি।');
      const { data: existingRows, error: findErr } = await supabase
        .from('shop_shifts')
        .select('id, drawer_mode, status')
        .eq('shop_id', shopId)
        .eq('shift_date', todayIso)
        .order('id', { ascending: false })
        .limit(1);
      if (findErr) throw findErr;

      const existing = existingRows?.[0] || null;
      if (existing?.id) {
        const existingStatus = String(existing.status || '').toUpperCase();
        if (existingStatus === 'CLOSED') {
          throw new Error(
            'আজকের দোকান ইতিমধ্যেই বন্ধ করা হয়েছে। আর খোলা যাবে না।'
          );
        }
        const { data: updated, error: updErr } = await supabase
          .from('shop_shifts')
          .update({
            status: nextStatus,
            ...extraFields,
          })
          .eq('id', existing.id)
          .eq('shop_id', shopId)
          .select()
          .single();
        if (updErr) throw updErr;
        return updated;
      }

      const { data: inserted, error: insErr } = await supabase
        .from('shop_shifts')
        .insert([
          {
            shop_id: shopId,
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
    [shopId, todayIso]
  );

  const handleOpenShop = async () => {
    if (!isToday) {
      setError('শুধু আজকের তারিখের শিফট খোলা যাবে।');
      return;
    }
    if (isShopClosedToday) {
      setError(
        'আজকের দোকান ইতিমধ্যেই বন্ধ করা হয়েছে। একদিনে একবারই খোলা ও বন্ধ করা যাবে।'
      );
      return;
    }
    if (isShopOpen) {
      setMessage('আজকের দোকান ইতিমধ্যেই খোলা আছে।');
      return;
    }

    setShiftLoading(true);
    setError('');
    setMessage('');
    try {
      await upsertTodayShift('OPEN', {
        opened_by: profile?.id || null,
        opened_at: new Date().toISOString(),
      });

      setMessage(
        'আজকের দোকান খোলা হয়েছে। (দিনশেষে দোকান বন্ধ করলে প্রত্যেকের জন্য আলাদা স্টক গণনার তালিকা তৈরি হবে)'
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
    if (!activeShift?.id || !shopId) return 0;

    const { data: existingAudits } = await supabase
      .from('blind_audits')
      .select('id')
      .eq('shop_id', shopId)
      .eq('shift_id', activeShift.id);

    if ((existingAudits || []).length > 0) {
      return existingAudits.length;
    }

    const perStaffCount = auditSettings.auditItemCount;
    if (perStaffCount <= 0) return 0;

    const [
      { data: allProfiles },
      { data: partsRows },
      { data: recentItems },
      { data: pastMismatches },
    ] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, role, full_name, email')
        .eq('shop_id', shopId),
      supabase
        .from('parts')
        .select(
          'id, name, part_name, part_number, sku, rack_location, unit_type, enable_blind_audit, stock_qty, current_stock, cost_price, purchase_price, retail_price, retail_mrp, last_audited_at'
        )
        .eq('shop_id', shopId),
      supabase
        .from('bill_items')
        .select('part_id, qty')
        .eq('shop_id', shopId)
        .limit(1000),
      supabase
        .from('blind_audits')
        .select('part_id')
        .eq('shop_id', shopId)
        .eq('status', 'mismatch_alert')
        .limit(300),
    ]);

    const staffOnly = (allProfiles || []).filter((p) => {
      const r = String(p.role || '').toLowerCase();
      return r !== 'owner' && r !== 'super_admin' && r !== 'admin';
    });

    const assigneeMap = new Map();
    for (const s of staffOnly) {
      assigneeMap.set(s.id, s);
    }
    if (profile?.id && !assigneeMap.has(profile.id)) {
      assigneeMap.set(profile.id, profile);
    }

    const assignees = Array.from(assigneeMap.values());
    const mismatchSet = new Set((pastMismatches || []).map((x) => x.part_id));
    const usedPartIds = new Set();
    const rowsToInsert = [];

    for (const user of assignees) {
      const pool = (partsRows || []).filter((p) => !usedPartIds.has(p.id));
      const picked = pickRiskWeightedParts(
        pool.length >= perStaffCount ? pool : partsRows || [],
        recentItems || [],
        mismatchSet,
        perStaffCount,
        auditSettings.minPriceForAudit
      );

      for (const part of picked) {
        usedPartIds.add(part.id);
        const expected = Number(part.current_stock ?? part.stock_qty ?? 0);
        rowsToInsert.push({
          shop_id: shopId,
          shift_id: activeShift.id,
          shift_date: activeShift.shift_date || todayIso,
          assigned_user_id: user.id,
          staff_id: user.id,
          part_id: part.id,
          part_name: part.part_name || part.name || 'Item',
          part_number: part.part_number || part.sku || 'N/A',
          rack_location: part.rack_location || 'Main Rack',
          expected_stock: expected,
          system_qty_snapshot: expected,
          status: 'pending',
          is_locked: false,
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
    if (isShopClosedToday) {
      setError('আজকের দোকান ইতিমধ্যেই বন্ধ করা হয়েছে।');
      return;
    }

    setShiftLoading(true);
    setError('');
    setMessage('');

    try {
      const latestShift = await upsertTodayShift('CLOSED', {
        closed_by: profile?.id || null,
        closed_at: new Date().toISOString(),
      });

      const createdCount = await generateEveningAuditsForShift(latestShift);
      await loadAudits();
      setMessage(
        createdCount > 0
          ? `দোকান বন্ধ হয়েছে। প্রত্যেকের জন্য আলাদাভাবে মোট ${createdCount}টি আইটেম তৈরি করা হয়েছে।`
          : 'দোকান বন্ধ হয়েছে। অডিট করার মতো কোনো আইটেম পাওয়া যায়নি (ওজনের ও বাদ দেওয়া আইটেম স্কিপ করা হয়েছে)।'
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

    if (audit.is_locked && !isStrictOwner) {
      setError(
        'এই রেকর্ডটি স্থায়ীভাবে লক করা হয়েছে। শুধুমাত্র Owner এডিট করতে পারবেন।'
      );
      return;
    }

    const assigneeId = audit.assigned_user_id || audit.staff_id;
    if (assigneeId !== profile?.id && !isPrivileged) {
      setError('এই আইটেমটি আপনার জন্য নয়। যার নামে দেওয়া হয়েছে, তিনিই জমা দেবেন।');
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
    const discrepancy = Number((counted - expected).toFixed(3));
    const status = discrepancy === 0 ? 'matched' : 'mismatch_alert';

    try {
      const { error: updateError } = await supabase
        .from('blind_audits')
        .update({
          counted_qty: counted,
          counted_stock: counted,
          counted_by: profile?.id,
          status,
          is_locked: true,
          audited_by: profile?.id,
          audited_by_name: profile?.full_name || profile?.email || 'User',
          completed_at: new Date().toISOString(),
        })
        .eq('id', audit.id)
        .eq('shop_id', shopId);

      if (updateError) throw updateError;

      await recordActivityLog({
        userId: profile?.id,
        userName: profile?.full_name,
        userRole: profile?.role,
        shopId,
        actionType: 'BLIND_AUDIT',
        entityType: 'blind_audits',
        entityId: audit.id,
        description: `${audit.part_name}: Counted ${counted} (${status})`,
        metadata: { expected, counted, discrepancy, status, isLocked: true },
      });

      setMessage(`"${audit.part_name}"-এর গণনা সেভ ও স্থায়ীভাবে লক হয়েছে।`);
      await loadAudits();
    } catch (err) {
      setError(err?.message || 'গণনা সেভ করা যায়নি।');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div>
          <p className="text-xs font-semibold text-slate-500">
            আজকের উপস্থিতি ({todayIso})
          </p>
          <p className="text-sm font-bold text-slate-900">
            {profile?.full_name || profile?.email || 'কর্মচারী'}
            {myAttendance?.check_in_at && (
              <span className="ml-2 text-xs font-medium text-slate-600">
                • In: {formatTimeLocal(myAttendance.check_in_at)}
                {myAttendance.check_out_at
                  ? ` • Out: ${formatTimeLocal(myAttendance.check_out_at)}`
                  : ''}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isMyAttendanceLocked ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-100 px-3.5 py-2 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              ✅ আজকের ডিউটি ও অডিট সম্পন্ন হয়েছে
            </span>
          ) : !hasCheckedInToday ? (
            <button
              type="button"
              disabled={attendanceLoading || !shopId}
              onClick={handleCheckIn}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              কাজে যোগ দিন (Check-In)
            </button>
          ) : (
            <button
              type="button"
              disabled={attendanceLoading || hasCheckedOutToday || !shopId}
              onClick={handleStartCheckOutBlindAudit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4" />
              ছুটি / দিন শেষ (Check-Out)
            </button>
          )}

          {isStrictOwner && (
            <button
              type="button"
              onClick={handleOpenAuditSettings}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <Settings className="h-4 w-4 text-blue-600" />
              অডিট সেটিংস
            </button>
          )}
        </div>
      </div>

      {pinModalOpen && isStrictOwner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleVerifyPin}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Owner লগইন পাসওয়ার্ড দিন
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-slate-500">
                অ্যাকাউন্ট: <strong className="text-slate-800">{profile?.email}</strong>
              </p>
              <input
                type="password"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Owner login password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              {pinError && (
                <p className="text-xs font-semibold text-rose-700">
                  {pinError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPinModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={pinChecking}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {pinChecking ? 'যাচাই হচ্ছে...' : 'খুলুন'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {isStrictOwner && settingsUnlocked && settingsPanelOpen && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              অডিট সেটিংস ({shop?.name || 'Shop'})
            </h3>
            <button
              type="button"
              onClick={() => setSettingsPanelOpen(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                প্রতিদিন কয়টি আইটেম গুনতে হবে (0–10)
              </label>
              <input
                type="number"
                min="0"
                max="10"
                value={draftCount}
                onChange={(e) =>
                  setDraftCount(
                    Math.min(10, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                সর্বনিম্ন দাম (Min Price for Audit ₹)
              </label>
              <input
                type="number"
                min="0"
                value={draftMinPrice}
                onChange={(e) =>
                  setDraftMinPrice(Math.max(0, Number(e.target.value) || 0))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          <p className="mt-2 text-[11px] text-slate-600">
            টিপস: ওজনের (kg) জিনিস ও যেসব আইটেমে &ldquo;অডিটে রাখুন&rdquo; বন্ধ
            করা আছে, সেগুলো অটো বাদ পড়বে।
          </p>

          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleSaveAuditSettings}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
            >
              সেটিংস সেভ করুন
            </button>
          </div>
        </div>
      )}

      {checkoutModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  দিনশেষে ব্লাইন্ড স্টক অডিট
                </h3>
                <p className="text-xs text-slate-500">
                  সিস্টেম স্টক লুকানো আছে। তাক থেকে গুনে প্রতিটি বক্সে আসল সংখ্যা
                  বসিয়ে দিন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {checkoutItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {item.part_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Code: {item.part_number || 'N/A'} • Rack:{' '}
                      {item.rack_location || 'Main Rack'}
                    </p>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    inputMode="decimal"
                    placeholder="সংখ্যা"
                    value={checkoutCounts[item.id] ?? ''}
                    onChange={(e) =>
                      setCheckoutCounts((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-right text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-3">
              <span className="text-xs text-slate-500">
                মোট আইটেম: <strong>{checkoutItems.length}</strong>
              </span>
              <button
                type="button"
                disabled={!allCheckoutFilled || checkoutSubmitting}
                onClick={handleSubmitCheckoutAudit}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                {checkoutSubmitting ? 'জমা হচ্ছে...' : 'সাবমিট ও ছুটি নিন'}
              </button>
            </div>
          </div>
        </div>
      )}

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
                : isShopClosedForSelectedDate
                ? 'bg-slate-200 text-slate-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {isShopOpen
              ? 'Shop OPEN'
              : isShopClosedForSelectedDate
              ? 'Shop CLOSED'
              : 'Not Opened'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isToday && !shift?.id && (
            <button
              type="button"
              disabled={shiftLoading || !shopId}
              onClick={handleOpenShop}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {shiftLoading ? 'খুলছে...' : 'দোকান খুলুন'}
            </button>
          )}

          {isToday && isShopOpen && (
            <button
              type="button"
              disabled={shiftLoading || !shopId}
              onClick={() => setConfirmCloseOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <Store className="h-3.5 w-3.5" />
              {shiftLoading ? 'বন্ধ হচ্ছে...' : 'দোকান বন্ধ করুন'}
            </button>
          )}

          {isToday && isShopClosedToday && (
            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700">
              <Lock className="h-3.5 w-3.5" /> আজকের শিফট সম্পন্ন
            </span>
          )}

          <input
            type="date"
            min={isPrivileged ? undefined : todayIso}
            max={isPrivileged ? undefined : todayIso}
            value={selectedDate}
            onChange={(e) => {
              setError('');
              setMessage('');
              setConfirmCloseOpen(false);
              if (!e.target.value) return;
              if (!isPrivileged && e.target.value !== todayIso) {
                setError(
                  'স্টাফ শুধুমাত্র আজকের তারিখের ডেটা দেখতে ও এন্ট্রি করতে পারবেন।'
                );
                setSelectedDate(todayIso);
                return;
              }
              setSelectedDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
          />

          <button
            type="button"
            onClick={() => {
              loadAudits();
              loadAttendance();
            }}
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
            {selectedDate} তারিখের অডিট শুধু দেখা যাবে (আজকের তারিখ {todayIso}{' '}
            নয়, তাই কোনো পরিবর্তন বা নতুন এন্ট্রি করা যাবে না)।
          </span>
        </div>
      )}

      {hasPendingAudit && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            আপনার আজকের স্টক গণনার সব আইটেম জমা না দেওয়া পর্যন্ত অন্য ট্যাবে
            যাওয়া যাবে না।
          </span>
        </div>
      )}

      {confirmCloseOpen && isToday && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="space-y-2">
              <p className="font-bold">
                আজকের শিফট বন্ধ করবেন? একদিনে একবারই দোকান খোলা ও বন্ধ করা যাবে।
              </p>
              <p className="text-xs text-amber-800">
                বন্ধ করলে প্রত্যেকের জন্য আলাদা স্টক গণনার তালিকা তৈরি হবে।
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

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('MY')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold ${
              viewMode === 'MY'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            {isPrivileged ? `আমার অডিট (${myAudits.length})` : 'আজকের অডিট'}
          </button>

          <button
            type="button"
            onClick={() => setViewMode('HISTORY')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold ${
              viewMode === 'HISTORY'
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            আমার রেকর্ড ({historyAudits.length})
          </button>

          {isPrivileged && (
            <button
              type="button"
              onClick={() => setViewMode('ALL')}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-bold ${
                viewMode === 'ALL'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              মাস্টার Audit রিপোর্ট ({audits.length})
            </button>
          )}
        </div>

        {isPrivileged && viewMode === 'ALL' && (
          <select
            value={selectedStaffFilter}
            onChange={(e) => setSelectedStaffFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-800"
          >
            <option value="ALL">সব স্টাফ ({audits.length})</option>
            {staffProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || p.email || p.id}
              </option>
            ))}
          </select>
        )}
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

      {isPrivileged && viewMode === 'ALL' && attendanceList.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            আজকের উপস্থিতি সারসংক্ষেপ
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1.5 pr-3">কর্মচারী</th>
                  <th className="py-1.5 pr-3">Check-In</th>
                  <th className="py-1.5 pr-3">Check-Out</th>
                  <th className="py-1.5">স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody>
                {attendanceList.map((att) => (
                  <tr key={att.staff_id} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 font-semibold text-slate-900">
                      {att.staff_name ||
                        profileNameMap.get(att.staff_id) ||
                        att.staff_id}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-700">
                      {formatTimeLocal(att.check_in_at)}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-700">
                      {formatTimeLocal(att.check_out_at)}
                    </td>
                    <td className="py-1.5">
                      {att.is_locked ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                          লকড / সম্পন্ন
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">
                          চলমান
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          তালিকা লোড হচ্ছে...
        </p>
      ) : viewMode === 'HISTORY' ? (
        historyAudits.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            আপনার বিগত কোনো অডিট রেকর্ড পাওয়া যায়নি।
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2">তারিখ</th>
                  <th className="px-3 py-2">আইটেম</th>
                  <th className="px-3 py-2">Check-In / Out</th>
                  <th className="px-3 py-2">সাবমিট সংখ্যা</th>
                  <th className="px-3 py-2">লক</th>
                </tr>
              </thead>
              <tbody>
                {historyAudits.map((row) => {
                  const att = attendanceByStaffMap.get(
                    row.assigned_user_id || row.staff_id
                  );
                  return (
                    <tr key={row.id} className="border-b border-slate-100">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {row.shift_date || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">
                        {row.part_name}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {formatTimeLocal(att?.check_in_at)} /{' '}
                        {formatTimeLocal(att?.check_out_at)}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900">
                        {row.counted_qty ?? row.counted_stock ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          <Lock className="h-3 w-3" /> Read-only
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : isToday && isShopOpen && viewMode !== 'ALL' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          দোকান খোলা আছে। দিনশেষে{' '}
          <span className="font-bold text-slate-900">দোকান বন্ধ করুন</span>{' '}
          চাপলে প্রত্যেকের জন্য আলাদা স্টক গণনার তালিকা তৈরি হবে। (POS Billing ও
          Stock আগের মতোই চালু আছে।)
        </div>
      ) : isToday && !shift?.id && viewMode !== 'ALL' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          আজকের শিফট এখনো শুরু হয়নি। শুরু করতে উপরে{' '}
          <span className="font-bold text-slate-900">দোকান খুলুন</span> চাপুন।
        </div>
      ) : visibleAudits.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {viewMode === 'MY' && isPrivileged
            ? 'আপনার নিজের জন্য কোনো আইটেম বাকি নেই। সবার রিপোর্ট দেখতে "মাস্টার Audit রিপোর্ট" বাটনে ক্লিক করুন।'
            : `${selectedDate} তারিখের জন্য কোনো অডিট রেকর্ড পাওয়া যায়নি।`}
        </p>
      ) : (
        <div className="space-y-3">
          {visibleAudits.map((audit) => {
            const statusLower = String(audit.status || '').toLowerCase();
            const isPending =
              statusLower === 'pending' || statusLower === 'assigned';
            const isMismatch = statusLower === 'mismatch_alert';
            const assigneeId = audit.assigned_user_id || audit.staff_id;
            const isMine = assigneeId === profile?.id;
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
            const computedDiscrepancy = Number(
              (audit.discrepancy ?? countedVal - expectedVal).toFixed(3)
            );
            const isRowLocked = Boolean(audit.is_locked);
            const canEditRow =
              isToday &&
              isPending &&
              ((isMine && !isRowLocked) || isPrivileged);
            const att = attendanceByStaffMap.get(assigneeId);

            return (
              <div
                key={audit.id}
                className={`rounded-xl border p-4 shadow-sm simple-card ${
                  isPrivileged && !isPending && computedDiscrepancy !== 0
                    ? 'border-rose-300 bg-rose-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {audit.part_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      Code: {audit.part_number || 'N/A'} • Rack:{' '}
                      {audit.rack_location || 'N/A'}
                      {isPrivileged && viewMode === 'ALL'
                        ? ` • দায়িত্বে: ${assigneeName}`
                        : ''}
                    </p>
                    {isPrivileged && viewMode === 'ALL' && att && (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Check-In: {formatTimeLocal(att.check_in_at)} |
                        Check-Out: {formatTimeLocal(att.check_out_at)}
                      </p>
                    )}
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
                      ? 'গণনা বাকি'
                      : isMismatch
                      ? 'গরমিল (Alert)'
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
                          ? 'font-bold text-rose-700'
                          : 'text-emerald-700'
                      }
                    >
                      {computedDiscrepancy > 0
                        ? `+${computedDiscrepancy}`
                        : computedDiscrepancy}
                    </span>
                  </p>
                )}

                {canEditRow ? (
                  <div className="mt-3 flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      inputMode="decimal"
                      placeholder="র‍্যাকে কত আছে?"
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
                      {isRowLocked ? ' • স্থায়ীভাবে লকড' : ''}
                    </span>
                  </div>
                ) : (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" />
                    <span>
                      {!isToday
                        ? 'Read-only (শুধু আজকের তারিখে গণনা জমা দেওয়া যাবে)'
                        : `অপেক্ষমান — শুধু ${assigneeName} এটি জমা দেবেন`}
                    </span>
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
