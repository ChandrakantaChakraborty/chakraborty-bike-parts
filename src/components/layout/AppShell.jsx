import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useAuditLock } from '../../App';
import ShopSettingsModal from '../ShopSettingsModal';
import { OwnerPasswordModal } from '../OwnerPasswordModal';
import {
  Receipt,
  Boxes,
  ClipboardCheck,
  Wallet,
  ShieldAlert,
  Sparkles,
  LogOut,
  Type,
  Settings,
  Store,
} from 'lucide-react';

function getBusinessBadge(businessType) {
  const val = String(businessType || '').trim().toLowerCase();
  if (val === 'grocery' || val === 'kirana') {
    return { label: 'Grocery', inventoryLabel: 'Stock' };
  }
  if (
    val === 'stationery' ||
    val === 'stationery_toys' ||
    val === 'book_shop' ||
    val === 'books'
  ) {
    return { label: 'Stationery', inventoryLabel: 'Stock' };
  }
  return { label: 'Parts', inventoryLabel: 'Parts' };
}

export function AppShell({ title, children }) {
  const {
    profile,
    shop,
    allShops,
    switchShop,
    businessType,
    isOwner,
    isManager,
    isPlatformAdmin,
    role,
    logout,
    signOut,
    refreshAuth,
  } = useAuth();
  const { auditLocked } = useAuditLock();
  const { pathname } = useLocation();
  const [largeFont, setLargeFont] = useState(false);
  const [showSettingsLock, setShowSettingsLock] = useState(false);
  const [showShopSettings, setShowShopSettings] = useState(false);

  useEffect(() => {
    document.documentElement.style.fontSize = largeFont ? '19px' : '16px';
    return () => {
      document.documentElement.style.fontSize = '16px';
    };
  }, [largeFont]);

  const isStrictOwner = role === 'owner' || isPlatformAdmin;
  const roleBadgeLabel = isPlatformAdmin
    ? 'Super Admin'
    : isStrictOwner
    ? 'Owner'
    : isManager
    ? 'Manager'
    : 'Staff';

  const ownerAccess = isOwner || isManager || isPlatformAdmin;
  const lockActive = ownerAccess && Boolean(auditLocked);

  const isWidePos = pathname === '/pos';
  const containerWidth = isWidePos
    ? 'max-w-2xl lg:max-w-5xl'
    : 'max-w-2xl';

  const resolvedBusinessType = businessType || shop?.business_type || 'bike_parts';
  const verticalMeta = useMemo(
    () => getBusinessBadge(resolvedBusinessType),
    [resolvedBusinessType]
  );

  const shopDisplayName = shop?.name || profile?.shop_name || 'Shop';

  const handleForceLogout = async () => {
    const signOutFn = logout || signOut;
    try {
      await Promise.race([
        Promise.resolve().then(() => signOutFn?.()),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    } catch {}

    try {
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('sb-') || key.includes('supabase')) {
          localStorage.removeItem(key);
        }
      });
      sessionStorage.clear();
    } catch {}

    window.location.replace('/login');
  };

  const handleShopSettingsSaved = async () => {
    if (typeof refreshAuth === 'function') {
      try {
        await refreshAuth();
        return;
      } catch {}
    }
    window.location.reload();
  };

  const allNavItems = [
    { to: '/pos', label: 'POS Bill', icon: Receipt, ownerOnly: false },
    {
      to: '/blind-audit',
      label: 'Audit',
      icon: ClipboardCheck,
      ownerOnly: false,
    },
    { to: '/cash-closing', label: 'Cash', icon: Wallet, ownerOnly: false },
    {
      to: '/inventory',
      label: verticalMeta.inventoryLabel,
      icon: Boxes,
      ownerOnly: true,
    },
    { to: '/logs', label: 'Logs', icon: ShieldAlert, ownerOnly: true },
    { to: '/ai', label: 'AI', icon: Sparkles, ownerOnly: true },
  ];

  const visibleNavItems = allNavItems.filter((item) =>
    item.ownerOnly ? ownerAccess : true
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div
          className={`mx-auto flex items-center justify-between gap-2 px-4 py-3 ${containerWidth}`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {isPlatformAdmin && allShops?.length > 1 ? (
                <div className="inline-flex items-center gap-1 rounded-lg border border-purple-300 bg-purple-50 px-2 py-0.5">
                  <Store className="h-3 w-3 text-purple-700" />
                  <select
                    value={shop?.id || ''}
                    onChange={(e) => switchShop(e.target.value)}
                    className="bg-transparent text-xs font-bold text-purple-900 outline-none cursor-pointer"
                  >
                    {allShops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="truncate text-xs font-extrabold tracking-wide text-blue-700">
                  {shopDisplayName}
                </p>
              )}
              <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                {verticalMeta.label}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <h1 className="truncate text-base font-bold text-slate-900">
                {title}
              </h1>
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                {roleBadgeLabel}
              </span>
            </div>
            <p className="truncate text-xs text-slate-500">
              {profile?.full_name || profile?.email || 'User'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isStrictOwner && shop?.id && (
              <button
                type="button"
                onClick={() => setShowSettingsLock(true)}
                title="দোকানের সব সেটিংস"
                aria-label="Settings"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Settings</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLargeFont((prev) => !prev)}
              aria-pressed={largeFont}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                largeFont
                  ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Type className="h-3.5 w-3.5" />
              <span>Large Font</span>
            </button>

            <button
              type="button"
              onClick={handleForceLogout}
              className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-700 transition hover:bg-rose-100"
              title="Logout"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className={`mx-auto px-3 pt-3 pb-20 ${containerWidth}`}>
        {children}
      </main>

      <nav className="fixed right-0 bottom-0 left-0 z-20 border-t border-slate-200 bg-white">
        <div
          className={`mx-auto grid ${containerWidth}`}
          style={{
            gridTemplateColumns: `repeat(${visibleNavItems.length}, minmax(0, 1fr))`,
          }}
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.to;
            const isDisabled = lockActive && item.to !== '/blind-audit';

            if (isDisabled) {
              return (
                <button
                  key={item.to}
                  type="button"
                  disabled
                  aria-disabled="true"
                  title="অডিট জমা না দেওয়া পর্যন্ত লকড"
                  className="flex flex-col items-center justify-center py-2 text-xs font-semibold text-slate-400 opacity-50 cursor-not-allowed"
                >
                  <Icon className="mb-0.5 h-5 w-5" />
                  <span>{item.label}</span>
                </button>
              );
            }

            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex flex-col items-center justify-center py-2 text-xs font-semibold ${
                  active ? 'bg-blue-50 text-blue-700' : 'text-slate-600'
                }`}
              >
                <Icon className="mb-0.5 h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {showSettingsLock && isStrictOwner && (
        <OwnerPasswordModal
          title="Owner পাসওয়ার্ড দিয়ে Settings খুলুন"
          description="দোকানের ধরন, ক্যাটালগ ও UPI সেটিংস বদলাতে আপনার পাসওয়ার্ড দিন।"
          onConfirm={async () => {
            setShowSettingsLock(false);
            setShowShopSettings(true);
          }}
          onClose={() => setShowSettingsLock(false)}
        />
      )}

      {showShopSettings && isStrictOwner && (
        <ShopSettingsModal
          shop={shop}
          onClose={() => setShowShopSettings(false)}
          onSaved={handleShopSettingsSaved}
        />
      )}
    </div>
  );
}
