import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  Calendar,
  ChevronDown,
  ChevronUp,
  User,
  Monitor,
  Receipt,
  ArrowLeftRight,
  LogIn,
  SlidersHorizontal,
} from 'lucide-react';

function getActionColor(actionType) {
  const a = String(actionType || '').toUpperCase();
  if (a.includes('BILL')) return 'bg-emerald-100 text-emerald-800 border-emerald-300';
  if (a.includes('LOGIN') || a.includes('AUTH')) return 'bg-blue-100 text-blue-800 border-blue-300';
  if (a.includes('LOGOUT')) return 'bg-slate-100 text-slate-700 border-slate-300';
  if (a.includes('TRANSFER') || a.includes('STOCK')) return 'bg-teal-100 text-teal-800 border-teal-300';
  if (a.includes('DELETE')) return 'bg-rose-100 text-rose-800 border-rose-300';
  if (a.includes('SETTINGS') || a.includes('UPDATE')) return 'bg-purple-100 text-purple-800 border-purple-300';
  return 'bg-amber-100 text-amber-800 border-amber-300';
}

function getActionIcon(actionType) {
  const a = String(actionType || '').toUpperCase();
  if (a.includes('BILL')) return Receipt;
  if (a.includes('LOGIN') || a.includes('AUTH')) return LogIn;
  if (a.includes('TRANSFER')) return ArrowLeftRight;
  if (a.includes('SETTINGS')) return SlidersHorizontal;
  return ShieldAlert;
}

export default function ActivityLogs() {
  const { shopId, isPlatformAdmin } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [expandedLogId, setExpandedLogId] = useState(null);

  const loadLogs = async () => {
    setLoading(true);
    setError('');

    let query = supabase
      .from('activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    // platform_admin ছাড়া বাকিরা শুধু নিজের দোকানের লগ দেখবে
    if (shopId && !isPlatformAdmin) {
      query = query.or(`shop_id.eq.${shopId},metadata->>shop_id.eq.${shopId}`);
    } else if (shopId && isPlatformAdmin) {
      query = query.or(`shop_id.eq.${shopId},metadata->>shop_id.eq.${shopId}`);
    }

    const { data, error: fetchError } = await query;

    if (fetchError) {
      setError(fetchError.message || 'লগ লোড করা যায়নি।');
    } else {
      setLogs(data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadLogs();
  }, [shopId]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'ALL') {
        const type = String(log.action_type || '').toUpperCase();
        if (actionFilter === 'BILLS' && !type.includes('BILL')) return false;
        if (actionFilter === 'AUTH' && !type.includes('LOGIN') && !type.includes('LOGOUT')) return false;
        if (actionFilter === 'STOCK' && !type.includes('STOCK') && !type.includes('TRANSFER')) return false;
      }

      if (!q) return true;
      const metaStr = typeof log.metadata === 'object' ? JSON.stringify(log.metadata) : '';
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
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="ইউজার, অ্যাকশন বা মেটাডেটা দিয়ে খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap gap-1 text-xs">
          {[
            { id: 'ALL', label: 'সব' },
            { id: 'BILLS', label: 'বিলিং' },
            { id: 'STOCK', label: 'স্টক/ট্রান্সফার' },
            { id: 'AUTH', label: 'লগইন/লগআউট' },
          ].map((tab) => (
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
          কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি।
        </p>
      ) : (
        <div className="space-y-2">
          {filteredLogs.map((log) => {
            const Icon = getActionIcon(log.action_type);
            const badgeClass = getActionColor(log.action_type);
            const isExpanded = expandedLogId === log.id;
            const hasMeta = log.metadata && typeof log.metadata === 'object' && Object.keys(log.metadata).length > 0;

            return (
              <div
                key={log.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300"
              >
                <div
                  onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                  className="flex cursor-pointer items-start justify-between gap-3 p-3 text-left"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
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
                        <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[9px] font-semibold text-slate-500">
                          {log.user_role}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-900 leading-snug">
                        {log.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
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
                  <div className="border-t border-slate-100 bg-slate-50/70 p-3 text-xs space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      নাড়ীনক্ষত্র অডিট ডিটেইল (Audit Metadata)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      {Object.entries(log.metadata).map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-slate-200 bg-white p-2">
                          <span className="font-semibold text-slate-500 block">{k}:</span>
                          <span className="font-bold text-slate-900 break-all">
                            {typeof v === 'object' ? JSON.stringify(v) : String(v)}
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
