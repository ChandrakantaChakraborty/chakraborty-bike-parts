import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  ShoppingBasket,
  BookOpen,
  RotateCcw,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  Scale,
  Package,
  Store,
  ArrowRight,
  Copy,
  Check,
  IndianRupee,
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

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function normalizeBusinessType(rawType) {
  const val = String(rawType || '').trim().toLowerCase();
  if (val === 'grocery' || val === 'kirana') return 'grocery';
  if (
    val === 'stationery' ||
    val === 'stationery_toys' ||
    val === 'book_shop' ||
    val === 'books'
  ) {
    return 'stationery';
  }
  return 'bike_parts';
}

function getCatalogMeta(businessType) {
  if (businessType === 'grocery') {
    return {
      Icon: ShoppingBasket,
      subtitle: 'মুদিখানা ও নিত্যপ্রয়োজনীয় পণ্য • লাইভ স্টক ও অর্ডার',
      searchPlaceholder: 'পণ্যের নাম, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
      notFoundTitle: 'এই পণ্যটি ক্যাটালগে খুঁজে পাওয়া যায়নি',
      footerTitle: 'পণ্য খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন',
      itemWord: 'পণ্য',
      emptyCartText: 'কার্ট খালি। যেকোনো পণ্যে "অর্ডার" চাপুন।',
      defaultCategory: 'Grocery',
    };
  }
  if (businessType === 'stationery') {
    return {
      Icon: BookOpen,
      subtitle: 'স্টেশনারি, বই-খাতা ও গিফট • লাইভ স্টক ও অর্ডার',
      searchPlaceholder: 'আইটেমের নাম, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
      notFoundTitle: 'এই আইটেমটি ক্যাটালগে খুঁজে পাওয়া যায়নি',
      footerTitle: 'আইটেম খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন',
      itemWord: 'আইটেম',
      emptyCartText: 'কার্ট খালি। যেকোনো আইটেমে "অর্ডার" চাপুন।',
      defaultCategory: 'Stationery',
    };
  }
  return {
    Icon: Bike,
    subtitle: 'আসল স্পেয়ার পার্টস ক্যাটালগ • সরাসরি অনলাইন অর্ডার',
    searchPlaceholder: 'পার্টসের নাম, বাইক মডেল, ব্র্যান্ড বা বারকোড দিয়ে খুঁজুন...',
    notFoundTitle: 'এই পার্টসটি ক্যাটালগে খুঁজে পাওয়া যায়নি',
    footerTitle: 'পার্টস খুঁজে পাচ্ছেন না? সরাসরি কথা বলুন',
    itemWord: 'পার্টস',
    emptyCartText: 'কার্ট খালি। যেকোনো পার্টসে "অর্ডার" চাপুন।',
    defaultCategory: 'Parts',
  };
}

function getPackMeta(item) {
  const packUnit = String(item?.pack_unit || '').trim();
  const packSize = Number(item?.pack_size || 0);
  if (!packUnit || !Number.isFinite(packSize) || packSize <= 0) return null;
  const customPrice = Number(item?.pack_price || 0);
  const unitPrice = Number(item?.retail_price || 0);
  const packPrice =
    Number.isFinite(customPrice) && customPrice > 0
      ? Number(customPrice.toFixed(2))
      : Number((unitPrice * packSize).toFixed(2));
  return { packUnit, packSize, packPrice };
}

