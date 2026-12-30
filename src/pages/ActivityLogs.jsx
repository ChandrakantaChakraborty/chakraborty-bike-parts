import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../config/supabase';
import OwnerLogSettingsModal from '../components/OwnerLogSettingsModal';
import { ShieldAlert, RefreshCw, Settings } from 'lucide-react';

export default function ActivityLogs() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentUser, setCurrentUser] = useState(null);
  const [profileRole, setProfileRole] = useState('');
  const [showOwnerSettings, setShowOwnerSettings] = useState(false);

  const loadSessionAndRole = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user || null;
    setCurrentUser(user);

    if (!user) {
      setProfileRole('');
      return;
    }

    const { data: profileData } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', user.id)
      .maybeSingle();

    if (profileData?.is_active === false) {
      setProfileRole('');
    } else {
      setProfileRole(profileData?.role || '');
    }
  }, []);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: fetchError } = await supabase
      .from('activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (fetchError) {
      setError(fetchError.message || 'লগ লোড করা যায়নি।');
    } else {
      setLogs(data || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadSessionAndRole();
    loadLogs();
  }, [loadSessionAndRole, loadLogs]);

  const isOwner = profileRole === 'owner';

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">
            অপরিবর্তনীয় অ্যাক্টিভিটি লগ
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> রিফ্রেশ
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={() => setShowOwnerSettings(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5" /> Settings
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          লগ লোড হচ্ছে...
        </p>
      ) : logs.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          এখনো কোনো লগ রেকর্ড হয়নি।
        </p>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => (
            <div
              key={log.id}
              className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm simple-card"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                  {log.action_type}
                </span>
                <span className="text-[11px] text-slate-500">
                  {new Date(log.created_at).toLocaleString('en-IN')}
                </span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-slate-900">
                {log.description}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                User: {log.user_name} ({log.user_role})
              </p>
            </div>
          ))}
        </div>
      )}

      {isOwner && showOwnerSettings && (
        <OwnerLogSettingsModal
          currentUser={currentUser}
          onClose={() => setShowOwnerSettings(false)}
          onDataChanged={loadLogs}
        />
      )}
    </div>
  );
}
