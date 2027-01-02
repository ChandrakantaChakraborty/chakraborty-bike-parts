import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { toTitleCase } from '../utils/textFormat';
import {
  Search, Phone, MessageCircle, PackageCheck, AlertTriangle, XCircle, Sparkles,
  Bike, ShoppingBasket, BookOpen, RotateCcw, ShoppingCart, Plus, Minus, Trash2,
  X, CheckCircle2, Scale, Package, Store, ArrowRight, Copy, Check, IndianRupee,
  Layers,
} from 'lucide-react';

const DEFAULT_SHOP_NAME = 'Shop';

function normalizePhoneDigits(rawPhone) {
  return String(rawPhone || '').replace(/\D/g, '');
}
function toWhatsAppBaseUrl(rawPhone) {
  const d = normalizePhoneDigits(rawPhone);
  return !d ? '' : d.length === 10 ? `https://wa.me/91${d}` : `https://wa.me/${d}`;
}
function toTelHref(rawPhone) {
  const d = normalizePhoneDigits(rawPhone);
  return !d ? '' : d.length === 10 ? `tel:+91${d}` : `tel:+${d}`;
}
function formatPhoneDisplay(rawPhone) {
  const d = normalizePhoneDigits(rawPhone);
  return !d ? '' : d.length === 10 ? `+91 ${d}` : `+${d}`;
}
function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}
function normalizeBusinessType(rawType) {
  const val = String(rawType || '').trim().toLowerCase();
  if (val === 'grocery' || val === 'kirana') return 'grocery';
  if (['stationery', 'stationery_toys', 'book_shop', 'books'].includes(val)) return 'stationery';
  return 'bike_parts';
}
function getVariantLabel(item) {
  const m = String(item?.bike_model || '').trim();
  return (!m || ['General', 'Standard', 'Universal'].includes(m)) ? '' : m;
}
function getBrandLabel(item) {
  const b = String(item?.brand || '').trim();
  return (!b || b === 'Generic') ? '' : b;
}
function getCatalogMeta(businessType) {
  if (businessType === 'grocery') {
    return { Icon: ShoppingBasket, subtitle: 'মুদিখানা ও নিত্যপ্রয়োজনীয় পণ্য • লাইভ স্টক ও অর্ডার', searchPlaceholder: 'পণ্যের নাম, ব্র্যান্ড বা ভ্যারিয়েন্ট দিয়ে খুঁজুন...', notFoundTitle: 'এই পণ্যটি ক্যাটালগে খুঁজে পাওয়া যায়নি', footerTitle: 'পণ্য খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন', itemWord: 'পণ্য', emptyCartText: 'কার্ট খালি। যেকোনো পণ্যে "অর্ডার" চাপুন।', defaultCategory: 'Grocery' };
  }
  if (businessType === 'stationery') {
    return { Icon: BookOpen, subtitle: 'স্টেশনারি, বই-খাতা ও গিফট • লাইভ স্টক ও অর্ডার', searchPlaceholder: 'আইটেমের নাম, সাইজ বা ব্র্যান্ড দিয়ে খুঁজুন...', notFoundTitle: 'এই আইটেমটি ক্যাটালগে খুঁজে পাওয়া যায়নি', footerTitle: 'আইটেম খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন', itemWord: 'আইটেম', emptyCartText: 'কার্ট খালি। যেকোনো আইটেমে "অর্ডার" চাপুন।', defaultCategory: 'Stationery' };
  }
  return { Icon: Bike, subtitle: 'আসল স্পেয়ার পার্টস ক্যাটালগ • সরাসরি অনলাইন অর্ডার', searchPlaceholder: 'পার্টসের নাম, বাইক মডেল, ব্র্যান্ড বা বারকোড খুঁজুন...', notFoundTitle: 'এই পার্টসটি ক্যাটালগে খুঁজে পাওয়া যায়নি', footerTitle: 'পার্টস খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন', itemWord: 'পার্টস', emptyCartText: 'কার্ট খালি। যেকোনো পার্টসে "অর্ডার" চাপুন।', defaultCategory: 'Parts' };
}
function getPackMeta(item) {
  const packUnit = String(item?.pack_unit || '').trim();
  const packSize = Number(item?.pack_size || 0);
  if (!packUnit || !Number.isFinite(packSize) || packSize <= 0) return null;
  const customPrice = Number(item?.pack_price || 0);
  const unitPrice = Number(item?.retail_price || 0);
  const packPrice = Number.isFinite(customPrice) && customPrice > 0 ? Number(customPrice.toFixed(2)) : Number((unitPrice * packSize).toFixed(2));
  return { packUnit, packSize, packPrice };
}

