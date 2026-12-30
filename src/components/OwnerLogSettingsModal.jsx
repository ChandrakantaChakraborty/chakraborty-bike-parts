import React, { useEffect, useState } from 'react';
import { supabase } from '../config/supabase';
import { Lock, Mail, ShieldAlert, Trash2, UserCog, X } from 'lucide-react';

export default function OwnerLogSettingsModal({
  currentUser,
  onClose,
  onDataChanged,
}) {
  const [password, setPassword] = useState('');
  const [verified, setVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState('logs'); // 'logs' | 'orders' | 'members'
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Scoped log delete filters (activity_logs)
  const [entityType, setEntityType] = useState('bills');
  const [beforeDate, setBeforeDate] = useState('');

  // Order delete
  const [orderIdInput, setOrderIdInput] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('cancelled');

  // Members
  const [members, setMembers] = useState([]);

  async function handleVerifyPassword(e) {
    e.preventDefault();
    setAuthError('');
    if (!currentUser?.email || !password) {
      setAuthError('লগইন পাসওয়ার্ড দিন।');
      return;
    }
    setVerifying(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: currentUser.email,
        password,
      });
      if (error) throw error;
      setVerified(true);
      setPassword('');
    } catch (err) {
      setAuthError(err?.message || 'পাসওয়ার্ড মেলেনি।');
    } finally {
      setVerifying(false);
    }
  }

  async function loadMembers() {
    setBusy(true);
    setStatusMsg('');
    try {
      const { data, error } = await supabase.functions.invoke('owner-admin', {
        body: { action: 'list_members' },
      });
      if (error) throw error;
      setMembers(data?.members || []);
    } catch (err) {
      setStatusMsg(err?.message || 'মেম্বার লিস্ট লোড হয়নি।');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (verified && tab === 'members') {
      loadMembers();
    }
  }, [verified, tab]);

  async function handleDeleteScopedLogs() {
    if (
      !window.confirm(
        `"${entityType}"-এর নির্ধারিত লগগুলো কি স্থায়ীভাবে মুছবেন?`
      )
    ) {
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      let query = supabase
        .from('activity_logs')
        .delete()
        .eq('entity_type', entityType);
      if (beforeDate) {
        query = query.lte('created_at', `${beforeDate}T23:59:59.999Z`);
      }
      const { data, error } = await query.select('id');
      if (error) throw error;

      const count = data?.length || 0;
      await supabase.from('admin_deletion_receipts').insert([
        {
          actor_id: currentUser.id,
          actor_email: currentUser.email,
          target_type: 'activity_logs',
          filter_summary: {
            entity_type: entityType,
            before_date: beforeDate || null,
          },
          deleted_count: count,
        },
      ]);

      setStatusMsg(`${count}টি activity log ডিলিট হয়েছে।`);
      onDataChanged?.();
    } catch (err) {
      setStatusMsg(err?.message || 'লগ ডিলিট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteOrders() {
    const cleanId = orderIdInput.trim();
    const label = cleanId
      ? `Order #${cleanId}`
      : `সব "${orderStatusFilter}" অর্ডার`;
    if (!window.confirm(`${label} কি স্থায়ীভাবে ডিলিট করবেন?`)) return;
    setBusy(true);
    setStatusMsg('');
    try {
      let query = supabase.from('customer_orders').delete();
      if (cleanId) {
        query = query.eq('id', cleanId);
      } else {
        query = query.eq('status', orderStatusFilter);
      }
      const { data, error } = await query.select('id');
      if (error) throw error;

      const count = data?.length || 0;
      await supabase.from('admin_deletion_receipts').insert([
        {
          actor_id: currentUser.id,
          actor_email: currentUser.email,
          target_type: 'customer_orders',
          filter_summary: {
            id: cleanId || null,
            status: cleanId ? null : orderStatusFilter,
          },
          deleted_count: count,
        },
      ]);

      setStatusMsg(`${count}টি অর্ডার ডিলিট হয়েছে।`);
      setOrderIdInput('');
      onDataChanged?.();
    } catch (err) {
      setStatusMsg(err?.message || 'অর্ডার ডিলিট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMember(m) {
    setBusy(true);
    setStatusMsg('');
    try {
      const { error } = await supabase.functions.invoke('owner-admin', {
        body: {
          action: 'update_member',
          payload: {
            memberId: m.id,
            full_name: m.full_name,
            phone: m.phone,
            role: m.role,
            is_active: m.is_active,
          },
        },
      });
      if (error) throw error;
      setStatusMsg(`${m.email || m.full_name} আপডেট হয়েছে।`);
      await loadMembers();
    } catch (err) {
      setStatusMsg(err?.message || 'আপডেট হয়নি।');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetLink(email) {
    if (!email) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const { error } = await supabase.functions.invoke('owner-admin', {
        body: { action: 'send_password_reset', payload: { email } },
      });
      if (error) throw error;
      setStatusMsg(`${email}-এ পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।`);
    } catch (err) {
      setStatusMsg(err?.message || 'লিংক পাঠানো যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMember(m) {
    if (
      !window.confirm(
        `${m.email || m.full_name}-এর অ্যাকাউন্ট কি স্থায়ীভাবে ডিলিট করবেন?`
      )
    ) {
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      const { error } = await supabase.functions.invoke('owner-admin', {
        body: { action: 'delete_member', payload: { memberId: m.id } },
      });
      if (error) throw error;
      setStatusMsg('অ্যাকাউন্ট ডিলিট হয়েছে।');
      await loadMembers();
    } catch (err) {
      setStatusMsg(err?.message || 'ডিলিট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">
              Owner Log Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!verified ? (
          <form onSubmit={handleVerifyPassword} className="mt-4 space-y-3">
            <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                এই সেকশন খুলতে আপনার Owner অ্যাকাউন্টের লগইন পাসওয়ার্ড দিন।
              </span>
            </div>
            <input
              type="password"
              required
              placeholder="Login password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            {authError && (
              <p className="text-xs font-semibold text-rose-600">{authError}</p>
            )}
            <button
              type="submit"
              disabled={verifying}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {verifying ? 'যাচাই হচ্ছে...' : 'Unlock Settings'}
            </button>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex gap-2">
              {[
                ['logs', 'Delete Logs'],
                ['orders', 'Delete Orders'],
                ['members', 'Members'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                    tab === id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {statusMsg && (
              <div className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">
                {statusMsg}
              </div>
            )}

            {tab === 'logs' && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Entity Type
                    </label>
                    <select
                      value={entityType}
                      onChange={(e) => setEntityType(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="bills">bills</option>
                      <option value="parts">parts</option>
                      <option value="customer_orders">customer_orders</option>
                      <option value="cash_reconciliation">
                        cash_reconciliation
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      এই তারিখের আগের লগ (ঐচ্ছিক)
                    </label>
                    <input
                      type="date"
                      value={beforeDate}
                      onChange={(e) => setBeforeDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDeleteScopedLogs}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
                >
                  <Trash2 className="h-4 w-4" /> নির্দিষ্ট লগ ডিলিট করুন
                </button>
              </div>
            )}

            {tab === 'orders' && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Order ID (নির্দিষ্ট ১টা হলে)
                    </label>
                    <input
                      type="text"
                      placeholder="UUID ফাঁকা রাখলে status অনুযায়ী মুছবে"
                      value={orderIdInput}
                      onChange={(e) => setOrderIdInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Status Filter
                    </label>
                    <select
                      value={orderStatusFilter}
                      onChange={(e) => setOrderStatusFilter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="cancelled">cancelled</option>
                      <option value="completed">completed</option>
                      <option value="pending">pending</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDeleteOrders}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
                >
                  <Trash2 className="h-4 w-4" /> অর্ডার ডিলিট করুন
                </button>
              </div>
            )}

            {tab === 'members' && (
              <div className="max-h-80 space-y-2 overflow-y-auto">
                {members.map((m, idx) => (
                  <div
                    key={m.id}
                    className="space-y-2 rounded-xl border border-slate-200 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900">
                          {m.email || m.id}
                        </p>
                        <p className="text-slate-500">Role: {m.role}</p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleResetLink(m.email)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                        >
                          <Mail className="h-3.5 w-3.5" /> Reset Link
                        </button>
                        {m.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMember(m)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-bold text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        value={m.full_name || ''}
                        placeholder="নাম"
                        onChange={(e) =>
                          setMembers((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, full_name: e.target.value }
                                : row
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1"
                      />
                      <select
                        value={m.role || 'staff'}
                        onChange={(e) =>
                          setMembers((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, role: e.target.value } : row
                            )
                          )
                        }
                        className="rounded-lg border border-slate-300 px-2 py-1"
                      >
                        <option value="staff">staff</option>
                        <option value="owner">owner</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleSaveMember(m)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-2 py-1 font-bold text-white"
                      >
                        <UserCog className="h-3.5 w-3.5" /> Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
