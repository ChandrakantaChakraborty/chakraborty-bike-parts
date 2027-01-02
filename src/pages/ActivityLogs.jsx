import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronUp,
  Receipt,
  ArrowLeftRight,
  LogIn,
  SlidersHorizontal,
  Trash2,
  ClipboardCheck,
  Wallet,
  ShoppingBag,
  Users,
} from 'lucide-react';

function getActionColor(actionType) {
  const a = String(actionType || '').toUpperCase();
  if (a.includes('DELETE') || a.includes('CANCELLED') || a.includes('DEACTIVATED')) {
    return 'bg-rose-100 text-rose-800 border-rose-300';
  }
  if (a.includes('UNLOCK')) return 'bg-orange-100 text-orange-800 border-orange-300';
  if (a.includes('CASH') || a.includes('CLOSING')) return 'bg-indigo-100 text-indigo-800 border-indigo-300';
  if (a.includes('AUDIT')) return 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300';
  if (a.includes('CATALOG_ORDER')) return 'bg-cyan-100 text-cyan-800 border-cyan-300';
  if (a.includes('BILL') || a.includes('DUE')) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  if (a.includes('LOGIN') || a.includes('LOGOUT') || a.includes('AUTH')) {
    return 'bg-slate-100 text-slate-700 border-slate-300';
  }
  if (a.includes('TRANSFER') || a.includes('STOCK') || a.includes('PART') || a.includes('ORDER') || a.includes('RECEIVE')) {
    return 'bg-teal-100 text-teal-800 border-teal-300';
  }
  if (a.includes('SETTINGS') || a.includes('SHOP') || a.includes('USER') || a.includes('PROFILE')) {
    return 'bg-purple-100 text-purple-800 border-purple-300';
  }
  return 'bg-amber-100 text-amber-800 border-amber-300';
}

function getActionIcon(actionType) {
  const a = String(actionType || '').toUpperCase();
  if (a.includes('DELETE')) return Trash2;
  if (a.includes('CASH') || a.includes('CLOSING')) return Wallet;
  if (a.includes('AUDIT')) return ClipboardCheck;
  if (a.includes('CATALOG_ORDER')) return ShoppingBag;
  if (a.includes('BILL') || a.includes('DUE')) return Receipt;
  if (a.includes('LOGIN') || a.includes('LOGOUT') || a.includes('AUTH')) return LogIn;
  if (a.includes('TRANSFER')) return ArrowLeftRight;
  if (a.includes('USER') || a.includes('PROFILE')) return Users;
  if (a.includes('SETTINGS') || a.includes('SHOP')) return SlidersHorizontal;
  return ShieldAlert;
}

