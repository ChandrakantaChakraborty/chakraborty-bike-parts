import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { toTitleCase } from '../utils/textFormat';
import {
  Search,
  Phone,
  MessageCircle,
  PackageCheck,
  AlertTriangle,
  XCircle,
  Sparkles,
  Bike,
  RotateCcw,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
} from 'lucide-react';

const DEFAULT_SHOP_NAME = 'Shop';

function normalizePhoneDigits(rawPhone) {
  return String(rawPhone || '').replace(/\D/g, '');
}

function toWhatsAppBaseUrl(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return '';
  if (digits.length === 10) return `https://wa.me/91${digits}`;
  return `https://wa.me/${digits}`;
}

function toTelHref(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return '';
  if (digits.length === 10) return `tel:+91${digits}`;
  return `tel:+${digits}`;
}

function formatPhoneDisplay(rawPhone) {
  const digits = normalizePhoneDigits(rawPhone);
  if (!digits) return '';
  if (digits.length === 10) return `+91 ${digits}`;
  return `+${digits}`;
}

export default function CustomerCatalog() {
  const { slug: routeSlug } = useParams();
  const auth = useAuth?.() || {};
  const authShop = auth.shop || null;
  const authShopId = auth.shopId || authShop?.id || null;

  const [catalogShop, setCatalogShop] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [stockFilter, setStockFilter] = useState('ALL');

  const [orderCart, setOrderCart] = useState([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState('');
  const [orderError, setOrderError] = useState('');

  const queryShopParam = useMemo(() => {
    if (routeSlug) return routeSlug;
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('shop') || params.get('shop_id') || null;
    } catch {
      return null;
    }
  }, [routeSlug]);

  const activeShop = queryShopParam ? catalogShop : authShop || catalogShop;
  const activeShopId = queryShopParam
    ? catalogShop?.id || null
    : authShopId || catalogShop?.id || null;

  const ownerName =
    activeShop?.name ||
    activeShop?.shop_name ||
    (!queryShopParam ? auth.profile?.shop_name : '') ||
    DEFAULT_SHOP_NAME;

  const ownerPhoneRaw =
    activeShop?.phone ||
    activeShop?.owner_phone ||
    activeShop?.contact_phone ||
    '';

  const ownerPhoneDisplay = formatPhoneDisplay(ownerPhoneRaw);
  const ownerPhoneTel = toTelHref(ownerPhoneRaw);
  const ownerWhatsApp = toWhatsAppBaseUrl(ownerPhoneRaw);

  async function loadShopInfo() {
    const target = queryShopParam || authShopId;
    if (!target) {
      setCatalogShop(null);
      return;
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        String(target)
      );

    const query = supabase
      .from('shops')
      .select('id, slug, name, phone, address, business_type');

    const { data, error } = isUuid
      ? await query.eq('id', target).maybeSingle()
      : await query.eq('slug', target).maybeSingle();

    if (!error && data) {
      setCatalogShop(data);
    } else {
      setCatalogShop(null);
    }
  }

  async function loadCatalog(shopFilterId) {
    setLoading(true);
    let query = supabase
      .from('public_parts_catalog')
      .select('*')
      .order('name', { ascending: true });

    if (shopFilterId) {
      query = query.eq('shop_id', shopFilterId);
    } else if (queryShopParam) {
      setItems([]);
      setLoading(false);
      return;
    }

    const { data, error } = await query;

    if (!error && data) {
      setItems(data);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadShopInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authShopId, queryShopParam]);

  useEffect(() => {
    loadCatalog(activeShopId);

    const channel = supabase
      .channel('catalog-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'parts' },
        () => loadCatalog(activeShopId)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeShopId, queryShopParam]);

  const categories = useMemo(() => {
    const set = new Set(items.map((i) => i.category).filter(Boolean));
    return ['ALL', ...Array.from(set)];
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const qty = Number(item.stock_qty ?? 0);
      const isOut = qty <= 0;

      if (stockFilter === 'IN_STOCK' && isOut) return false;
      if (stockFilter === 'OUT_OF_STOCK' && !isOut) return false;
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;

      if (!q) return true;
      const hay = `${item.name || ''} ${item.brand || ''} ${item.bike_model || ''} ${item.barcode || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search, selectedCategory, stockFilter]);

  const totalCartItems = useMemo(
    () => orderCart.reduce((sum, row) => sum + Number(row.qty || 0), 0),
    [orderCart]
  );

  const estimatedTotal = useMemo(
    () =>
      orderCart.reduce(
        (sum, row) => sum + Number(row.unit_price || 0) * Number(row.qty || 0),
        0
      ),
    [orderCart]
  );

  function addItemToOrderCart(item) {
    setOrderError('');
    setOrderSuccess('');
    const unitPrice = Number(item.retail_price ?? 0);
    setOrderCart((prev) => {
      const idx = prev.findIndex((r) => r.part_id === item.id);
      if (idx > -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          part_id: item.id,
          name: item.name,
          bike_model: item.bike_model || 'Universal',
          sku: item.barcode || item.sku || '',
          unit_price: unitPrice,
          qty: 1,
        },
      ];
    });
  }

  function updateOrderQty(partId, delta) {
    setOrderCart((prev) =>
      prev
        .map((row) =>
          row.part_id === partId ? { ...row, qty: row.qty + delta } : row
        )
        .filter((row) => row.qty > 0)
    );
  }

  async function handleSubmitOrder(e) {
    e.preventDefault();
    setOrderError('');
    setOrderSuccess('');

    const cleanName = toTitleCase(customerName);
    const cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(0, 10);

    if (orderCart.length === 0) {
      setOrderError('অর্ডার পাঠানোর আগে অন্তত ১টি পার্টস কার্টে যোগ করুন।');
      return;
    }
    if (!cleanName) {
      setOrderError('আপনার নাম লিখুন।');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setOrderError('সঠিক ১০ ডিজিটের WhatsApp/মোবাইল নম্বর দিন।');
      return;
    }

    const orderRefId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ORD-${Date.now()}`;

    setSubmittingOrder(true);
    try {
      const payload = {
        id: orderRefId,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        notes: customerNote.trim() || null,
        items: orderCart,
        estimated_total: estimatedTotal,
        status: 'pending',
      };
      if (activeShopId) {
        payload.shop_id = activeShopId;
      }

      const { error: insErr } = await supabase
        .from('customer_orders')
        .insert([payload]);

      if (insErr) throw insErr;

      setOrderSuccess(
        `অর্ডার #${String(orderRefId).slice(0, 8)} জমা হয়েছে! দোকান থেকে কনফার্ম করা হবে।`
      );
      setOrderCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerNote('');
      setDrawerOpen(false);
    } catch (err) {
      setOrderError(
        err?.message || 'অর্ডার জমা দেওয়া যায়নি। Supabase-এ customer_orders টেবিল আছে কি না যাচাই করুন।'
      );
    } finally {
      setSubmittingOrder(false);
    }
  }

  const inquiryText = `নমস্কার, আমি ক্যাটালগে এই পার্টসটি খুঁজে পাইনি: ${search || 'পার্টস'}। স্টকে আছে কি?`;
  const whatsappInquiryUrl = ownerWhatsApp
    ? `${ownerWhatsApp}?text=${encodeURIComponent(inquiryText)}`
    : '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40">
              <Bike className="h-6 w-6 text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                  {ownerName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                  <Sparkles className="h-3 w-3" /> লাইভ স্টক
                </span>
              </div>
              <p className="text-xs text-slate-400">
                আসল স্পেয়ার পার্টস ক্যাটালগ • সরাসরি অনলাইন অর্ডার
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              <ShoppingCart className="h-4 w-4" />
              অর্ডার কার্ট ({totalCartItems})
            </button>
            {ownerPhoneTel && (
              <a
                href={ownerPhoneTel}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
              >
                <Phone className="h-4 w-4" />
                কল
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {orderSuccess && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>{orderSuccess}</span>
          </div>
        )}

        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 shadow-2xl sm:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="পার্টসের নাম, বাইক মডেল, ব্র্যান্ড বা বারকোড দিয়ে খুঁজুন..."
                className="w-full rounded-2xl border border-white/10 bg-slate-900/90 py-3 pl-11 pr-4 text-sm text-white placeholder-slate-400 outline-none transition focus:border-amber-400/60"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { id: 'ALL', label: 'সব' },
                { id: 'IN_STOCK', label: 'স্টকে আছে' },
                { id: 'OUT_OF_STOCK', label: 'Out of Stock' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    stockFilter === tab.id
                      ? 'bg-white text-slate-950'
                      : 'bg-slate-900 text-slate-300 ring-1 ring-white/10 hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  selectedCategory === cat
                    ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/50'
                    : 'bg-slate-900/70 text-slate-400 ring-1 ring-white/10 hover:text-white'
                }`}
              >
                {cat === 'ALL' ? 'সব ক্যাটাগরি' : cat}
              </button>
            ))}
          </div>
        </section>

        <section className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-40 animate-pulse rounded-3xl border border-white/10 bg-white/[0.03]"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="mt-4 rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-400/10 via-slate-900 to-slate-950 p-7 text-center">
              <h2 className="text-xl font-bold text-white">
                এই পার্টসটি ক্যাটালগে খুঁজে পাওয়া যায়নি
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-slate-300">
                চিন্তা নেই—{ownerName}-কে সরাসরি ফোন করুন বা WhatsApp-এ মেসেজ দিন, আমরা স্টক বা অর্ডার মিলিয়ে জানিয়ে দেব।
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {ownerPhoneTel && (
                  <a
                    href={ownerPhoneTel}
                    className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300"
                  >
                    <Phone className="h-4 w-4" />
                    কল করুন {ownerPhoneDisplay ? `(${ownerPhoneDisplay})` : ''}
                  </a>
                )}
                {whatsappInquiryUrl && (
                  <a
                    href={whatsappInquiryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp-এ জানুন
                  </a>
                )}
                {(search || selectedCategory !== 'ALL' || stockFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setSelectedCategory('ALL');
                      setStockFilter('ALL');
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-slate-900 px-4 py-3 text-sm font-medium text-slate-200 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-4 w-4" />
                    ফিল্টার রিসেট
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((item) => {
                const qty = Number(item.stock_qty ?? 0);
                const isOut = qty <= 0;
                const isLow = qty > 0 && qty <= 2;
                const itemWaText = `নমস্কার, "${item.name}" (${item.bike_model || ''}) কি এখন পাওয়া যাবে?`;
                const itemWaHref = ownerWhatsApp
                  ? `${ownerWhatsApp}?text=${encodeURIComponent(itemWaText)}`
                  : '';

                return (
                  <article
                    key={item.id}
                    className={`flex flex-col justify-between rounded-3xl border p-5 transition ${
                      isOut
                        ? 'border-rose-500/25 bg-rose-950/10 opacity-85'
                        : 'border-white/10 bg-white/[0.03] hover:border-amber-400/40'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                          {item.brand || 'Generic'} • {item.category || 'Parts'}
                        </span>

                        {isOut ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30">
                            <XCircle className="h-3.5 w-3.5" /> Out of Stock
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30">
                            <AlertTriangle className="h-3.5 w-3.5" /> মাত্র {qty}টি বাকি
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                            <PackageCheck className="h-3.5 w-3.5" /> In Stock
                          </span>
                        )}
                      </div>

                      <h3 className="mt-3 text-base font-bold text-white">
                        {item.name}
                      </h3>
                      {item.bike_model && (
                        <p className="mt-1 text-xs text-slate-400">
                          মডেল: {item.bike_model}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/10 pt-4">
                      <div>
                        <p className="text-[11px] text-slate-400">আনুমানিক দাম</p>
                        <p className="text-lg font-extrabold text-amber-300">
                          {item.retail_price ? `₹${item.retail_price}` : 'ফোনে জেনে নিন'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            addItemToOrderCart(item);
                            setDrawerOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
                        >
                          <Plus className="h-3.5 w-3.5" /> অর্ডার
                        </button>
                        {itemWaHref && (
                          <a
                            href={itemWaHref}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-xl bg-white/10 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                          >
                            WhatsApp
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <footer className="mt-10 flex flex-col items-center justify-between gap-4 rounded-3xl border border-white/10 bg-slate-900/80 p-5 sm:flex-row">
          <div>
            <p className="text-sm font-semibold text-white">
              পার্টস খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন
            </p>
            <p className="text-xs text-slate-400">
              {ownerName}
              {ownerPhoneDisplay ? ` • ${ownerPhoneDisplay}` : ''}
            </p>
          </div>
          <div className="flex gap-2">
            {ownerPhoneTel && (
              <a
                href={ownerPhoneTel}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950"
              >
                <Phone className="h-4 w-4" /> ফোন করুন
              </a>
            )}
            {ownerWhatsApp && (
              <a
                href={ownerWhatsApp}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
          </div>
        </footer>
      </main>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitOrder}
            className="flex h-full w-full max-w-md flex-col justify-between border-l border-white/10 bg-slate-900 p-5 text-slate-100 shadow-2xl"
          >
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-base font-bold text-white">
                  অর্ডার কার্ট ({totalCartItems})
                </h2>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {orderError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
                  {orderError}
                </div>
              )}

              {orderCart.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/15 py-8 text-center text-sm text-slate-400">
                  কার্ট খালি। যেকোনো পার্টসে &quot;অর্ডার&quot; চাপুন।
                </p>
              ) : (
                <div className="space-y-2.5">
                  {orderCart.map((row) => (
                    <div
                      key={row.part_id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-white">
                          {row.name}
                        </p>
                        <p className="text-xs text-slate-400">
                          ₹{row.unit_price} × {row.qty} = ₹{row.unit_price * row.qty}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateOrderQty(row.part_id, -1)}
                          className="rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-7 text-center text-xs font-bold">
                          {row.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateOrderQty(row.part_id, 1)}
                          className="rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateOrderQty(row.part_id, -row.qty)}
                          className="ml-1 rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 border-t border-white/10 pt-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    আপনার নাম *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    onBlur={(e) => setCustomerName(toTitleCase(e.target.value))}
                    placeholder=""
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    ফোন / WhatsApp নম্বর (১০ ডিজিট) *
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={customerPhone}
                    onChange={(e) =>
                      setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    placeholder=""
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    নোট (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="যেমন: সন্ধ্যা ৬টার পর নেব"
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-400">আনুমানিক মোট:</span>
                <strong className="text-lg text-amber-300">₹{estimatedTotal}</strong>
              </div>
              <button
                type="submit"
                disabled={submittingOrder || orderCart.length === 0}
                className="w-full rounded-2xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {submittingOrder ? 'অর্ডার পাঠানো হচ্ছে...' : 'অর্ডার পাঠান'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