function CatalogWeightPriceModal({
  item,
  showPrices,
  showStockQty,
  onClose,
  onConfirm,
}) {
  const rate = Math.max(0, Number(item?.retail_price || 0));
  const maxStock = Number(item?.stock_qty ?? 0);
  const [kgInput, setKgInput] = useState('1');
  const [gramInput, setGramInput] = useState('1000');
  const [priceInput, setPriceInput] = useState(
    rate > 0 ? String(Number(rate.toFixed(2))) : ''
  );

  const parsedKg = Number(kgInput || 0);
  const parsedPrice = Number(priceInput || 0);
  const isValid = parsedKg > 0;

  const updateFromKg = (rawVal) => {
    setKgInput(rawVal);
    if (rawVal === '') {
      setGramInput('');
      setPriceInput('');
      return;
    }
    const kg = parseFloat(rawVal);
    if (!Number.isFinite(kg) || kg < 0) return;
    setGramInput(String(Math.round(kg * 1000)));
    if (rate > 0) setPriceInput(String(Number((kg * rate).toFixed(2))));
  };

  const updateFromGrams = (rawVal) => {
    setGramInput(rawVal);
    if (rawVal === '') {
      setKgInput('');
      setPriceInput('');
      return;
    }
    const gm = parseFloat(rawVal);
    if (!Number.isFinite(gm) || gm < 0) return;
    const kg = Number((gm / 1000).toFixed(3));
    setKgInput(String(kg));
    if (rate > 0) setPriceInput(String(Number((kg * rate).toFixed(2))));
  };

  const updateFromPrice = (rawVal) => {
    setPriceInput(rawVal);
    if (rawVal === '') {
      setKgInput('');
      setGramInput('');
      return;
    }
    const amt = parseFloat(rawVal);
    if (!Number.isFinite(amt) || amt < 0 || rate <= 0) return;
    const kg = Number((amt / rate).toFixed(3));
    setKgInput(String(kg));
    setGramInput(String(Math.round(kg * 1000)));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValid) return;
    const finalKg = Number(parsedKg.toFixed(3));
    onConfirm({ kg: finalKg, unitPrice: rate });
  };

  const subParts = [];
  if (showPrices && rate > 0) subParts.push(`দর: ₹${rate}/kg`);
  if (showStockQty) subParts.push(`স্টক: ${formatQty(maxStock)} kg`);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900 p-5 text-slate-100 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-400" />
            <div>
              <h3 className="text-base font-bold text-white">{item?.name}</h3>
              {subParts.length > 0 && (
                <p className="text-xs text-slate-400">{subParts.join(' • ')}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {showPrices && rate > 0 && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                টাকা লিখুন (₹) → ওজন অটো বের হবে
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => updateFromPrice(e.target.value)}
                placeholder="যেমন: 50"
                className="w-full rounded-xl border border-amber-400/50 bg-slate-950 px-3 py-2.5 text-lg font-extrabold text-amber-300 outline-none focus:border-amber-400"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                ওজন (kg)
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                inputMode="decimal"
                value={kgInput}
                onChange={(e) => updateFromKg(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-base font-bold text-white outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                ওজন (গ্রাম)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                inputMode="numeric"
                value={gramInput}
                onChange={(e) => updateFromGrams(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-base font-bold text-white outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[100, 250, 500, 1000, 2000].map((gm) => (
              <button
                key={gm}
                type="button"
                onClick={() => updateFromGrams(String(gm))}
                className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-bold text-amber-200 hover:bg-amber-400/20"
              >
                {gm >= 1000 ? `${gm / 1000} kg` : `${gm}g`}
              </button>
            ))}
          </div>

          {showPrices && rate > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[20, 50, 100, 200].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => updateFromPrice(String(amt))}
                  className="rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-200 hover:bg-emerald-400/20"
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2.5 text-sm font-bold">
            <span>
              {formatQty(parsedKg)} kg ({Math.round(parsedKg * 1000)}g)
            </span>
            {showPrices && rate > 0 && (
              <span className="text-amber-300">
                ₹{Number.isFinite(parsedPrice) ? Number(parsedPrice.toFixed(2)) : 0}
              </span>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-bold text-slate-300"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={!isValid}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              কার্টে যোগ করুন
            </button>
          </div>
        </div>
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
  const [stockFilter, setStockFilter] = useState('ALL');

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

  const shopFeatures = useMemo(() => {
    const raw =
      activeShop?.features && typeof activeShop.features === 'object'
        ? activeShop.features
        : {};
    const bType = normalizeBusinessType(activeShop?.business_type);
    const isBike = bType === 'bike_parts';
    const isGrocery = bType === 'grocery';
    const isStationery = bType === 'stationery';
    return {
      businessType: bType,
      enableWeightBilling: Boolean(raw.enable_weight_billing ?? isGrocery),
      enablePackBilling: Boolean(
        raw.enable_pack_billing ?? (isGrocery || isStationery)
      ),
      enableBikeModel: Boolean(raw.enable_bike_model ?? isBike),
      catalogEnabled: raw.catalog_enabled !== false,
      catalogOrdersEnabled: raw.catalog_orders_enabled !== false,
      catalogShowPrices: raw.catalog_show_prices !== false,
      catalogShowStockQty: Boolean(raw.catalog_show_stock_qty),
      advanceMode: ['off', 'min_amount', 'all'].includes(
        raw.catalog_advance_mode
      )
        ? raw.catalog_advance_mode
        : 'off',
      advanceMinOrder: Math.max(0, Number(raw.catalog_advance_min_order || 0)),
      advanceType:
        raw.catalog_advance_type === 'percent' ? 'percent' : 'fixed',
      advanceValue: Math.max(0, Number(raw.catalog_advance_value || 0)),
      shopUpiId: String(raw.shop_upi_id || '').trim(),
    };
  }, [activeShop]);

  const meta = useMemo(
    () => getCatalogMeta(shopFeatures.businessType),
    [shopFeatures.businessType]
  );
  const BrandIcon = meta.Icon;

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

  useEffect(() => {
    if (activeShop?.name) {
      document.title = `${activeShop.name} — Catalog`;
    } else {
      document.title = 'Customer Catalog';
    }
  }, [activeShop?.name]);

  async function loadDirectoryShops() {
    setLoadingDirectory(true);
    const { data, error } = await supabase
      .from('shops')
      .select('id, slug, name, phone, address, business_type, features')
      .order('name', { ascending: true });

    if (!error && Array.isArray(data)) {
      const visible = data.filter((s) => {
        const f = s.features && typeof s.features === 'object' ? s.features : {};
        return f.catalog_enabled !== false;
      });
      setDirectoryShops(visible);
    }
    setLoadingDirectory(false);
  }

  async function loadShopInfo() {
    const target = queryShopParam || authShopId;
    if (!target) {
      setCatalogShop(null);
      await loadDirectoryShops();
      return;
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        String(target)
      );

    const query = supabase
      .from('shops')
      .select('id, slug, name, phone, address, business_type, features');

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
    if (!shopFilterId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('public_parts_catalog')
      .select('*')
      .eq('shop_id', shopFilterId)
      .order('name', { ascending: true });

    if (!error && data) {
      setItems(data);
    } else {
      setItems([]);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadShopInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authShopId, queryShopParam]);

  useEffect(() => {
    if (!activeShopId) {
      setItems([]);
      setLoading(false);
      return;
    }
    loadCatalog(activeShopId);

    const channel = supabase
      .channel(`catalog-live-${activeShopId}`)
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
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory)
        return false;

      if (!q) return true;
      const hay =
        `${item.name || ''} ${item.brand || ''} ${item.bike_model || ''} ${item.barcode || ''} ${item.category || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search, selectedCategory, stockFilter]);

  const totalCartLines = orderCart.length;

  const estimatedTotal = useMemo(
    () =>
      Number(
        orderCart
          .reduce((sum, row) => sum + Number(row.line_total || 0), 0)
          .toFixed(2)
      ),
    [orderCart]
  );

  const advanceRequiredAmount = useMemo(() => {
    if (
      !shopFeatures.catalogOrdersEnabled ||
      !shopFeatures.catalogShowPrices ||
      orderCart.length === 0
    ) {
      return 0;
    }
    if (
      shopFeatures.advanceMode === 'off' ||
      shopFeatures.advanceValue <= 0 ||
      !shopFeatures.shopUpiId
    ) {
      return 0;
    }
    if (
      shopFeatures.advanceMode === 'min_amount' &&
      estimatedTotal < shopFeatures.advanceMinOrder
    ) {
      return 0;
    }
    const calc =
      shopFeatures.advanceType === 'percent'
        ? Math.round(
            (estimatedTotal * Math.min(100, shopFeatures.advanceValue)) / 100
          )
        : Math.round(shopFeatures.advanceValue);
    return Math.max(0, Math.min(Math.round(estimatedTotal), calc));
  }, [
    shopFeatures.catalogOrdersEnabled,
    shopFeatures.catalogShowPrices,
    shopFeatures.advanceMode,
    shopFeatures.advanceMinOrder,
    shopFeatures.advanceType,
    shopFeatures.advanceValue,
    shopFeatures.shopUpiId,
    orderCart.length,
    estimatedTotal,
  ]);

  const upiPayUri = useMemo(() => {
    if (advanceRequiredAmount <= 0 || !shopFeatures.shopUpiId) return '';
    const params = new URLSearchParams({
      pa: shopFeatures.shopUpiId,
      pn: ownerName,
      am: String(advanceRequiredAmount),
      cu: 'INR',
      tn: `Order advance - ${ownerName}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [advanceRequiredAmount, shopFeatures.shopUpiId, ownerName]);

  const upiQrUrl = useMemo(() => {
    if (!upiPayUri) return '';
    return `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
      upiPayUri
    )}`;
  }, [upiPayUri]);

  function addItemToOrderCart(item) {
    setOrderError('');
    setOrderSuccess('');
    const isWeightItem =
      shopFeatures.enableWeightBilling && item.unit_type === 'weight';
    if (isWeightItem) {
      setWeightItem(item);
      return;
    }
    const unitPrice = Number(item.retail_price ?? 0);
    setOrderCart((prev) => {
      const key = `${item.id}:pcs`;
      const idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) {
        const nextQty = Number(prev[idx].qty) + 1;
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          qty: nextQty,
          line_total: Number((unitPrice * nextQty).toFixed(2)),
        };
        return next;
      }
      return [
        ...prev,
        {
          cart_key: key,
          part_id: item.id,
          name: item.name,
          display_name: item.name,
          bike_model: shopFeatures.enableBikeModel
            ? item.bike_model || 'Universal'
            : '',
          sku: item.barcode || item.sku || '',
          unit_price: unitPrice,
          qty: 1,
          unit_label: 'pcs',
          line_total: unitPrice,
          is_weight: false,
          is_pack: false,
        },
      ];
    });
    setDrawerOpen(true);
  }

  function addPackToOrderCart(item) {
    const packMeta = getPackMeta(item);
    if (!packMeta) return;
    setOrderError('');
    setOrderSuccess('');
    const isWeight =
      shopFeatures.enableWeightBilling && item.unit_type === 'weight';
    const baseUnit = isWeight ? 'kg' : 'pcs';
    const key = `${item.id}:pack:${packMeta.packUnit}`;
    setOrderCart((prev) => {
      const idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) {
        const nextPacks = Number(prev[idx].pack_count || 1) + 1;
        const nextBaseQty = Number((nextPacks * packMeta.packSize).toFixed(3));
        const nextTotal = Number((nextPacks * packMeta.packPrice).toFixed(2));
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          pack_count: nextPacks,
          qty: nextBaseQty,
          line_total: nextTotal,
          display_name: `${item.name} (${nextPacks} ${packMeta.packUnit} = ${formatQty(nextBaseQty)} ${baseUnit})`,
        };
        return next;
      }
      const baseQty = packMeta.packSize;
      return [
        ...prev,
        {
          cart_key: key,
          part_id: item.id,
          name: item.name,
          display_name: `${item.name} (1 ${packMeta.packUnit} = ${formatQty(baseQty)} ${baseUnit})`,
          bike_model: '',
          sku: item.barcode || item.sku || '',
          unit_price: Number((packMeta.packPrice / baseQty).toFixed(2)),
          qty: baseQty,
          pack_count: 1,
          pack_unit: packMeta.packUnit,
          pack_size: packMeta.packSize,
          pack_price: packMeta.packPrice,
          base_unit: baseUnit,
          unit_label: packMeta.packUnit,
          line_total: packMeta.packPrice,
          is_weight: isWeight,
          is_pack: true,
        },
      ];
    });
    setDrawerOpen(true);
  }

  function handleConfirmWeightItem({ kg, unitPrice }) {
    if (!weightItem) return;
    const item = weightItem;
    const key = `${item.id}:kg`;
    setOrderCart((prev) => {
      const idx = prev.findIndex((r) => r.cart_key === key);
      if (idx > -1) {
        const nextQty = Number((Number(prev[idx].qty || 0) + kg).toFixed(3));
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          qty: nextQty,
          unit_price: unitPrice,
          line_total: Number((unitPrice * nextQty).toFixed(2)),
        };
        return next;
      }
      return [
        ...prev,
        {
          cart_key: key,
          part_id: item.id,
          name: item.name,
          display_name: item.name,
          bike_model: '',
          sku: item.barcode || item.sku || '',
          unit_price: unitPrice,
          qty: kg,
          unit_label: 'kg',
          line_total: Number((unitPrice * kg).toFixed(2)),
          is_weight: true,
          is_pack: false,
        },
      ];
    });
    setWeightItem(null);
    setDrawerOpen(true);
  }

  function updateOrderCartRow(cartKey, delta) {
    setOrderCart((prev) =>
      prev
        .map((row) => {
          if (row.cart_key !== cartKey) return row;
          if (row.is_pack) {
            const nextPacks = Number(row.pack_count || 1) + delta;
            if (nextPacks <= 0) return null;
            const nextBaseQty = Number(
              (nextPacks * Number(row.pack_size || 1)).toFixed(3)
            );
            const nextTotal = Number(
              (nextPacks * Number(row.pack_price || 0)).toFixed(2)
            );
            return {
              ...row,
              pack_count: nextPacks,
              qty: nextBaseQty,
              line_total: nextTotal,
              display_name: `${row.name} (${nextPacks} ${row.pack_unit} = ${formatQty(nextBaseQty)} ${row.base_unit})`,
            };
          }
          const step = row.is_weight ? 0.25 : 1;
          const nextQty = Number((Number(row.qty || 0) + delta * step).toFixed(3));
          if (nextQty <= 0) return null;
          return {
            ...row,
            qty: nextQty,
            line_total: Number((Number(row.unit_price || 0) * nextQty).toFixed(2)),
          };
        })
        .filter(Boolean)
    );
  }

  async function handleCopyUpi() {
    if (!shopFeatures.shopUpiId) return;
    try {
      await navigator.clipboard.writeText(shopFeatures.shopUpiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {}
  }

  async function handleSubmitOrder(e) {
    e.preventDefault();
    setOrderError('');
    setOrderSuccess('');

    const cleanName = toTitleCase(customerName);
    const cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(0, 10);
    const cleanUtr = String(utrRef || '').trim();

    if (orderCart.length === 0) {
      setOrderError(`অর্ডার পাঠানোর আগে অন্তত ১টি ${meta.itemWord} কার্টে যোগ করুন।`);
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
    if (advanceRequiredAmount > 0 && cleanUtr.length < 6) {
      setOrderError(
        `অগ্রিম ₹${advanceRequiredAmount} UPI পেমেন্ট করে তার UTR / Transaction ID লিখুন।`
      );
      return;
    }

    const orderRefId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ORD-${Date.now()}`;

    const advanceNote =
      advanceRequiredAmount > 0
        ? `[অগ্রিম ₹${advanceRequiredAmount} | UTR: ${cleanUtr}]`
        : '';
    const mergedNotes = [advanceNote, customerNote.trim()]
      .filter(Boolean)
      .join(' • ');

    setSubmittingOrder(true);
    try {
      const cleanItems = orderCart.map((row) => ({
        part_id: row.part_id,
        name: row.name,
        display_name: row.display_name || row.name,
        bike_model: row.bike_model || '',
        sku: row.sku || '',
        unit_price: row.unit_price,
        qty: row.qty,
        unit_label: row.unit_label || 'pcs',
        line_total: row.line_total,
      }));

      const payload = {
        id: orderRefId,
        customer_name: cleanName,
        customer_phone: cleanPhone,
        notes: mergedNotes || null,
        items: cleanItems,
        estimated_total: shopFeatures.catalogShowPrices ? estimatedTotal : 0,
        status: 'pending',
      };
      if (activeShopId) payload.shop_id = activeShopId;

      const { error: insErr } = await supabase
        .from('customer_orders')
        .insert([payload]);

      if (insErr) throw insErr;

      setOrderSuccess(
        `অর্ডার #${String(orderRefId).slice(0, 8)} জমা হয়েছে!${
          advanceRequiredAmount > 0
            ? ` (অগ্রিম ₹${advanceRequiredAmount} যাচাই করে দোকান কনফার্ম করবে)`
            : ' দোকান থেকে কনফার্ম করা হবে।'
        }`
      );
      setOrderCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerNote('');
      setUtrRef('');
      setDrawerOpen(false);
    } catch (err) {
      setOrderError(err?.message || 'অর্ডার জমা দেওয়া যায়নি।');
    } finally {
      setSubmittingOrder(false);
    }
  }

  if (!queryShopParam && !authShopId) {
    return (
      <div className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100">
        <div className="mx-auto max-w-4xl">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40">
              <Store className="h-7 w-7 text-amber-400" />
            </div>
            <h1 className="text-2xl font-extrabold text-white">দোকান বাছুন</h1>
            <p className="mt-1 text-sm text-slate-400">
              যে দোকানের পণ্য দেখতে চান, তার ওপর ক্লিক করুন।
            </p>
          </div>

          {loadingDirectory ? (
            <p className="text-center text-sm text-slate-400">লোড হচ্ছে...</p>
          ) : directoryShops.length === 0 ? (
            <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-8 text-center text-sm text-slate-400">
              এখন কোনো দোকানের অনলাইন ক্যাটালগ চালু নেই।
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {directoryShops.map((s) => {
                const sm = getCatalogMeta(normalizeBusinessType(s.business_type));
                const Icon = sm.Icon;
                const linkSlug = s.slug || s.id;
                return (
                  <Link
                    key={s.id}
                    to={`/catalog/${linkSlug}`}
                    className="group flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-amber-400/50 hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/30">
                        <Icon className="h-6 w-6 text-amber-400" />
                      </div>
                      <div>
                        <p className="text-base font-bold text-white">{s.name}</p>
                        <p className="text-xs text-slate-400">
                          {sm.subtitle.split('•')[0].trim()}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-5 w-5 text-slate-500 transition group-hover:translate-x-1 group-hover:text-amber-400" />
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (activeShop && !shopFeatures.catalogEnabled) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 ring-1 ring-rose-500/30">
            <BrandIcon className="h-7 w-7 text-rose-300" />
          </div>
          <h1 className="text-xl font-bold text-white">{ownerName}</h1>
          <p className="mt-2 text-sm text-slate-300">
            এই দোকানের অনলাইন ক্যাটালগ এখন সাময়িকভাবে বন্ধ আছে।
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {ownerPhoneTel && (
              <a
                href={ownerPhoneTel}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950"
              >
                <Phone className="h-4 w-4" /> কল করুন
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
        </div>
      </div>
    );
  }

  const inquiryText = `নমস্কার, আমি ক্যাটালগে এই ${meta.itemWord}টি খুঁজে পাইনি: ${search || meta.itemWord}। স্টকে আছে কি?`;
  const whatsappInquiryUrl = ownerWhatsApp
    ? `${ownerWhatsApp}?text=${encodeURIComponent(inquiryText)}`
    : '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40">
              <BrandIcon className="h-6 w-6 text-amber-400" />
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
              <p className="text-xs text-slate-400">{meta.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {shopFeatures.catalogOrdersEnabled && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                <ShoppingCart className="h-4 w-4" />
                অর্ডার কার্ট ({totalCartLines})
              </button>
            )}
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
                placeholder={meta.searchPlaceholder}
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
                {meta.notFoundTitle}
              </h2>
              <p className="mx-auto mt-2 max-w-lg text-sm text-slate-300">
                চিন্তা নেই—{ownerName}-কে সরাসরি ফোন করুন বা WhatsApp-এ মেসেজ দিন,
                আমরা স্টক বা অর্ডার মিলিয়ে জানিয়ে দেব।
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
                {(search ||
                  selectedCategory !== 'ALL' ||
                  stockFilter !== 'ALL') && (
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
                const canShowQty =
                  shopFeatures.catalogShowStockQty ||
                  Boolean(item.show_stock_in_catalog);
                const isWeight =
                  shopFeatures.enableWeightBilling &&
                  item.unit_type === 'weight';
                const packMeta = shopFeatures.enablePackBilling
                  ? getPackMeta(item)
                  : null;
                const isOut = qty <= 0;
                const isLow = qty > 0 && qty <= 2;
                const itemWaText = `নমস্কার, "${item.name}"${
                  shopFeatures.enableBikeModel && item.bike_model
                    ? ` (${item.bike_model})`
                    : ''
                } কি এখন পাওয়া যাবে?`;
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
                          {item.brand || 'Generic'} •{' '}
                          {item.category || meta.defaultCategory}
                        </span>

                        {isOut ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30">
                            <XCircle className="h-3.5 w-3.5" /> Out of Stock
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30">
                            <AlertTriangle className="h-3.5 w-3.5" />{' '}
                            {canShowQty
                              ? `মাত্র ${formatQty(qty)}${isWeight ? ' kg' : 'টি'} বাকি`
                              : 'Low Stock'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                            <PackageCheck className="h-3.5 w-3.5" />{' '}
                            {canShowQty
                              ? `স্টক: ${formatQty(qty)}${isWeight ? ' kg' : ' pcs'}`
                              : 'In Stock'}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-white">
                          {item.name}
                        </h3>
                        {isWeight && (
                          <span className="rounded-md bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            ওজন (kg)
                          </span>
                        )}
                      </div>

                      {shopFeatures.enableBikeModel && item.bike_model && (
                        <p className="mt-1 text-xs text-slate-400">
                          মডেল: {item.bike_model}
                        </p>
                      )}

                      {packMeta && (
                        <p className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-200 ring-1 ring-indigo-400/30">
                          <Package className="h-3 w-3" />1 {packMeta.packUnit} ={' '}
                          {formatQty(packMeta.packSize)}{' '}
                          {isWeight ? 'kg' : 'pcs'}
                          {shopFeatures.catalogShowPrices
                            ? ` • ₹${packMeta.packPrice}`
                            : ''}
                        </p>
                      )}
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
                      <div>
                        {shopFeatures.catalogShowPrices ? (
                          <>
                            <p className="text-[11px] text-slate-400">
                              আনুমানিক দাম
                            </p>
                            <p className="text-lg font-extrabold text-amber-300">
                              {item.retail_price
                                ? `₹${item.retail_price}${isWeight ? '/kg' : ''}`
                                : 'ফোনে জেনে নিন'}
                            </p>
                          </>
                        ) : (
                          <p className="text-xs font-semibold text-slate-300">
                            দাম জানতে যোগাযোগ করুন
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {shopFeatures.catalogOrdersEnabled && packMeta && (
                          <button
                            type="button"
                            onClick={() => addPackToOrderCart(item)}
                            className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/20 px-2.5 py-2 text-xs font-bold text-indigo-200 ring-1 ring-indigo-400/40 transition hover:bg-indigo-500/30"
                          >
                            <Package className="h-3.5 w-3.5" />1 {packMeta.packUnit}
                          </button>
                        )}
                        {shopFeatures.catalogOrdersEnabled && (
                          <button
                            type="button"
                            onClick={() => addItemToOrderCart(item)}
                            className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
                          >
                            {isWeight ? (
                              <>
                                <Scale className="h-3.5 w-3.5" /> ওজন/দাম
                              </>
                            ) : (
                              <>
                                <Plus className="h-3.5 w-3.5" /> অর্ডার
                              </>
                            )}
                          </button>
                        )}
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
              {meta.footerTitle}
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

      {drawerOpen && shopFeatures.catalogOrdersEnabled && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitOrder}
            className="flex h-full w-full max-w-md flex-col justify-between border-l border-white/10 bg-slate-900 p-5 text-slate-100 shadow-2xl"
          >
            <div className="space-y-4 overflow-y-auto pr-1">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h2 className="text-base font-bold text-white">
                  অর্ডার কার্ট ({totalCartLines})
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
                  {meta.emptyCartText}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {orderCart.map((row) => (
                    <div
                      key={row.cart_key}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/60 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-white">
                          {row.display_name || row.name}
                        </p>
                        {shopFeatures.catalogShowPrices ? (
                          <p className="text-xs text-slate-400">
                            {row.is_pack
                              ? `₹${row.pack_price}/${row.pack_unit} × ${row.pack_count} = ₹${row.line_total}`
                              : `₹${row.unit_price}${row.is_weight ? '/kg' : ''} × ${formatQty(row.qty)}${row.is_weight ? ' kg' : ''} = ₹${row.line_total}`}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-400">
                            পরিমাণ:{' '}
                            {row.is_pack
                              ? `${row.pack_count} ${row.pack_unit}`
                              : `${formatQty(row.qty)}${row.is_weight ? ' kg' : ' pcs'}`}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateOrderCartRow(row.cart_key, -1)}
                          className="rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[2.2rem] text-center text-xs font-bold">
                          {row.is_pack
                            ? row.pack_count
                            : formatQty(row.qty)}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateOrderCartRow(row.cart_key, 1)}
                          className="rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOrderCart((prev) =>
                              prev.filter((r) => r.cart_key !== row.cart_key)
                            )
                          }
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
                      setCustomerPhone(
                        e.target.value.replace(/\D/g, '').slice(0, 10)
                      )
                    }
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

                {advanceRequiredAmount > 0 && (
                  <div className="space-y-2.5 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                      <IndianRupee className="h-4 w-4 shrink-0" />
                      <span>
                        অর্ডার কনফার্ম করতে ₹{advanceRequiredAmount} অগ্রিম UPI দিন
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs">
                      <span className="truncate font-semibold text-white">
                        {shopFeatures.shopUpiId}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2 py-1 font-bold text-amber-300"
                      >
                        {copiedUpi ? (
                          <>
                            <Check className="h-3 w-3" /> কপি হয়েছে
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> কপি
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-col items-center gap-2 rounded-xl bg-white p-2.5">
                      <img
                        src={upiQrUrl}
                        alt="UPI QR"
                        className="h-36 w-36 rounded-lg"
                      />
                      <a
                        href={upiPayUri}
                        className="w-full rounded-xl bg-blue-600 py-2 text-center text-xs font-bold text-white"
                      >
                        PhonePe / GPay / Paytm-এ ₹{advanceRequiredAmount} দিন
                      </a>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-amber-100">
                        পেমেন্ট করার পর UTR / Transaction ID লিখুন *
                      </label>
                      <input
                        type="text"
                        required
                        value={utrRef}
                        onChange={(e) => setUtrRef(e.target.value)}
                        placeholder="যেমন: 412345678901"
                        className="w-full rounded-xl border border-amber-400/50 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
              {shopFeatures.catalogShowPrices && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-400">আনুমানিক মোট:</span>
                  <strong className="text-lg text-amber-300">
                    ₹{estimatedTotal}
                  </strong>
                </div>
              )}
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

      {weightItem && (
        <CatalogWeightPriceModal
          item={weightItem}
          showPrices={shopFeatures.catalogShowPrices}
          showStockQty={
            shopFeatures.catalogShowStockQty ||
            Boolean(weightItem.show_stock_in_catalog)
          }
          onClose={() => setWeightItem(null)}
          onConfirm={handleConfirmWeightItem}
        />
      )}
    </div>
  );
}
