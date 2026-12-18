import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import Login from './pages/Login';
import PosBilling from './pages/PosBilling';
import Parts from './pages/Parts';
import BlindAudit from './pages/BlindAudit';
import CashClosing from './pages/CashClosing';
import ActivityLogs from './pages/ActivityLogs';
import AiAssistant from './pages/AiAssistant';
import { DUE_SORT_OPTIONS, getDueLedger } from './services/auditService';

function DueLedgerSection() {
  const [sortBy, setSortBy] = useState('oldest');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [totalDue, setTotalDue] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);

    getDueLedger({ sortBy, search }).then((res) => {
      if (!active) return;
      setRows(res?.items || []);
      setTotalDue(res?.totalDue || 0);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [sortBy, search]);

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">
            ডিউ তালিকা (মোট বাকি: ₹{totalDue})
          </h3>
          <p className="text-sm text-slate-500">
            ক্রেতা/মিস্ত্রির নাম, ফোন, কী পার্টস কিনেছে ও বকেয়ার হিসাব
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

      {loading ? (
        <p className="text-sm text-slate-500">লোড হচ্ছে...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">কোনো ডিউ পাওয়া যায়নি।</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 pr-3">নাম</th>
                <th className="py-2 pr-3">ফোন নম্বর</th>
                <th className="py-2 pr-3">কী কিনেছে</th>
                <th className="py-2 pr-3">বিল</th>
                <th className="py-2 pr-3">তারিখ</th>
                <th className="py-2 text-right">বকেয়া (Due)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.billId || r.billNumber} className="border-b border-slate-100">
                  <td className="py-2 pr-3 font-medium text-slate-900">{r.customerName}</td>
                  <td className="py-2 pr-3 text-slate-700">{r.customerPhone}</td>
                  <td className="py-2 pr-3 text-slate-700">{r.itemsSummary}</td>
                  <td className="py-2 pr-3 text-slate-700">{r.billNumber}</td>
                  <td className="py-2 pr-3 text-slate-700">
                    {r.createdAt ? new Date(r.createdAt).toLocaleDateString('bn-IN') : '-'}
                  </td>
                  <td className="py-2 text-right font-semibold text-red-600">
                    ₹{r.dueAmount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            path="/pos"
            element={
              <ProtectedRoute>
                <AppShell title="POS Billing">
                  <PosBilling />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/inventory"
            element={
              <ProtectedRoute>
                <AppShell title="Spare Parts">
                  <Parts />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/blind-audit"
            element={
              <ProtectedRoute>
                <AppShell title="Blind Audit">
                  <BlindAudit />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/cash-closing"
            element={
              <ProtectedRoute>
                <AppShell title="Cash Closing">
                  <CashClosing />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/logs"
            element={
              <ProtectedRoute requireOwner>
                <AppShell title="Activity Logs">
                  <ActivityLogs />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route
            path="/ai"
            element={
              <ProtectedRoute requireOwner>
                <AppShell title="AI Auditor">
                  <AiAuditorRouteView />
                </AppShell>
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/pos" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
