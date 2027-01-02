import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Lock, ShieldCheck, X, FileText, Image as ImageIcon, Printer, MessageCircle } from 'lucide-react';
import { supabase } from './config/supabase';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import Login from './pages/Login';
import PosBilling from './pages/PosBilling';
import Parts from './pages/Parts';
import BlindAudit from './pages/BlindAudit';
import CashClosing from './pages/CashClosing';
import ActivityLogs from './pages/ActivityLogs';
import AiAssistant from './pages/AiAssistant';
import CustomerCatalog from './pages/CustomerCatalog';
import ShopRegister from './pages/ShopRegister';
import ShopLinkFinder from './pages/ShopLinkFinder';
import {
  DUE_SORT_OPTIONS,
  getDueLedger,
  groupDueEntriesByCustomer,
  settleCustomerDuePayment,
  settleDuePayment,
} from './services/auditService';
import {
  buildCustomerDueTextMessage,
  openWhatsAppText,
  createCustomerDuePdfBlob,
  createCustomerDueImageBlob,
  shareFileOrFallback,
} from './services/whatsappShareService';

const SENSITIVE_PATHS = new Set(['/inventory', '/logs', '/ai']);

function getInventoryTitle(businessType) {
  switch (businessType) {
    case 'grocery':
    case 'stationery':
      return 'Stock';
    default:
      return 'Spare Parts';
  }
}

function isPublicPath(pathname) {
  return (
    pathname === '/catalog' ||
    pathname.startsWith('/catalog/') ||
    pathname === '/register-shop' ||
    pathname === '/find-shop-links'
  );
}

const AuditLockContext = createContext({
  auditLocked: false,
  setAuditLocked: () => {},
});

export function useAuditLock() {
  return useContext(AuditLockContext);
}

const RouteSecurityContext = createContext({
  unlockedPath: null,
  requestSensitiveAccess: () => {},
  clearUnlockedPath: () => {},
});

export function useRouteSecurity() {
  return useContext(RouteSecurityContext);
}

function AuditLockProvider({ children }) {
  const [auditLocked, setAuditLockedState] = useState(false);
  const setAuditLocked = useCallback((locked) => {
    setAuditLockedState(Boolean(locked));
  }, []);
  return (
    <AuditLockContext.Provider value={{ auditLocked, setAuditLocked }}>
      {children}
    </AuditLockContext.Provider>
  );
}

function AuditLockedRoute({ children }) {
  const { auditLocked } = useAuditLock();
  const { isOwner, isManager, isPlatformAdmin } = useAuth();
  const location = useLocation();
  const isPrivileged = isOwner || isManager || isPlatformAdmin;

  if (isPrivileged && auditLocked && location.pathname !== '/blind-audit') {
    return <Navigate to="/blind-audit" replace />;
  }
  return children;
}