function formatReadableValue(val) {
  if (val === null || val === undefined || val === '') return 'খালি';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

const FILTER_TABS = [
  { id: 'ALL', label: 'সব (লগইন ছাড়া)' },
  { id: 'BILLS', label: 'বিল ও বাকি' },
  { id: 'STOCK', label: 'স্টক ও পার্টস' },
  { id: 'AUDIT', label: 'ক্যাশ ও অডিট' },
  { id: 'CATALOG', label: 'অনলাইন অর্ডার' },
  { id: 'SETTINGS', label: 'সেটিংস ও ইউজার' },
  { id: 'DELETE', label: 'ডিলিট' },
  { id: 'AUTH', label: 'লগইন/লগআউট' },
];

export default function ActivityLogs() {
  const { shopId } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [expandedLogId, setExpandedLogId] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');

    let query = supabase
      .from('activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (shopId) {
      query = query.or(`shop_id.eq.${shopId},metadata->>shop_id.eq.${shopId}`);
    }

    // লগইন/লগআউট ছাড়া অন্য সব ট্যাবে যাতে আসল লগ চাপা না পড়ে
    if (actionFilter === 'AUTH') {
      query = query.in('action_type', ['LOGIN', 'LOGOUT']);
    } else {
      query = query.not('action_type', 'in', '(LOGIN,LOGOUT)');
    }

    const { data, error: fetchError } = await query;

    if (fetchError) {
      setError(fetchError.message || 'লগ লোড করা যায়নি।');
    } else {
      setLogs(data || []);
    }
    setLoading(false);
  }, [shopId, actionFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      const type = String(log.action_type || '').toUpperCase();

      if (actionFilter === 'BILLS') {
        if (!type.includes('BILL') && !type.includes('DUE') && !type.includes('SALE') && !type.includes('REFUND')) {
          return false;
        }
      } else if (actionFilter === 'STOCK') {
        if (
          !type.includes('STOCK') &&
          !type.includes('PART') &&
          !type.includes('TRANSFER') &&
          !type.includes('RECEIVE') &&
          !(type.includes('ORDER') && !type.includes('CATALOG'))
        ) {
          return false;
        }
      } else if (actionFilter === 'AUDIT') {
        if (!type.includes('CASH') && !type.includes('CLOSING') && !type.includes('AUDIT') && !type.includes('UNLOCK')) {
          return false;
        }
      } else if (actionFilter === 'CATALOG') {
        if (!type.includes('CATALOG')) return false;
      } else if (actionFilter === 'SETTINGS') {
        if (!type.includes('SETTINGS') && !type.includes('SHOP') && !type.includes('USER') && !type.includes('PROFILE')) {
          return false;
        }
      } else if (actionFilter === 'DELETE') {
        if (!type.includes('DELETE') && !type.includes('CANCELLED')) return false;
      }

      if (!q) return true;
      const metaStr = log.metadata && typeof log.metadata === 'object' ? JSON.stringify(log.metadata) : '';
      const text = `${log.description || ''} ${log.user_name || ''} ${log.user_role || ''} ${log.action_type || ''} ${metaStr}`.toLowerCase();
      return text.includes(q);
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            অপরিবর্তনীয় অ্যাক্টিভিটি লগ (ঠিকুজি-কুষ্ঠি)
          </h2>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          রিফ্রেশ
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* সার্চ ও ফিল্টার বার */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="ইউজার, অ্যাকশন, মালের নাম বা মেটাডেটা দিয়ে খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActionFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1.5 font-bold transition ${
                actionFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          লগ লোড হচ্ছে...
        </p>
      ) : filteredLogs.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          এই ফিল্টারে কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি।
        </p>
      ) : (
        <div className="space-y-2">
          {filteredLogs.map((log) => {
            const Icon = getActionIcon(log.action_type);
            const badgeClass = getActionColor(log.action_type);
            const isExpanded = expandedLogId === log.id;
            const meta = log.metadata && typeof log.metadata === 'object' ? log.metadata : null;
            const hasMeta = meta && Object.keys(meta).length > 0;
            const changes = meta?.changes && typeof meta.changes === 'object' ? meta.changes : null;

            return (
              <div
                key={log.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300"
              >
                <div
                  onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                  className="flex cursor-pointer items-start justify-between gap-3 p-3 text-left"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="mt-0.5 rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                          {log.action_type}
                        </span>
                        <span className="text-[11px] font-bold text-slate-700">
                          {log.user_name || 'System'}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">
                          {log.user_role}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold leading-snug text-slate-900">
                        {log.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[10px] font-medium text-slate-500">
                      {new Date(log.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {hasMeta && (
                      <span className="text-slate-400">
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </span>
                    )}
                  </div>
                </div>

                {/* নাড়ীনক্ষত্র বিস্তারিত ড্রপডাউন */}
                {isExpanded && hasMeta && (
                  <div className="space-y-2 border-t border-slate-100 bg-slate-50/70 p-3 text-xs">
                    {changes && Object.keys(changes).length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          কী কী বদলেছে (পুরনো → নতুন)
                        </p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {Object.entries(changes).map(([field, diff]) => (
                            <div key={field} className="rounded-lg border border-amber-200 bg-white p-2 text-[11px]">
                              <span className="block font-bold text-slate-600">{field}</span>
                              <span className="break-all text-rose-600 line-through">
                                {formatReadableValue(diff?.old)}
                              </span>
                              <span className="mx-1.5 font-bold text-slate-400">→</span>
                              <span className="break-all font-bold text-emerald-700">
                                {formatReadableValue(diff?.new)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      বাকি তথ্য (Audit Metadata)
                    </p>
                    <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                      {Object.entries(meta)
                        .filter(([k]) => k !== 'changes')
                        .map(([k, v]) => (
                          <div key={k} className="rounded-lg border border-slate-200 bg-white p-2">
                            <span className="block font-semibold text-slate-500">{k}:</span>
                            <span className="break-all font-bold text-slate-900">
                              {formatReadableValue(v)}
                            </span>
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
    </div>
  );
}
