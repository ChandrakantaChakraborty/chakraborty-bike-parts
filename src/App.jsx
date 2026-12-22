import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import { Lock, ShieldCheck, X } from 'lucide-react';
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
import {
  DUE_SORT_OPTIONS,
  getDueLedger,
  settleDuePayment,
} from './services/auditService';

const SENSITIVE_PATHS = new Set(['/inventory', '/logs', '/ai']);
const PUBLIC_PATHS = new Set(['/catalog']);

function isOwnerOrSuperAdmin(profile, isOwner) {
  const role = String(profile?.role || '').trim().toLowerCase();
  return (
    Boolean(isOwner) ||
    role === 'owner' ||
    role === 'super_admin' ||
    role === 'superadmin' ||
    role === 'admin'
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
  const { profile, isOwner } = useAuth();
  const location = useLocation();

  const isPrivileged = isOwnerOrSuperAdmin(profile, isOwner);

  if (isPrivileged && auditLocked && location.pathname !== '/blind-audit') {
    return <Navigate to="/blind-audit" replace />;
  }

  return children;
}

function RoutePasswordModal({
  open,
  targetPath,
  onCancel,
  onVerified,
}) {
  const { profile } = useAuth();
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

  const sectionNames = {
    '/inventory': 'Parts',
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
                এই সেকশনে প্রবেশ করতে Owner / Superadmin পাসওয়ার্ড দিন
              </h3>
              <p className="text-xs text-slate-500">
                সেকশন: <strong>{sectionNames[targetPath] || targetPath}</strong>{' '}
                • {profile?.full_name || profile?.email}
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
            placeholder="Owner / Superadmin পাসওয়ার্ড"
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
  const { profile, isOwner } = useAuth();
  const location = useLocation();
  const { unlockedPath, requestSensitiveAccess } = useRouteSecurity();

  const canAccess = isOwnerOrSuperAdmin(profile, isOwner);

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
            এই সেকশনে প্রবেশ করতে Owner / Superadmin পাসওয়ার্ড দিন
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            ট্যাব পরিবর্তনের সাথে সাথে {title} স্বয়ংক্রিয়ভাবে লক হয়ে গেছে।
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

  return (
    <AppShell title={title}>
      {children}
    </AppShell>
  );
}

function RouterSecurityShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { profile, isOwner } = useAuth();

  const canAccessSensitive = isOwnerOrSuperAdmin(profile, isOwner);
  const [unlockedPath, setUnlockedPath] = useState(null);
  const [pendingPath, setPendingPath] = useState(null);

  useEffect(() => {
    const currentPath = location.pathname;
    if (PUBLIC_PATHS.has(currentPath)) {
      return;
    }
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
    if (SENSITIVE_PATHS.has(location.pathname) && unlockedPath !== location.pathname) {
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
  const [sortBy, setSortBy] = useState('oldest');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [totalDue, setTotalDue] = useState(0);
  const [loading, setLoading] = useState(true);
  const [openRowId, setOpenRowId] = useState(null);
  const [payInputs, setPayInputs] = useState({});
  const [payMethods, setPayMethods] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');

  const loadLedger = async (activeCheck = () => true) => {
    setLoading(true);
    const res = await getDueLedger({ sortBy, search });
    if (!activeCheck()) return;
    setRows(res?.items || []);
    setTotalDue(res?.totalDue || 0);
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    loadLedger(() => active);
    return () => {
      active = false;
    };
  }, [sortBy, search]);

  const handleSettle = async (row) => {
    const id = row.billId;
    const rawVal = payInputs[id] ?? row.dueAmount;
    const method = payMethods[id] || 'cash';
    setSavingId(id);
    setStatusMsg('');

    const res = await settleDuePayment({
      billId: id,
      amountPaidNow: rawVal,
      paymentMethod: method,
    });

    setSavingId(null);
    if (!res.ok) {
      setStatusMsg(res.error || 'শোধ সেভ করা যায়নি।');
      return;
    }

    setStatusMsg(
      `${row.customerName}-এর ₹${res.settledNow} শোধ সেভ হয়েছে। বাকি: ₹${res.remainingDue}`
    );
    setPayInputs((prev) => ({ ...prev, [id]: '' }));
    await loadLedger(() => true);
  };

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            ডিউ তালিকা (মোট বাকি: ₹{totalDue})
          </h3>
          <p className="text-sm text-slate-500">
            পাশের ড্রপডাউনে কী কিনেছে দেখুন ও শোধের টাকা সেভ করুন
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম, ফোন বা পার্টস খুঁজুন..."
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
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">কোনো ডিউ পাওয়া যায়নি।</p>
      ) : (
        <div className="space-y-2">
          {rows.map((r) => {
            const isOpen = openRowId === r.billId;
            return (
              <div
                key={r.billId || r.billNumber}
                className="rounded-lg border border-slate-200 bg-slate-50/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <div className="min-w-[200px]">
                    <p className="font-semibold text-slate-900">
                      {r.customerName}
                    </p>
                    <p className="text-xs text-slate-600">
                      ফোন: {r.customerPhone} • বিল: {r.billNumber} •{' '}
                      {r.createdAt
                        ? new Date(r.createdAt).toLocaleDateString('bn-IN')
                        : '-'}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-bold text-rose-600">
                      বাকি ₹{r.dueAmount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenRowId(isOpen ? null : r.billId)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      {isOpen ? '▾ বন্ধ' : '▸ বিবরণ ও শোধ'}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="space-y-3 border-t border-slate-200 bg-white px-3 py-3 text-sm">
                    <div>
                      <p className="mb-1 text-xs font-semibold text-slate-500">
                        কী কী কিনেছে (কয়টা করে):
                      </p>
                      {r.items?.length ? (
                        <ul className="list-disc space-y-0.5 pl-5 text-slate-800">
                          {r.items.map((it, idx) => (
                            <li key={idx}>
                              {it.part_name || `Part #${it.part_id}`} —{' '}
                              <strong>{it.qty ?? it.quantity ?? 1}</strong> পিস
                              {it.unit_price ? ` (₹${it.unit_price}/পিস)` : ''}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500">{r.itemsSummary}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="mb-1 block text-xs text-slate-600">
                          কত টাকা শোধ করলো (₹)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max={r.dueAmount}
                          step="0.01"
                          placeholder={`${r.dueAmount}`}
                          value={payInputs[r.billId] ?? ''}
                          onChange={(e) =>
                            setPayInputs((prev) => ({
                              ...prev,
                              [r.billId]: e.target.value,
                            }))
                          }
                          className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-slate-600">
                          মাধ্যম
                        </label>
                        <select
                          value={payMethods[r.billId] || 'cash'}
                          onChange={(e) =>
                            setPayMethods((prev) => ({
                              ...prev,
                              [r.billId]: e.target.value,
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        >
                          <option value="cash">Cash</option>
                          <option value="upi">UPI</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={savingId === r.billId}
                        onClick={() => handleSettle(r)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {savingId === r.billId ? 'সেভ হচ্ছে...' : 'শোধ সেভ করুন'}
                      </button>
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

export default function App() {
  return (
    <AuthProvider>
      <AuditLockProvider>
        <BrowserRouter>
          <RouterSecurityShell>
            <Routes>
              <Route path="/catalog" element={<CustomerCatalog />} />
              <Route path="/login" element={<Login />} />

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
                      <SensitiveRouteGuard path="/inventory" title="Spare Parts">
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
        </BrowserRouter>
      </AuditLockProvider>
    </AuthProvider>
  );
}