function CatalogWeightPriceModal({ item, showPrices, showStockQty, onClose, onConfirm }) {
  const rate = Math.max(0, Number(item?.retail_price || 0));
  const maxStock = Number(item?.stock_qty ?? 0);
  const [kgInput, setKgInput] = useState('1');
  const [gramInput, setGramInput] = useState('1000');
  const [priceInput, setPriceInput] = useState(rate > 0 ? String(Number(rate.toFixed(2))) : '');
  const parsedKg = Number(kgInput || 0), parsedPrice = Number(priceInput || 0);
  const isValid = parsedKg > 0;

  const updateFromKg = (v) => { setKgInput(v); if (v === '') { setGramInput(''); setPriceInput(''); return; } const k = parseFloat(v); if (Number.isFinite(k) && k >= 0) { setGramInput(String(Math.round(k * 1000))); if (rate > 0) setPriceInput(String(Number((k * rate).toFixed(2)))); } };
  const updateFromGrams = (v) => { setGramInput(v); if (v === '') { setKgInput(''); setPriceInput(''); return; } const g = parseFloat(v); if (Number.isFinite(g) && g >= 0) { const k = Number((g / 1000).toFixed(3)); setKgInput(String(k)); if (rate > 0) setPriceInput(String(Number((k * rate).toFixed(2)))); } };
  const updateFromPrice = (v) => { setPriceInput(v); if (v === '') { setKgInput(''); setGramInput(''); return; } const a = parseFloat(v); if (Number.isFinite(a) && a >= 0 && rate > 0) { const k = Number((a / rate).toFixed(3)); setKgInput(String(k)); setGramInput(String(Math.round(k * 1000))); } };

  const subParts = [];
  if (showPrices && rate > 0) subParts.push(`দর: ₹${rate}/kg`);
  if (showStockQty) subParts.push(`স্টক: ${formatQty(maxStock)} kg`);
  const variant = getVariantLabel(item);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <form onSubmit={(e) => { e.preventDefault(); if (isValid) onConfirm({ kg: Number(parsedKg.toFixed(3)), unitPrice: rate }); }} className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900 p-5 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2"><Scale className="h-5 w-5 text-amber-400" /><div><h3 className="text-base font-bold text-white">{item?.name}{variant ? ` (${variant})` : ''}</h3>{subParts.length > 0 && <p className="text-xs text-slate-400">{subParts.join(' • ')}</p>}</div></div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        {showPrices && rate > 0 && <div><label className="mb-1 block text-xs font-semibold text-slate-300">টাকা লিখুন (₹) → ওজন অটো বের হবে</label><input type="number" step="0.01" min="0" inputMode="decimal" value={priceInput} onChange={(e) => updateFromPrice(e.target.value)} className="w-full rounded-xl border border-amber-400/50 bg-slate-950 px-3 py-2.5 text-lg font-extrabold text-amber-300 outline-none" /></div>}
        <div className="grid grid-cols-2 gap-2.5">
          <div><label className="mb-1 block text-xs font-semibold text-slate-300">ওজন (kg)</label><input type="number" step="0.001" min="0" inputMode="decimal" value={kgInput} onChange={(e) => updateFromKg(e.target.value)} className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-base font-bold text-white" /></div>
          <div><label className="mb-1 block text-xs font-semibold text-slate-300">ওজন (গ্রাম)</label><input type="number" step="1" min="0" inputMode="numeric" value={gramInput} onChange={(e) => updateFromGrams(e.target.value)} className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-base font-bold text-white" /></div>
        </div>
        <div className="flex flex-wrap gap-1.5">{[100, 250, 500, 1000, 2000].map((gm) => <button key={gm} type="button" onClick={() => updateFromGrams(String(gm))} className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-200">{gm >= 1000 ? `${gm / 1000} kg` : `${gm}g`}</button>)}</div>
        {showPrices && rate > 0 && <div className="flex flex-wrap gap-1.5">{[20, 50, 100, 200].map((amt) => <button key={amt} type="button" onClick={() => updateFromPrice(String(amt))} className="rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-200">₹{amt}</button>)}</div>}
        <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2.5 text-sm font-bold"><span>{formatQty(parsedKg)} kg ({Math.round(parsedKg * 1000)}g)</span>{showPrices && rate > 0 && <span className="text-amber-300">₹{Number.isFinite(parsedPrice) ? Number(parsedPrice.toFixed(2)) : 0}</span>}</div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold text-slate-300">বাতিল</button><button type="submit" disabled={!isValid} className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 disabled:opacity-50">কার্টে যোগ করুন</button></div>
      </form>
    </div>
  );
}

export default function CustomerCatalog() {
  const { slug: routeSlug } = useParams();
  const auth = useAuth?.() || {};
  const authShop = auth.shop || null;
  const authShopId = auth.shopId || authShop?.id || null;

  const [catalogShop, setCatalogShop] = useState(null);
  const [directoryShops, setDirectoryShops] = useState([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedBrand, setSelectedBrand] = useState('ALL');
  const [stockFilter, setStockFilter] = useState('ALL');
  const [variantGroupKey, setVariantGroupKey] = useState(null);

  const [orderCart, setOrderCart] = useState([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [weightItem, setWeightItem] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [utrRef, setUtrRef] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState('');
  const [orderError, setOrderError] = useState('');

  const queryShopParam = useMemo(() => {
    if (routeSlug) return routeSlug;
    try { const p = new URLSearchParams(window.location.search); return p.get('shop') || p.get('shop_id') || null; } catch { return null; }
  }, [routeSlug]);

  const activeShop = queryShopParam ? catalogShop : authShop || catalogShop;
  const activeShopId = queryShopParam ? catalogShop?.id || null : authShopId || catalogShop?.id || null;

  const shopFeatures = useMemo(() => {
    const raw = activeShop?.features && typeof activeShop.features === 'object' ? activeShop.features : {};
    const bType = normalizeBusinessType(activeShop?.business_type);
    const isBike = bType === 'bike_parts', isGrocery = bType === 'grocery', isStationery = bType === 'stationery';
    return {
      businessType: bType,
      enableWeightBilling: Boolean(raw.enable_weight_billing ?? isGrocery),
      enablePackBilling: Boolean(raw.enable_pack_billing ?? (isGrocery || isStationery)),
      enableBikeModel: Boolean(raw.enable_bike_model ?? isBike),
      catalogEnabled: raw.catalog_enabled !== false,
      catalogOrdersEnabled: raw.catalog_orders_enabled !== false,
      catalogShowPrices: raw.catalog_show_prices !== false,
      catalogShowStockQty: Boolean(raw.catalog_show_stock_qty),
      advanceMode: ['off', 'min_amount', 'all'].includes(raw.catalog_advance_mode) ? raw.catalog_advance_mode : 'off',
      advanceMinOrder: Math.max(0, Number(raw.catalog_advance_min_order || 0)),
      advanceType: raw.catalog_advance_type === 'percent' ? 'percent' : 'fixed',
      advanceValue: Math.max(0, Number(raw.catalog_advance_value || 0)),
      shopUpiId: String(raw.shop_upi_id || '').trim(),
    };
  }, [activeShop]);

  const meta = useMemo(() => getCatalogMeta(shopFeatures.businessType), [shopFeatures.businessType]);
  const BrandIcon = meta.Icon;
  const ownerName = activeShop?.name || activeShop?.shop_name || (!queryShopParam ? auth.profile?.shop_name : '') || DEFAULT_SHOP_NAME;
  const ownerPhoneRaw = activeShop?.phone || activeShop?.owner_phone || activeShop?.contact_phone || '';
  const ownerPhoneDisplay = formatPhoneDisplay(ownerPhoneRaw);
  const ownerPhoneTel = toTelHref(ownerPhoneRaw);
  const ownerWhatsApp = toWhatsAppBaseUrl(ownerPhoneRaw);

  useEffect(() => { document.title = activeShop?.name ? `${activeShop.name} — Catalog` : 'Customer Catalog'; }, [activeShop?.name]);

  async function loadDirectoryShops() {
    setLoadingDirectory(true);
    const { data, error } = await supabase.from('shops').select('id, slug, name, phone, address, business_type, features').order('name', { ascending: true });
    if (!error && Array.isArray(data)) setDirectoryShops(data.filter((s) => (s.features?.catalog_enabled !== false)));
    setLoadingDirectory(false);
  }

  async function loadShopInfo() {
    const target = queryShopParam || authShopId;
    if (!target) { setCatalogShop(null); await loadDirectoryShops(); return; }
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(target));
    const q = supabase.from('shops').select('id, slug, name, phone, address, business_type, features');
    const { data, error } = isUuid ? await q.eq('id', target).maybeSingle() : await q.eq('slug', target).maybeSingle();
    setCatalogShop(!error && data ? data : null);
  }

  async function loadCatalog(shopFilterId) {
    if (!shopFilterId) { setItems([]); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.from('public_parts_catalog').select('*').eq('shop_id', shopFilterId).order('name', { ascending: true });
    setItems(!error && data ? data : []);
    setLoading(false);
  }

  useEffect(() => { loadShopInfo(); }, [authShopId, queryShopParam]); // eslint-disable-line
  useEffect(() => {
    if (!activeShopId) { setItems([]); setLoading(false); return; }
    loadCatalog(activeShopId);
    const ch = supabase.channel(`catalog-live-${activeShopId}`).on('postgres_changes', { event: '*', schema: 'public', table: 'parts' }, () => loadCatalog(activeShopId)).subscribe();
    return () => supabase.removeChannel(ch);
  }, [activeShopId, queryShopParam]); // eslint-disable-line

  const categories = useMemo(() => ['ALL', ...Array.from(new Set(items.map((i) => i.category).filter(Boolean)))], [items]);
  const brands = useMemo(() => ['ALL', ...Array.from(new Set(items.map((i) => getBrandLabel(i)).filter(Boolean))).sort()], [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const qty = Number(item.stock_qty ?? 0), isOut = qty <= 0;
      if (stockFilter === 'IN_STOCK' && isOut) return false;
      if (stockFilter === 'OUT_OF_STOCK' && !isOut) return false;
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
      if (selectedBrand !== 'ALL' && getBrandLabel(item) !== selectedBrand) return false;
      if (!q) return true;
      return `${item.name || ''} ${item.brand || ''} ${item.bike_model || ''} ${item.barcode || ''} ${item.category || ''}`.toLowerCase().includes(q);
    });
  }, [items, search, selectedCategory, selectedBrand, stockFilter]);

  const groupedCatalogEntries = useMemo(() => {
    const map = new Map();
    for (const item of filtered) {
      const baseName = String(item.name || 'Item').trim();
      const key = baseName.toLowerCase();
      if (!map.has(key)) map.set(key, { key, name: baseName, items: [] });
      map.get(key).items.push(item);
    }
    return Array.from(map.values());
  }, [filtered]);

  const activeVariantGroup = useMemo(() => {
    if (!variantGroupKey) return null;
    const grp = groupedCatalogEntries.find((g) => g.key === variantGroupKey);
    return grp && grp.items.length > 0 ? grp : null;
  }, [variantGroupKey, groupedCatalogEntries]);

  const totalCartLines = orderCart.length;
  const estimatedTotal = useMemo(() => Number(orderCart.reduce((s, r) => s + Number(r.line_total || 0), 0).toFixed(2)), [orderCart]);

  const advanceRequiredAmount = useMemo(() => {
    if (!shopFeatures.catalogOrdersEnabled || !shopFeatures.catalogShowPrices || orderCart.length === 0) return 0;
    if (shopFeatures.advanceMode === 'off' || shopFeatures.advanceValue <= 0 || !shopFeatures.shopUpiId) return 0;
    if (shopFeatures.advanceMode === 'min_amount' && estimatedTotal < shopFeatures.advanceMinOrder) return 0;
    const calc = shopFeatures.advanceType === 'percent' ? Math.round((estimatedTotal * Math.min(100, shopFeatures.advanceValue)) / 100) : Math.round(shopFeatures.advanceValue);
    return Math.max(0, Math.min(Math.round(estimatedTotal), calc));
  }, [shopFeatures, orderCart.length, estimatedTotal]);

  const upiPayUri = useMemo(() => {
    if (advanceRequiredAmount <= 0 || !shopFeatures.shopUpiId) return '';
    return `upi://pay?${new URLSearchParams({ pa: shopFeatures.shopUpiId, pn: ownerName, am: String(advanceRequiredAmount), cu: 'INR', tn: `Order advance - ${ownerName}` }).toString()}`;
  }, [advanceRequiredAmount, shopFeatures.shopUpiId, ownerName]);

  const upiQrUrl = useMemo(() => (upiPayUri ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(upiPayUri)}` : ''), [upiPayUri]);

  function buildItemDisplayName(item) {
    const v = getVariantLabel(item), b = getBrandLabel(item);
    const extra = [b, v].filter(Boolean).join(' • ');
    return extra ? `${item.name} (${extra})` : item.name;
  }

  function addItemToOrderCart(item) {
    setOrderError(''); setOrderSuccess('');
    if (shopFeatures.enableWeightBilling && item.unit_type === 'weight') { setVariantGroupKey(null); setWeightItem(item); return; }
    const unitPrice = Number(item.retail_price ?? 0);
    const dName = buildItemDisplayName(item);
    setOrderCart((prev) => {
      const key = `${item.id}:pcs`, idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) { const nq = Number(prev[idx].qty) + 1; const n = [...prev]; n[idx] = { ...n[idx], qty: nq, line_total: Number((unitPrice * nq).toFixed(2)) }; return n; }
      return [...prev, { cart_key: key, part_id: item.id, name: item.name, display_name: dName, bike_model: getVariantLabel(item), sku: item.barcode || item.sku || '', unit_price: unitPrice, qty: 1, unit_label: 'pcs', line_total: unitPrice, is_weight: false, is_pack: false }];
    });
    setVariantGroupKey(null); setDrawerOpen(true);
  }

  function addPackToOrderCart(item) {
    const packMeta = getPackMeta(item); if (!packMeta) return;
    setOrderError(''); setOrderSuccess('');
    const isWeight = shopFeatures.enableWeightBilling && item.unit_type === 'weight', baseUnit = isWeight ? 'kg' : 'pcs';
    const baseName = buildItemDisplayName(item), key = `${item.id}:pack:${packMeta.packUnit}`;
    setOrderCart((prev) => {
      const idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) {
        const np = Number(prev[idx].pack_count || 1) + 1, nBase = Number((np * packMeta.packSize).toFixed(3)), nTot = Number((np * packMeta.packPrice).toFixed(2));
        const n = [...prev]; n[idx] = { ...n[idx], pack_count: np, qty: nBase, line_total: nTot, display_name: `${baseName} (${np} ${packMeta.packUnit} = ${formatQty(nBase)} ${baseUnit})` }; return n;
      }
      const bQty = packMeta.packSize;
      return [...prev, { cart_key: key, part_id: item.id, name: item.name, display_name: `${baseName} (1 ${packMeta.packUnit} = ${formatQty(bQty)} ${baseUnit})`, bike_model: getVariantLabel(item), sku: item.barcode || item.sku || '', unit_price: Number((packMeta.packPrice / bQty).toFixed(2)), qty: bQty, pack_count: 1, pack_unit: packMeta.packUnit, pack_size: packMeta.packSize, pack_price: packMeta.packPrice, base_unit: baseUnit, unit_label: packMeta.packUnit, line_total: packMeta.packPrice, is_weight: isWeight, is_pack: true }];
    });
    setVariantGroupKey(null); setDrawerOpen(true);
  }

  function handleConfirmWeightItem({ kg, unitPrice }) {
    if (!weightItem) return;
    const item = weightItem, key = `${item.id}:kg`, dName = buildItemDisplayName(item);
    setOrderCart((prev) => {
      const idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) { const nq = Number((Number(prev[idx].qty || 0) + kg).toFixed(3)); const n = [...prev]; n[idx] = { ...n[idx], qty: nq, unit_price: unitPrice, line_total: Number((unitPrice * nq).toFixed(2)) }; return n; }
      return [...prev, { cart_key: key, part_id: item.id, name: item.name, display_name: dName, bike_model: getVariantLabel(item), sku: item.barcode || item.sku || '', unit_price: unitPrice, qty: kg, unit_label: 'kg', line_total: Number((unitPrice * kg).toFixed(2)), is_weight: true, is_pack: false }];
    });
    setWeightItem(null); setDrawerOpen(true);
  }

  function updateOrderCartRow(cartKey, delta) {
    setOrderCart((prev) => prev.map((row) => {
      if (row.cart_key !== cartKey) return row;
      if (row.is_pack) {
        const np = Number(row.pack_count || 1) + delta; if (np <= 0) return null;
        const nb = Number((np * Number(row.pack_size || 1)).toFixed(3)), nt = Number((np * Number(row.pack_price || 0)).toFixed(2));
        const baseName = row.bike_model ? `${row.name} (${row.bike_model})` : row.name;
        return { ...row, pack_count: np, qty: nb, line_total: nt, display_name: `${baseName} (${np} ${row.pack_unit} = ${formatQty(nb)} ${row.base_unit})` };
      }
      const step = row.is_weight ? 0.25 : 1, nq = Number((Number(row.qty || 0) + delta * step).toFixed(3));
      return nq <= 0 ? null : { ...row, qty: nq, line_total: Number((Number(row.unit_price || 0) * nq).toFixed(2)) };
    }).filter(Boolean));
  }

  async function handleCopyUpi() {
    if (!shopFeatures.shopUpiId) return;
    try { await navigator.clipboard.writeText(shopFeatures.shopUpiId); setCopiedUpi(true); setTimeout(() => setCopiedUpi(false), 1800); } catch {}
  }

  async function handleSubmitOrder(e) {
    e.preventDefault(); setOrderError(''); setOrderSuccess('');
    const cleanName = toTitleCase(customerName), cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(0, 10), cleanUtr = String(utrRef || '').trim();
    if (orderCart.length === 0) return setOrderError(`অর্ডার পাঠানোর আগে অন্তত ১টি ${meta.itemWord} কার্টে যোগ করুন।`);
    if (!cleanName) return setOrderError('আপনার নাম লিখুন।');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) return setOrderError('সঠিক ১০ ডিজিটের WhatsApp/মোবাইল নম্বর দিন।');
    if (advanceRequiredAmount > 0 && cleanUtr.length < 6) return setOrderError(`অগ্রিম ₹${advanceRequiredAmount} UPI পেমেন্ট করে তার UTR / Transaction ID লিখুন।`);

    const orderRefId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ORD-${Date.now()}`;
    const mergedNotes = [advanceRequiredAmount > 0 ? `[অগ্রিম ₹${advanceRequiredAmount} | UTR: ${cleanUtr}]` : '', customerNote.trim()].filter(Boolean).join(' • ');
    setSubmittingOrder(true);
    try {
      const cleanItems = orderCart.map((r) => ({ part_id: r.part_id, name: r.name, display_name: r.display_name || r.name, bike_model: r.bike_model || '', sku: r.sku || '', unit_price: r.unit_price, qty: r.qty, unit_label: r.unit_label || 'pcs', line_total: r.line_total }));
      const payload = { id: orderRefId, customer_name: cleanName, customer_phone: cleanPhone, notes: mergedNotes || null, items: cleanItems, estimated_total: shopFeatures.catalogShowPrices ? estimatedTotal : 0, status: 'pending', ...(activeShopId ? { shop_id: activeShopId } : {}) };
      const { error: insErr } = await supabase.from('customer_orders').insert([payload]);
      if (insErr) throw insErr;
      setOrderSuccess(`অর্ডার #${String(orderRefId).slice(0, 8)} জমা হয়েছে!${advanceRequiredAmount > 0 ? ` (অগ্রিম ₹${advanceRequiredAmount} যাচাই করে দোকান কনফার্ম করবে)` : ' দোকান থেকে কনফার্ম করা হবে।'}`);
      setOrderCart([]); setCustomerName(''); setCustomerPhone(''); setCustomerNote(''); setUtrRef(''); setDrawerOpen(false);
    } catch (err) { setOrderError(err?.message || 'অর্ডার জমা দেওয়া যায়নি।'); }
    finally { setSubmittingOrder(false); }
  }

  const renderSingleItemCard = (item) => {
    const qty = Number(item.stock_qty ?? 0);
    const canShowQty = shopFeatures.catalogShowStockQty || Boolean(item.show_stock_in_catalog);
    const isWeight = shopFeatures.enableWeightBilling && item.unit_type === 'weight';
    const packMeta = shopFeatures.enablePackBilling ? getPackMeta(item) : null;
    const isOut = qty <= 0, isLow = qty > 0 && qty <= 2;
    const variantTxt = getVariantLabel(item), brandTxt = getBrandLabel(item);
    const itemWaHref = ownerWhatsApp ? `${ownerWhatsApp}?text=${encodeURIComponent(`নমস্কার, "${buildItemDisplayName(item)}" কি এখন পাওয়া যাবে?`)}` : '';

    return (
      <article key={item.id} className={`flex flex-col justify-between rounded-3xl border p-5 transition ${isOut ? 'border-rose-500/25 bg-rose-950/10 opacity-85' : 'border-white/10 bg-white/[0.03] hover:border-amber-400/40'}`}>
        <div>
          <div className="flex items-start justify-between gap-2">
            <span className="rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300">{brandTxt || 'Standard'} • {item.category || meta.defaultCategory}</span>
            {isOut ? <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30"><XCircle className="h-3.5 w-3.5" /> Out of Stock</span>
              : isLow ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30"><AlertTriangle className="h-3.5 w-3.5" /> {canShowQty ? `মাত্র ${formatQty(qty)}${isWeight ? ' kg' : 'টি'}` : 'Low Stock'}</span>
              : <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30"><PackageCheck className="h-3.5 w-3.5" /> {canShowQty ? `স্টক: ${formatQty(qty)}${isWeight ? ' kg' : ' pcs'}` : 'In Stock'}</span>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-white">{item.name}</h3>
            {variantTxt && <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-[11px] font-bold text-violet-200 ring-1 ring-violet-400/30">{variantTxt}</span>}
            {isWeight && <span className="rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">ওজন (kg)</span>}
          </div>
          {packMeta && <p className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-200 ring-1 ring-indigo-400/30"><Package className="h-3 w-3" />1 {packMeta.packUnit} = {formatQty(packMeta.packSize)} {isWeight ? 'kg' : 'pcs'}{shopFeatures.catalogShowPrices ? ` • ₹${packMeta.packPrice}` : ''}</p>}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
          <div>{shopFeatures.catalogShowPrices ? <><p className="text-[11px] text-slate-400">আনুমানিক দাম</p><p className="text-lg font-extrabold text-amber-300">{item.retail_price ? `₹${item.retail_price}${isWeight ? '/kg' : ''}` : 'ফোনে জানুন'}</p></> : <p className="text-xs font-semibold text-slate-300">দাম জানতে যোগাযোগ</p>}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {shopFeatures.catalogOrdersEnabled && packMeta && <button type="button" onClick={() => addPackToOrderCart(item)} className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/20 px-2.5 py-2 text-xs font-bold text-indigo-200 ring-1 ring-indigo-400/40"><Package className="h-3.5 w-3.5" />1 {packMeta.packUnit}</button>}
            {shopFeatures.catalogOrdersEnabled && <button type="button" onClick={() => addItemToOrderCart(item)} className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300">{isWeight ? <><Scale className="h-3.5 w-3.5" /> ওজন/দাম</> : <><Plus className="h-3.5 w-3.5" /> অর্ডার</>}</button>}
            {itemWaHref && <a href={itemWaHref} target="_blank" rel="noreferrer" className="rounded-xl bg-white/10 px-2.5 py-2 text-xs font-semibold text-white hover:bg-white/20">WhatsApp</a>}
          </div>
        </div>
      </article>
    );
  };

  if (!queryShopParam && !authShopId) {
    return (
      <div className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100"><div className="mx-auto max-w-4xl">
        <div className="mb-8 text-center"><div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40"><Store className="h-7 w-7 text-amber-400" /></div><h1 className="text-2xl font-extrabold text-white">দোকান বাছুন</h1><p className="mt-1 text-sm text-slate-400">যে দোকানের পণ্য দেখতে চান, তার ওপর ক্লিক করুন।</p></div>
        {loadingDirectory ? <p className="text-center text-sm text-slate-400">লোড হচ্ছে...</p> : directoryShops.length === 0 ? <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center text-sm text-slate-400">কোনো দোকানের ক্যাটালগ চালু নেই।</div> : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{directoryShops.map((s) => {
            const sm = getCatalogMeta(normalizeBusinessType(s.business_type)), Icon = sm.Icon;
            return (<Link key={s.id} to={`/catalog/${s.slug || s.id}`} className="group flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-amber-400/50">
              <div className="flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/30"><Icon className="h-6 w-6 text-amber-400" /></div><div><p className="text-base font-bold text-white">{s.name}</p><p className="text-xs text-slate-400">{sm.subtitle.split('•')[0].trim()}</p></div></div>
              <ArrowRight className="h-5 w-5 text-slate-500 group-hover:translate-x-1 group-hover:text-amber-400" />
            </Link>);
          })}</div>
        )}
      </div></div>
    );
  }

  if (activeShop && !shopFeatures.catalogEnabled) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100"><div className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 ring-1 ring-rose-500/30"><BrandIcon className="h-7 w-7 text-rose-300" /></div>
        <h1 className="text-xl font-bold text-white">{ownerName}</h1>
        <p className="mt-2 text-sm text-slate-300">এই দোকানের অনলাইন ক্যাটালগ এখন সাময়িকভাবে বন্ধ আছে।</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {ownerPhoneTel && <a href={ownerPhoneTel} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950"><Phone className="h-4 w-4" /> কল করুন</a>}
          {ownerWhatsApp && <a href={ownerWhatsApp} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
        </div>
      </div></div>
    );
  }

  const whatsappInquiryUrl = ownerWhatsApp ? `${ownerWhatsApp}?text=${encodeURIComponent(`নমস্কার, আমি ক্যাটালগে এই ${meta.itemWord}টি খুঁজে পাইনি: ${search || meta.itemWord}। স্টকে আছে কি?`)}` : '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40"><BrandIcon className="h-6 w-6 text-amber-400" /></div>
            <div>
              <div className="flex items-center gap-2"><h1 className="text-lg font-bold text-white sm:text-xl">{ownerName}</h1><span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30"><Sparkles className="h-3 w-3" /> লাইভ স্টক</span></div>
              <p className="text-xs text-slate-400">{meta.subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {shopFeatures.catalogOrdersEnabled && <button type="button" onClick={() => setDrawerOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-bold text-slate-950"><ShoppingCart className="h-4 w-4" />অর্ডার কার্ট ({totalCartLines})</button>}
            {ownerPhoneTel && <a href={ownerPhoneTel} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-sm font-semibold text-slate-950"><Phone className="h-4 w-4" />কল</a>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {orderSuccess && <div className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-200"><CheckCircle2 className="h-5 w-5 shrink-0" /><span>{orderSuccess}</span></div>}

        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 shadow-2xl sm:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1"><Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={meta.searchPlaceholder} className="w-full rounded-2xl border border-white/10 bg-slate-900/90 py-3 pl-11 pr-4 text-sm text-white placeholder-slate-400 outline-none focus:border-amber-400/60" /></div>
            <div className="flex flex-wrap gap-2">
              {[{ id: 'ALL', label: 'সব' }, { id: 'IN_STOCK', label: 'স্টকে আছে' }, { id: 'OUT_OF_STOCK', label: 'Out of Stock' }].map((tab) => (
                <button key={tab.id} type="button" onClick={() => setStockFilter(tab.id)} className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${stockFilter === tab.id ? 'bg-white text-slate-950' : 'bg-slate-900 text-slate-300 ring-1 ring-white/10'}`}>{tab.label}</button>
              ))}
              {brands.length > 1 && (
                <select value={selectedBrand} onChange={(e) => setSelectedBrand(e.target.value)} className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200">
                  {brands.map((b) => <option key={b} value={b}>{b === 'ALL' ? 'সব ব্র্যান্ড' : b}</option>)}
                </select>
              )}
            </div>
          </div>
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">{categories.map((cat) => <button key={cat} type="button" onClick={() => setSelectedCategory(cat)} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium ${selectedCategory === cat ? 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/50' : 'bg-slate-900/70 text-slate-400 ring-1 ring-white/10'}`}>{cat === 'ALL' ? 'সব ক্যাটাগরি' : cat}</button>)}</div>
        </section>

        <section className="mt-6">
          {loading ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-40 animate-pulse rounded-3xl border border-white/10 bg-white/[0.03]" />)}</div>
            : groupedCatalogEntries.length === 0 ? (
              <div className="mt-4 rounded-3xl border border-amber-400/30 bg-gradient-to-br from-amber-400/10 via-slate-900 to-slate-950 p-7 text-center">
                <h2 className="text-xl font-bold text-white">{meta.notFoundTitle}</h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-slate-300">চিন্তা নেই—{ownerName}-কে সরাসরি ফোন করুন বা WhatsApp-এ মেসেজ দিন।</p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  {ownerPhoneTel && <a href={ownerPhoneTel} className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950"><Phone className="h-4 w-4" /> কল {ownerPhoneDisplay ? `(${ownerPhoneDisplay})` : ''}</a>}
                  {whatsappInquiryUrl && <a href={whatsappInquiryUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
                  {(search || selectedCategory !== 'ALL' || selectedBrand !== 'ALL' || stockFilter !== 'ALL') && <button type="button" onClick={() => { setSearch(''); setSelectedCategory('ALL'); setSelectedBrand('ALL'); setStockFilter('ALL'); }} className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-slate-900 px-4 py-3 text-sm font-medium"><RotateCcw className="h-4 w-4" /> রিসেট</button>}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {groupedCatalogEntries.map((entry) => {
                  if (entry.items.length === 1 || search.trim() !== '') {
                    return entry.items.map((item) => renderSingleItemCard(item));
                  }
                  const prices = entry.items.map((x) => Number(x.retail_price || 0)).filter((n) => n > 0);
                  const minP = prices.length ? Math.min(...prices) : 0, maxP = prices.length ? Math.max(...prices) : 0;
                  const anyInStock = entry.items.some((x) => Number(x.stock_qty ?? 0) > 0);
                  const hasWeight = entry.items.some((x) => shopFeatures.enableWeightBilling && x.unit_type === 'weight');
                  return (
                    <article key={entry.key} onClick={() => setVariantGroupKey(entry.key)} className="flex cursor-pointer flex-col justify-between rounded-3xl border border-violet-400/30 bg-violet-500/[0.06] p-5 transition hover:border-violet-400">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1 text-[11px] font-bold text-violet-200 ring-1 ring-violet-400/30"><Layers className="h-3 w-3" /> {entry.items.length}টি ভ্যারিয়েন্ট</span>
                          {anyInStock ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300"><PackageCheck className="h-3.5 w-3.5" /> In Stock</span> : <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300"><XCircle className="h-3.5 w-3.5" /> Out of Stock</span>}
                        </div>
                        <h3 className="mt-3 text-lg font-extrabold text-white">{entry.name}</h3>
                        <p className="mt-1 text-xs text-slate-400">{entry.items.map((x) => getVariantLabel(x) || getBrandLabel(x)).filter(Boolean).slice(0, 3).join(' • ') || 'বিভিন্ন সাইজ ও কোম্পানি'}</p>
                      </div>
                      <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/10 pt-4">
                        <div>{shopFeatures.catalogShowPrices && minP > 0 ? <><p className="text-[11px] text-slate-400">দাম শুরু</p><p className="text-lg font-extrabold text-amber-300">{minP === maxP ? `₹${minP}` : `₹${minP} – ₹${maxP}`}{hasWeight ? '/kg' : ''}</p></> : <p className="text-xs font-semibold text-slate-300">ভ্যারিয়েন্ট দেখুন</p>}</div>
                        <span className="rounded-xl bg-violet-500 px-3.5 py-2 text-xs font-bold text-white">সব দেখুন →</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
        </section>

        <footer className="mt-10 flex flex-col items-center justify-between gap-4 rounded-3xl border border-white/10 bg-slate-900/80 p-5 sm:flex-row">
          <div><p className="text-sm font-semibold text-white">{meta.footerTitle}</p><p className="text-xs text-slate-400">{ownerName}{ownerPhoneDisplay ? ` • ${ownerPhoneDisplay}` : ''}</p></div>
          <div className="flex gap-2">
            {ownerPhoneTel && <a href={ownerPhoneTel} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950"><Phone className="h-4 w-4" /> ফোন করুন</a>}
            {ownerWhatsApp && <a href={ownerWhatsApp} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
          </div>
        </footer>
      </main>

      {activeVariantGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-2"><Layers className="h-5 w-5 text-violet-400" /><div><h3 className="text-base font-bold text-white">{activeVariantGroup.name}</h3><p className="text-xs text-slate-400">{activeVariantGroup.items.length}টি ভ্যারিয়েন্ট</p></div></div>
              <button type="button" onClick={() => setVariantGroupKey(null)} className="rounded-lg p-1 text-slate-400 hover:bg-white/10"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {activeVariantGroup.items.map((item) => renderSingleItemCard(item))}
            </div>
          </div>
        </div>
      )}

      {drawerOpen && shopFeatures.catalogOrdersEnabled && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm">
          <form onSubmit={handleSubmitOrder} className="flex h-full w-full max-w-md flex-col justify-between border-l border-white/10 bg-slate-900 p-5 text-slate-100 shadow-2xl">
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="flex items-center justify-between border-b border-white/10 pb-3"><h2 className="text-base font-bold text-white">অর্ডার কার্ট ({totalCartLines})</h2><button type="button" onClick={() => setDrawerOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-white/10"><X className="h-5 w-5" /></button></div>
              {orderError && <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">{orderError}</div>}
              {orderCart.length === 0 ? <p className="rounded-2xl border border-dashed border-white/15 py-8 text-center text-sm text-slate-400">{meta.emptyCartText}</p> : (
                <div className="space-y-2.5">{orderCart.map((row) => (
                  <div key={row.cart_key} className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">{row.display_name || row.name}</p>
                      {shopFeatures.catalogShowPrices ? <p className="text-xs text-slate-400">{row.is_pack ? `₹${row.pack_price}/${row.pack_unit} × ${row.pack_count} = ₹${row.line_total}` : `₹${row.unit_price}${row.is_weight ? '/kg' : ''} × ${formatQty(row.qty)}${row.is_weight ? ' kg' : ''} = ₹${row.line_total}`}</p>
                        : <p className="text-xs text-slate-400">পরিমাণ: {row.is_pack ? `${row.pack_count} ${row.pack_unit}` : `${formatQty(row.qty)}${row.is_weight ? ' kg' : ' pcs'}`}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => updateOrderCartRow(row.cart_key, -1)} className="rounded-lg bg-white/10 p-1.5 text-white"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="min-w-[2.2rem] text-center text-xs font-bold">{row.is_pack ? row.pack_count : formatQty(row.qty)}</span>
                      <button type="button" onClick={() => updateOrderCartRow(row.cart_key, 1)} className="rounded-lg bg-white/10 p-1.5 text-white"><Plus className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => setOrderCart((p) => p.filter((r) => r.cart_key !== row.cart_key))} className="ml-1 rounded-lg p-1.5 text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                ))}</div>
              )}

              <div className="space-y-3 border-t border-white/10 pt-3">
                <div><label className="mb-1 block text-xs font-semibold text-slate-300">আপনার নাম *</label><input type="text" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} onBlur={(e) => setCustomerName(toTitleCase(e.target.value))} className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white" /></div>
                <div><label className="mb-1 block text-xs font-semibold text-slate-300">ফোন / WhatsApp (১০ ডিজিট) *</label><input type="tel" inputMode="numeric" maxLength={10} required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white" /></div>
                <div><label className="mb-1 block text-xs font-semibold text-slate-300">নোট (ঐচ্ছিক)</label><input type="text" value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} placeholder="যেমন: সন্ধ্যা ৬টার পর নেব" className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white" /></div>
                {advanceRequiredAmount > 0 && (
                  <div className="space-y-2.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-200"><IndianRupee className="h-4 w-4 shrink-0" /><span>অর্ডার কনফার্ম করতে ₹{advanceRequiredAmount} অগ্রিম UPI দিন</span></div>
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs"><span className="truncate font-semibold text-white">{shopFeatures.shopUpiId}</span><button type="button" onClick={handleCopyUpi} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2 py-1 font-bold text-amber-300">{copiedUpi ? <><Check className="h-3 w-3" /> কপি হয়েছে</> : <><Copy className="h-3 w-3" /> কপি</>}</button></div>
                    <div className="flex flex-col items-center gap-2 rounded-xl bg-white p-2.5"><img src={upiQrUrl} alt="UPI QR" className="h-36 w-36 rounded-lg" /><a href={upiPayUri} className="w-full rounded-xl bg-blue-600 py-2 text-center text-xs font-bold text-white">PhonePe / GPay / Paytm-এ ₹{advanceRequiredAmount} দিন</a></div>
                    <div><label className="mb-1 block text-xs font-semibold text-amber-100">UTR / Transaction ID লিখুন *</label><input type="text" required value={utrRef} onChange={(e) => setUtrRef(e.target.value)} placeholder="যেমন: 412345678901" className="w-full rounded-xl border border-amber-400/50 bg-slate-950 px-3 py-2 text-sm text-white" /></div>
                  </div>
                )}
              </div>
            </div>
            <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
              {shopFeatures.catalogShowPrices && <div className="flex items-center justify-between text-sm"><span className="text-slate-400">আনুমানিক মোট:</span><strong className="text-lg text-amber-300">₹{estimatedTotal}</strong></div>}
              <button type="submit" disabled={submittingOrder || orderCart.length === 0} className="w-full rounded-2xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 disabled:opacity-50">{submittingOrder ? 'পাঠানো হচ্ছে...' : 'অর্ডার পাঠান'}</button>
            </div>
          </form>
        </div>
      )}

      {weightItem && <CatalogWeightPriceModal item={weightItem} showPrices={shopFeatures.catalogShowPrices} showStockQty={shopFeatures.catalogShowStockQty || Boolean(weightItem.show_stock_in_catalog)} onClose={() => setWeightItem(null)} onConfirm={handleConfirmWeightItem} />}
    </div>
  );
}
