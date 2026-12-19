import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Receipt,
  Package,
  ClipboardCheck,
  Wallet,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAuditLock } from '../../App';

export function BottomNav() {
  const { profile, isOwner, simpleMode } = useAuth();
  const { auditLocked } = useAuditLock();

  const roleText = String(profile?.role || '').toLowerCase();
  const ownerAccess =
    Boolean(isOwner) || ['owner', 'admin', 'super_admin'].includes(roleText);
  const lockActive = ownerAccess && Boolean(auditLocked);

  const navItems = [
    { to: '/pos', label: 'POS Bill', icon: Receipt, ownerOnly: false },
    { to: '/inventory', label: 'Parts', icon: Package, ownerOnly: true },
    {
      to: '/blind-audit',
      label: 'Audit',
      icon: ClipboardCheck,
      ownerOnly: false,
    },
    { to: '/cash-closing', label: 'Cash', icon: Wallet, ownerOnly: false },
    { to: '/logs', label: 'Logs', icon: ShieldAlert, ownerOnly: true },
    { to: '/ai', label: 'AI', icon: Sparkles, ownerOnly: true },
  ].filter((item) => !item.ownerOnly || ownerAccess);

  return (
    <nav
      aria-label="Primary Mobile Navigation"
      className={`fixed bottom-0 inset-x-0 z-30 border-t ${
        simpleMode
          ? 'bg-white border-black border-t-2'
          : 'bg-white/95 backdrop-blur border-slate-200'
      }`}
    >
      <div className="max-w-5xl mx-auto flex items-stretch justify-around px-1 py-1">
        {navItems.map(({ to, label, icon: Icon }) => {
          const isDisabled = lockActive && to !== '/blind-audit';

          if (isDisabled) {
            return (
              <button
                key={to}
                type="button"
                disabled
                aria-disabled="true"
                title="অডিট জমা না দেওয়া পর্যন্ত লকড"
                className="flex-1 flex flex-col items-center justify-center rounded-xl py-1.5 px-1 text-slate-400 opacity-50 cursor-not-allowed"
              >
                <Icon
                  className={simpleMode ? 'w-6 h-6 mb-0.5' : 'w-5 h-5 mb-0.5'}
                />
                <span
                  className={simpleMode ? 'text-xs tracking-wide' : 'text-[11px]'}
                >
                  {label}
                </span>
              </button>
            );
          }

          return (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex-1 flex flex-col items-center justify-center rounded-xl py-1.5 px-1 transition-colors ${
                  simpleMode
                    ? isActive
                      ? 'bg-black text-white font-extrabold'
                      : 'text-black font-bold hover:bg-slate-100'
                    : isActive
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`
              }
            >
              <Icon
                className={simpleMode ? 'w-6 h-6 mb-0.5' : 'w-5 h-5 mb-0.5'}
              />
              <span
                className={simpleMode ? 'text-xs tracking-wide' : 'text-[11px]'}
              >
                {label}
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