function RoutePasswordModal({ open, targetPath, onCancel, onVerified }) {
  const { profile, businessType, shop } = useAuth();
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (open) {
      setPassword('');
      setErrorMsg('');
      setChecking(false);
    }
  }, [open, targetPath]);

  if (!open) return null;

  const resolvedType = businessType || shop?.business_type || 'bike_parts';
  const sectionNames = {
    '/inventory': getInventoryTitle(resolvedType),
    '/logs': 'Logs',
    '/ai': 'AI',
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const entered = String(password || '').trim();
    const email = String(profile?.email || '').trim();

    if (!email || !entered) {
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
      onVerified(targetPath);
    } catch {
      setErrorMsg('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন।');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                এই সেকশনে প্রবেশ করতে Owner পাসওয়ার্ড দিন
              </h3>
              <p className="text-xs text-slate-500">
                সেকশন: <strong>{sectionNames[targetPath] || targetPath}</strong> •{' '}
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
            placeholder="Owner লগইন পাসওয়ার্ড"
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

function SensitiveRouteGuard({ path, title, children }) {
  const { isOwner, isManager, isPlatformAdmin } = useAuth();
  const location = useLocation();
  const { unlockedPath, requestSensitiveAccess } = useRouteSecurity();

  const canAccess = isOwner || isManager || isPlatformAdmin;

  if (!canAccess) {
    return <Navigate to="/pos" replace />;
  }

  const isUnlockedForCurrentRoute =
    unlockedPath === path && location.pathname === path;

  if (!isUnlockedForCurrentRoute) {
    return (
      <AppShell title={title}>
        <div className="mx-auto mt-8 max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <Lock className="mx-auto h-8 w-8 text-blue-600" />
          <h3 className="mt-3 text-base font-bold text-slate-900">
            এই সেকশনে প্রবেশ করতে Owner পাসওয়ার্ড দিন
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            নিরাপত্তার স্বার্থে {title} স্বয়ংক্রিয়ভাবে লক হয়ে গেছে।
          </p>
          <button
            type="button"
            onClick={() => requestSensitiveAccess(path)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
          >
            <ShieldCheck className="h-4 w-4" /> পাসওয়ার্ড দিয়ে খুলুন
          </button>
        </div>
      </AppShell>
    );
  }

  return <AppShell title={title}>{children}</AppShell>;
}

function RouterSecurityShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isOwner, isManager, isPlatformAdmin } = useAuth();

  const canAccessSensitive = isOwner || isManager || isPlatformAdmin;
  const [unlockedPath, setUnlockedPath] = useState(null);
  const [pendingPath, setPendingPath] = useState(null);

  useEffect(() => {
    const currentPath = location.pathname;
    if (isPublicPath(currentPath)) return;
    if (!SENSITIVE_PATHS.has(currentPath)) {
      setUnlockedPath(null);
    } else if (!canAccessSensitive) {
      setUnlockedPath(null);
      setPendingPath(null);
      navigate('/pos', { replace: true });
    } else if (unlockedPath && unlockedPath !== currentPath) {
      setUnlockedPath(null);
      setPendingPath(currentPath);
    }
  }, [location.pathname, canAccessSensitive, unlockedPath, navigate]);

  const requestSensitiveAccess = useCallback(
    (targetPath) => {
      if (!canAccessSensitive) {
        navigate('/pos', { replace: true });
        return;
      }
      setUnlockedPath(null);
      setPendingPath(targetPath);
    },
    [canAccessSensitive, navigate]
  );

  const clearUnlockedPath = useCallback(() => {
    setUnlockedPath(null);
  }, []);

  const handleCancelModal = useCallback(() => {
    setPendingPath(null);
    if (
      SENSITIVE_PATHS.has(location.pathname) &&
      unlockedPath !== location.pathname
    ) {
      navigate('/pos', { replace: true });
    }
  }, [location.pathname, unlockedPath, navigate]);

  const handleVerified = useCallback(
    (targetPath) => {
      setUnlockedPath(targetPath);
      setPendingPath(null);
      if (location.pathname !== targetPath) {
        navigate(targetPath);
      }
    },
    [location.pathname, navigate]
  );

  return (
    <RouteSecurityContext.Provider
      value={{
        unlockedPath,
        requestSensitiveAccess,
        clearUnlockedPath,
      }}
    >
      {children}
      <RoutePasswordModal
        open={Boolean(pendingPath) && canAccessSensitive}
        targetPath={pendingPath}
        onCancel={handleCancelModal}
        onVerified={handleVerified}
      />
    </RouteSecurityContext.Provider>
  );
}

function BlindAuditRouteView() {
  const { setAuditLocked } = useAuditLock();
  useEffect(() => {
    return () => setAuditLocked(false);
  }, [setAuditLocked]);

  return (
    <AppShell title="Blind Audit">
      <BlindAudit onAuditLockChange={setAuditLocked} />
    </AppShell>
  );
}

function DueLedgerSection() {
  const { shopId, shop } = useAuth();
  const [sortBy, setSortBy] = useState('oldest');
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState([]);
  const [totalDue, setTotalDue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [openCustomerKey, setOpenCustomerKey] = useState(null);
  const [customerPayInputs, setCustomerPayInputs] = useState({});
  const [customerPayMethods, setCustomerPayMethods] = useState({});
  const [billPayInputs, setBillPayInputs] = useState({});
  const [billPayMethods, setBillPayMethods] = useState({});
  const [savingKey, setSavingKey] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');

  const loadLedger = useCallback(
    async (activeCheck = () => true) => {
      setLoading(true);
      const res = await getDueLedger({ sortBy, search, shopId });
      if (!activeCheck()) return;

      const grouped =
        Array.isArray(res?.customers) && res.customers.length > 0
          ? res.customers
          : groupDueEntriesByCustomer(res?.items || [], sortBy);

      setCustomers(grouped);
      setTotalDue(res?.totalDue || 0);
      setLoading(false);
    },
    [sortBy, search, shopId]
  );

  useEffect(() => {
    let active = true;
    loadLedger(() => active);
    return () => {
      active = false;
    };
  }, [loadLedger]);

  const handleSettleCustomer = async (customer) => {
    const key = customer.customerKey;
    const rawVal = customerPayInputs[key] ?? customer.totalDue;
    const method = customerPayMethods[key] || 'cash';
    setSavingKey(`cust:${key}`);
    setStatusMsg('');

    const res = await settleCustomerDuePayment({
      entries: customer.entries || [],
      amountPaidNow: rawVal,
      paymentMethod: method,
      shopId,
    });

    setSavingKey(null);
    if (!res.ok) {
      setStatusMsg(res.error || 'শোধ সেভ করা যায়নি।');
      return;
    }

    setStatusMsg(
      `${customer.customerName}-এর ₹${res.settledNow} শোধ সেভ হয়েছে। বাকি: ₹${res.remainingDue}`
    );
    setCustomerPayInputs((prev) => ({ ...prev, [key]: '' }));
    await loadLedger(() => true);
  };

  const handleSettleBill = async (customer, bill) => {
    const id = bill.billId;
    const rawVal = billPayInputs[id] ?? bill.dueAmount;
    const method = billPayMethods[id] || 'cash';
    setSavingKey(`bill:${id}`);
    setStatusMsg('');

    const res = await settleDuePayment({
      billId: id,
      amountPaidNow: rawVal,
      paymentMethod: method,
      shopId,
    });

    setSavingKey(null);
    if (!res.ok) {
      setStatusMsg(res.error || 'শোধ সেভ করা যায়নি।');
      return;
    }

    setStatusMsg(
      `${customer.customerName}-এর বিল ${bill.billNumber} থেকে ₹${res.settledNow} শোধ সেভ হয়েছে। বাকি: ₹${res.remainingDue}`
    );
    setBillPayInputs((prev) => ({ ...prev, [id]: '' }));
    await loadLedger(() => true);
  };

  const handleShareDuePdf = async (cust) => {
    const pdfBlob = createCustomerDuePdfBlob(cust, shop);
    const msg = buildCustomerDueTextMessage(cust, shop);
    await shareFileOrFallback({
      phone: cust.customerPhone,
      textMessage: msg,
      blob: pdfBlob,
      fileName: `${cust.customerName || 'customer'}-due-statement.pdf`,
      mimeType: 'application/pdf',
      shop,
    });
  };

  const handleShareDueImage = async (cust) => {
    const imgBlob = await createCustomerDueImageBlob(cust, shop);
    if (!imgBlob) return;
    const msg = buildCustomerDueTextMessage(cust, shop);
    await shareFileOrFallback({
      phone: cust.customerPhone,
      textMessage: msg,
      blob: imgBlob,
      fileName: `${cust.customerName || 'customer'}-due.png`,
      mimeType: 'image/png',
      shop,
    });
  };

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            ডিউ খাতা / লেজার (মোট বাকি: ₹{totalDue})
          </h3>
          <p className="text-sm text-slate-500">
            নামের পাশে কতটা ডিউ বিল আছে দেখুন; খুললে তারিখ অনুযায়ী সব বিল আলাদা দেখাবে
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম, ফোন বা আইটেম খুঁজুন..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            {DUE_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {statusMsg && (
        <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">লোড হচ্ছে...</p>
      ) : customers.length === 0 ? (
        <p className="text-sm text-slate-500">কোনো ডিউ পাওয়া যায়নি।</p>
      ) : (
        <div className="space-y-2.5">
          {customers.map((cust) => {
            const isOpen = openCustomerKey === cust.customerKey;
            return (
              <div
                key={cust.customerKey}
                className="rounded-lg border border-slate-200 bg-slate-50/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-sm">
                  <div className="min-w-[210px]">
                    <p className="font-semibold text-slate-900">
                      {cust.customerName}
                    </p>
                    <p className="text-xs text-slate-600">
                      ফোন: {cust.customerPhone} •{' '}
                      <span className="font-semibold text-amber-700">
                        {cust.billCount}টি ডিউ বিল
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-bold text-rose-600">
                      বাকি ₹{cust.totalDue}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setOpenCustomerKey(isOpen ? null : cust.customerKey)
                      }
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      {isOpen ? '▾ বন্ধ' : '▸ বিবরণ ও শোধ'}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="space-y-3 border-t border-slate-200 bg-white px-3.5 py-3.5 text-sm">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                      <p className="mb-2 text-xs font-semibold text-emerald-900">
                        মোট শোধ নিন (পুরোনো বিল থেকে সমন্বয় হবে):
                      </p>
                      <div className="flex flex-wrap items-end gap-2">
                        <input
                          type="number"
                          min="1"
                          max={cust.totalDue}
                          step="0.01"
                          placeholder={`${cust.totalDue}`}
                          value={customerPayInputs[cust.customerKey] ?? ''}
                          onChange={(e) =>
                            setCustomerPayInputs((prev) => ({
                              ...prev,
                              [cust.customerKey]: e.target.value,
                            }))
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                        <select
                          value={customerPayMethods[cust.customerKey] || 'cash'}
                          onChange={(e) =>
                            setCustomerPayMethods((prev) => ({
                              ...prev,
                              [cust.customerKey]: e.target.value,
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        >
                          <option value="cash">Cash</option>
                          <option value="upi">UPI</option>
                        </select>
                        <button
                          type="button"
                          disabled={savingKey === `cust:${cust.customerKey}`}
                          onClick={() => handleSettleCustomer(cust)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {savingKey === `cust:${cust.customerKey}`
                            ? 'সেভ হচ্ছে...'
                            : 'মোট শোধ সেভ করুন'}
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2 pt-2 border-t border-emerald-200/70">
                        <button
                          type="button"
                          onClick={() =>
                            openWhatsAppText(
                              cust.customerPhone,
                              buildCustomerDueTextMessage(cust, shop)
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp মেসেজ
                        </button>

                        <button
                          type="button"
                          onClick={() => handleShareDuePdf(cust)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          <FileText className="h-3.5 w-3.5" /> ডিউ স্টেটমেন্ট PDF
                        </button>

                        <button
                          type="button"
                          onClick={() => handleShareDueImage(cust)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <ImageIcon className="h-3.5 w-3.5" /> স্টেটমেন্ট ছবি (PNG)
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {(cust.dateGroups || []).map((dg) => (
                        <div
                          key={dg.dateKey}
                          className="rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5 text-xs">
                            <span className="font-bold text-slate-900">
                              {dg.dateLabel}
                            </span>
                            <span className="text-slate-600">
                              কেনা: <strong>₹{dg.totalPurchase}</strong> • দেওয়া:{' '}
                              <strong>₹{dg.totalPaid}</strong> • বাকি:{' '}
                              <strong className="text-rose-600">₹{dg.totalDue}</strong>
                            </span>
                          </div>

                          <div className="space-y-2">
                            {dg.bills.map((bill) => (
                              <div
                                key={bill.billId || bill.billNumber}
                                className="rounded-md border border-slate-200 bg-white p-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-slate-800">
                                    বিল: {bill.billNumber}
                                  </span>
                                  <span className="text-slate-600">
                                    কেনা: ₹{bill.totalAmount} • দেওয়া: ₹{bill.paidAmount} •
                                    বাকি:{' '}
                                    <strong className="text-rose-600">
                                      ₹{bill.dueAmount}
                                    </strong>
                                  </span>
                                </div>

                                <div className="mt-1.5">
                                  {bill.items?.length ? (
                                    <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-800">
                                      {bill.items.map((it, idx) => {
                                        const isWeight =
                                          it.unit_type === 'weight' ||
                                          it.unit === 'kg';
                                        return (
                                          <li key={idx}>
                                            {it.part_name || `Item #${it.part_id}`} —{' '}
                                            <strong>{it.qty ?? it.quantity ?? 1}</strong>{' '}
                                            {isWeight ? 'kg' : 'পিস'}
                                            {it.unit_price
                                              ? ` (₹${it.unit_price}/${isWeight ? 'kg' : 'পিস'})`
                                              : ''}
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  ) : (
                                    <p className="text-xs text-slate-500">
                                      {bill.itemsSummary}
                                    </p>
                                  )}
                                </div>

                                <div className="mt-2 flex flex-wrap items-end gap-2">
                                  <input
                                    type="number"
                                    min="1"
                                    max={bill.dueAmount}
                                    step="0.01"
                                    placeholder={`${bill.dueAmount}`}
                                    value={billPayInputs[bill.billId] ?? ''}
                                    onChange={(e) =>
                                      setBillPayInputs((prev) => ({
                                        ...prev,
                                        [bill.billId]: e.target.value,
                                      }))
                                    }
                                    className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                                  />
                                  <select
                                    value={billPayMethods[bill.billId] || 'cash'}
                                    onChange={(e) =>
                                      setBillPayMethods((prev) => ({
                                        ...prev,
                                        [bill.billId]: e.target.value,
                                      }))
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  >
                                    <option value="cash">Cash</option>
                                    <option value="upi">UPI</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={savingKey === `bill:${bill.billId}`}
                                    onClick={() => handleSettleBill(cust, bill)}
                                    className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                                  >
                                    {savingKey === `bill:${bill.billId}`
                                      ? 'সেভ হচ্ছে...'
                                      : 'এই বিলের শোধ সেভ'}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function AiAuditorRouteView() {
  return (
    <div className="space-y-6">
      <AiAssistant />
      <DueLedgerSection />
    </div>
  );
}

function AppRoutes() {
  const { businessType, shop } = useAuth();
  const resolvedType = businessType || shop?.business_type || 'bike_parts';
  const inventoryTitle = useMemo(
    () => getInventoryTitle(resolvedType),
    [resolvedType]
  );

  return (
    <RouterSecurityShell>
      <Routes>
        <Route path="/catalog" element={<CustomerCatalog />} />
        <Route path="/catalog/:slug" element={<CustomerCatalog />} />
        <Route path="/register-shop" element={<ShopRegister />} />
        <Route path="/find-shop-links" element={<ShopLinkFinder />} />

        <Route path="/login" element={<Login />} />
        <Route path="/app" element={<Navigate to="/pos" replace />} />

        <Route
          path="/pos"
          element={
            <ProtectedRoute>
              <AuditLockedRoute>
                <AppShell title="POS Billing">
                  <PosBilling />
                </AppShell>
              </AuditLockedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/inventory"
          element={
            <ProtectedRoute requireOwner>
              <AuditLockedRoute>
                <SensitiveRouteGuard path="/inventory" title={inventoryTitle}>
                  <Parts />
                </SensitiveRouteGuard>
              </AuditLockedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/blind-audit"
          element={
            <ProtectedRoute>
              <BlindAuditRouteView />
            </ProtectedRoute>
          }
        />

        <Route
          path="/cash-closing"
          element={
            <ProtectedRoute>
              <AuditLockedRoute>
                <AppShell title="Cash Closing">
                  <CashClosing />
                </AppShell>
              </AuditLockedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/logs"
          element={
            <ProtectedRoute requireOwner>
              <AuditLockedRoute>
                <SensitiveRouteGuard path="/logs" title="Activity Logs">
                  <ActivityLogs />
                </SensitiveRouteGuard>
              </AuditLockedRoute>
            </ProtectedRoute>
          }
        />

        <Route
          path="/ai"
          element={
            <ProtectedRoute requireOwner>
              <AuditLockedRoute>
                <SensitiveRouteGuard path="/ai" title="AI Auditor">
                  <AiAuditorRouteView />
                </SensitiveRouteGuard>
              </AuditLockedRoute>
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/pos" replace />} />
      </Routes>
    </RouterSecurityShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuditLockProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuditLockProvider>
    </AuthProvider>
  );
}
