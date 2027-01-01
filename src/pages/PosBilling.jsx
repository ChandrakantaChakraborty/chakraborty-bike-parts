import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  Contact,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  ShoppingCart,
  Star,
  Trash2,
  X,
  ImagePlus,
  ShieldCheck,
} from 'lucide-react';
import { logActivity } from '../services/auditService';
import {
  buildBillTextMessage,
  createBrandedBillImageBlob,
  createBrandedBillPdfBlob,
  openWhatsAppText,
  shareFileOrFallback,
} from '../services/whatsappShareService';

function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function getPosLabels(businessType) {
  switch (businessType) {
    case 'grocery':
      return {
        selectTitle: 'পণ্য নির্বাচন',
        searchPlaceholder: 'পণ্যের নাম, কোড বা বারকোড খুঁজুন...',
        emptyList: 'কোনো পণ্য পাওয়া যায়নি।',
        customerPlaceholder: 'যেমন: Raju Das',
      };
    case 'stationery':
      return {
        selectTitle: 'আইটেম নির্বাচন',
        searchPlaceholder: 'আইটেমের নাম, কোড বা বারকোড খুঁজুন...',
        emptyList: 'কোনো আইটেম পাওয়া যায়নি।',
        customerPlaceholder: 'যেমন: Suman Roy',
      };
    default:
      return {
        selectTitle: 'পার্টস নির্বাচন',
        searchPlaceholder: 'পার্টসের নাম, নম্বর বা বারকোড খুঁজুন...',
        emptyList: 'কোনো পার্টস পাওয়া যায়নি।',
        customerPlaceholder: 'যেমন: Raju Garage',
      };
  }
}

function getPackMeta(part, unitPrice) {
  const packUnit = String(part?.pack_unit || '').trim();
  const packSize = Number(part?.pack_size || 0);
  if (!packUnit || !Number.isFinite(packSize) || packSize <= 0) return null;
  const customPrice = Number(part?.pack_price || 0);
  const packPrice =
    Number.isFinite(customPrice) && customPrice > 0
      ? Number(customPrice.toFixed(2))
      : Number((Number(unitPrice || 0) * packSize).toFixed(2));
  return { packUnit, packSize, packPrice };
}

function getCartBaseQtyForPart(cartList, partId) {
  return cartList.reduce((sum, item) => {
    if (String(item.part.id) !== String(partId)) return sum;
    const qtyNum = Number(item.qty || 0);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) return sum;
    if (item.isPack) return sum + qtyNum * Number(item.packSize || 1);
    return sum + qtyNum;
  }, 0);
}

function printBillReceipt(bill, shopInfo, paperSize = '58mm') {
  const is80 = paperSize === '80mm';
  const pageW = is80 ? '80mm' : '58mm';
  const bodyW = is80 ? '74mm' : '54mm';
  const dateStr = bill.createdAt
    ? new Date(bill.createdAt).toLocaleString('en-IN')
    : new Date().toLocaleString('en-IN');

  const rowsHtml = (bill.items || [])
    .map((it) => {
      const qtyStr = formatQty(it.qty);
      const priceStr = Number(it.unit_price || 0).toFixed(2);
      const totalStr = Number(it.line_total || 0).toFixed(2);
      return `
        <tr>
          <td colspan="3" style="padding-top:4px;font-weight:700;">${escapeHtml(it.part_name || 'Item')}</td>
        </tr>
        <tr style="border-bottom:1px dotted #aaa;">
          <td style="padding-bottom:4px;color:#333;">${escapeHtml(qtyStr)} × ₹${escapeHtml(priceStr)}</td>
          <td></td>
          <td style="padding-bottom:4px;text-align:right;font-weight:700;">₹${escapeHtml(totalStr)}</td>
        </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(bill.billNumber || 'Bill')}</title>
  <style>
    @page { size: ${pageW} auto; margin: 2mm; }
    * { box-sizing: border-box; }
    body {
      width: ${bodyW};
      margin: 0 auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: ${is80 ? '12px' : '11px'};
      color: #000;
      line-height: 1.35;
    }
    .center { text-align: center; }
    .line { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    .row { display: flex; justify-content: space-between; margin: 2px 0; }
    .bold { font-weight: 700; }
  </style>
</head>
<body>
  <div class="center">
    <div style="font-size:${is80 ? '16px' : '14px'};font-weight:800;">${escapeHtml(shopInfo?.name || 'Shop')}</div>
    ${shopInfo?.ownerPhone ? `<div>Ph: ${escapeHtml(shopInfo.ownerPhone)}</div>` : ''}
  </div>
  <div class="line"></div>
  <div class="row"><span>Bill:</span><span class="bold">${escapeHtml(bill.billNumber || '-')}</span></div>
  <div class="row"><span>Date:</span><span>${escapeHtml(dateStr)}</span></div>
  <div class="row"><span>Customer:</span><span>${escapeHtml(bill.customerName || 'Walk-in')}</span></div>
  ${bill.customerPhone ? `<div class="row"><span>Phone:</span><span>${escapeHtml(bill.customerPhone)}</span></div>` : ''}
  <div class="line"></div>
  <table>${rowsHtml}</table>
  <div class="line"></div>
  <div class="row bold"><span>Total:</span><span>₹${Number(bill.totalAmount || 0).toFixed(2)}</span></div>
  ${Number(bill.discountAmount || 0) > 0 ? `<div class="row"><span>Discount:</span><span>-₹${Number(bill.discountAmount).toFixed(2)}</span></div>` : ''}
  <div class="row"><span>Paid:</span><span>₹${Number(bill.paidAmount || 0).toFixed(2)}</span></div>
  ${Number(bill.dueAmount || 0) > 0 ? `<div class="row bold"><span>Due:</span><span>₹${Number(bill.dueAmount).toFixed(2)}</span></div>` : ''}
  <div class="line"></div>
  <div class="center" style="margin-top:6px;">ধন্যবাদ! আবার আসবেন।</div>
</body>
</html>`;

  const printWin = window.open('', '_blank', 'width=400,height=650');
  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      try {
        printWin.print();
      } catch {}
    }, 250);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => iframe.remove(), 1000);
      }
    }, 250);
  }
}

function TwoWayWeightPriceModal({ part, ratePerKg, onClose, onConfirm }) {
  const maxStock = Number(part?.current_stock ?? part?.stock_qty ?? 0);
  const safeRate = Math.max(0, Number(ratePerKg || 0));

  const [kgInput, setKgInput] = useState('1');
  const [gramInput, setGramInput] = useState('1000');
  const [priceInput, setPriceInput] = useState(
    safeRate > 0 ? String(Number(safeRate.toFixed(2))) : ''
  );

  const parsedKg = Number(kgInput || 0);
  const parsedPrice = Number(priceInput || 0);
  const isOverStock = maxStock > 0 && parsedKg > maxStock;
  const isValid = parsedKg > 0 && safeRate > 0 && !isOverStock;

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
    setPriceInput(String(Number((kg * safeRate).toFixed(2))));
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
    setPriceInput(String(Number((kg * safeRate).toFixed(2))));
  };

  const updateFromPrice = (rawVal) => {
    setPriceInput(rawVal);
    if (rawVal === '') {
      setKgInput('');
      setGramInput('');
      return;
    }
    const amt = parseFloat(rawVal);
    if (!Number.isFinite(amt) || amt < 0 || safeRate <= 0) return;
    const kg = Number((amt / safeRate).toFixed(3));
    setKgInput(String(kg));
    setGramInput(String(Math.round(kg * 1000)));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isValid) return;
    const finalKg = Number(parsedKg.toFixed(3));
    const finalTotal = Number((finalKg * safeRate).toFixed(2));
    onConfirm({
      qty: finalKg,
      unitPrice: safeRate,
      lineTotal: finalTotal,
      unitLabel: 'kg',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-600" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {part?.part_name || part?.name}
              </h3>
              <p className="text-xs font-semibold text-slate-500">
                দর: <strong className="text-blue-700">₹{safeRate}/kg</strong> • স্টক:{' '}
                <strong>{formatQty(maxStock)} kg</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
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
              className="w-full rounded-xl border-2 border-blue-300 bg-blue-50/40 px-3 py-2.5 text-lg font-extrabold text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                ওজন (kg)
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                inputMode="decimal"
                value={kgInput}
                onChange={(e) => updateFromKg(e.target.value)}
                placeholder="যেমন: 0.5"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                ওজন (গ্রাম)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                inputMode="numeric"
                value={gramInput}
                onChange={(e) => updateFromGrams(e.target.value)}
                placeholder="যেমন: 500"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap gap-1.5">
              {[100, 250, 500, 1000, 2000].map((gm) => (
                <button
                  key={gm}
                  type="button"
                  onClick={() => updateFromGrams(String(gm))}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100"
                >
                  {gm >= 1000 ? `${gm / 1000} kg` : `${gm}g`}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[10, 20, 50, 100, 200].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => updateFromPrice(String(amt))}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100"
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          </div>

          {isOverStock && (
            <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">
              স্টক আছে মাত্র {formatQty(maxStock)} kg!
            </p>
          )}

          <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-extrabold text-slate-900">
            <span>
              {formatQty(parsedKg)} kg ({Math.round(parsedKg * 1000)}g)
            </span>
            <span className="text-blue-700">
              ₹{Number.isFinite(parsedPrice) ? Number(parsedPrice.toFixed(2)) : 0}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={!isValid}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              কার্টে যোগ করুন
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default function PosBilling() {
  const auth = useAuth?.() || {};
  const shop = auth.shop || null;
  const shopId = auth.shopId || shop?.id || null;
  const businessType = auth.businessType || shop?.business_type || 'bike_parts';
  const shopFeatures = useMemo(() => {
    const raw =
      shop?.features && typeof shop.features === 'object' ? shop.features : {};
    const isBike = businessType === 'bike_parts';
    const isGrocery = businessType === 'grocery';
    const isStationery = businessType === 'stationery';
    const base = auth.shopFeatures || {};
    return {
      businessType,
      fastSelection: Boolean(
        base.fastSelection ?? raw.fast_selection ?? (isGrocery || isStationery)
      ),
      enableWeightBilling: Boolean(
        base.enableWeightBilling ?? raw.enable_weight_billing ?? isGrocery
      ),
      enablePackBilling: Boolean(
        base.enablePackBilling ??
          raw.enable_pack_billing ??
          (isGrocery || isStationery)
      ),
      enableMechanicRate: Boolean(
        base.enableMechanicRate ?? raw.enable_mechanic_rate ?? isBike
      ),
      enableBikeModel: Boolean(
        base.enableBikeModel ?? raw.enable_bike_model ?? isBike
      ),
      enableRackLocation: Boolean(
        base.enableRackLocation ??
          raw.enable_rack_location ??
          (isBike || isStationery)
      ),
    };
  }, [auth.shopFeatures, businessType, shop?.features]);

  const labels = useMemo(() => getPosLabels(businessType), [businessType]);

  const shopDisplayName = shop?.name || shop?.shop_name || 'Shop';
  const shopBrandPayload = {
    name: shopDisplayName,
    englishName: String(shopDisplayName).toUpperCase(),
    ownerPhone: shop?.phone || shop?.owner_phone || '',
  };

  const [parts, setParts] = useState([]);
  const [loadingParts, setLoadingParts] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [posViewTab, setPosViewTab] = useState('fast');
  const [customerType, setCustomerType] = useState('retail');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paidInput, setPaidInput] = useState('');
  const [sellOnDue, setSellOnDue] = useState(false);
  const [adminPinApproved, setAdminPinApproved] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [weightTargetPart, setWeightTargetPart] = useState(null);
  const [cart, setCart] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [sharingType, setSharingType] = useState('');
  const [lastCreatedBill, setLastCreatedBill] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [customerDueAlert, setCustomerDueAlert] = useState(null);
  const [checkingDue, setCheckingDue] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);

  const [customerOrders, setCustomerOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [showOrdersPanel, setShowOrdersPanel] = useState(false);
  const [orderFilter, setOrderFilter] = useState('pending');
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [updatingOrderId, setUpdatingOrderId] = useState(null);

  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const scannerRef = useRef(null);
  const isMountedRef = useRef(true);
  const scanLockRef = useRef(false);
  const fileInputRef = useRef(null);
  const customerBoxRef = useRef(null);
  const scannerContainerId = 'pos-qr-scanner';

  useEffect(() => {
    if (!shopFeatures.enableMechanicRate && customerType === 'mechanic') {
      setCustomerType('retail');
    }
  }, [shopFeatures.enableMechanicRate, customerType]);

  const loadParts = useCallback(async () => {
    if (!shopId) {
      setParts([]);
      setLoadingParts(false);
      return;
    }
    setLoadingParts(true);
    setError('');
    const { data, error: fetchError } = await supabase
      .from('parts')
      .select('*')
      .eq('shop_id', shopId)
      .order('part_name', { ascending: true });
    if (fetchError) {
      setError(fetchError.message || 'আইটেম লোড করা যায়নি');
      setParts([]);
    } else {
      setParts(data || []);
    }
    setLoadingParts(false);
  }, [shopId]);

  const loadCustomerOrders = useCallback(async () => {
    if (!shopId) {
      setCustomerOrders([]);
      setLoadingOrders(false);
      return;
    }
    setLoadingOrders(true);
    const { data, error: ordErr } = await supabase
      .from('customer_orders')
      .select('*')
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false })
      .limit(40);

    if (ordErr) {
      setError((prev) => prev || `Customer orders লোড হয়নি: ${ordErr.message}`);
      setCustomerOrders([]);
    } else {
      setCustomerOrders(data || []);
    }
    setLoadingOrders(false);
  }, [shopId]);

  const stopScanner = useCallback(async () => {
    const activeScanner = scannerRef.current;
    scannerRef.current = null;
    scanLockRef.current = false;
    await stopSafeScanner(activeScanner);
    if (isMountedRef.current) {
      setScanning(false);
      setStartingCamera(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    loadParts();
    loadCustomerOrders();

    const channel = supabase
      .channel(`pos-customer-orders-live-${shopId || 'none'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'customer_orders' },
        () => loadCustomerOrders()
      )
      .subscribe();

    const handleVisibilityChange = () => {
      if (document.hidden) stopScanner();
    };
    const handleOutsideClick = (e) => {
      if (customerBoxRef.current && !customerBoxRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      isMountedRef.current = false;
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('mousedown', handleOutsideClick);
      stopSafeScanner(scannerRef.current);
      scannerRef.current = null;
    };
  }, [loadCustomerOrders, loadParts, shopId, stopScanner]);

  const handlePickFromContacts = async () => {
    setError('');
    setMessage('');
    if (!shopId) return;

    if (navigator.contacts && typeof navigator.contacts.select === 'function') {
      try {
        const selected = await navigator.contacts.select(['name', 'tel'], {
          multiple: false,
        });
        if (selected?.length > 0) {
          const pickedName = toTitleCase(selected[0]?.name?.[0] || '');
          const cleanTel = normalizeIndianPhone(selected[0]?.tel?.[0] || '');
          if (pickedName) setCustomerName(pickedName);
          if (cleanTel) setCustomerPhone(cleanTel);
          return;
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    const q = customerName.trim() || customerPhone.trim();
    const { data, error: lookupErr } = await supabase
      .from('bills')
      .select('customer_name, customer_phone')
      .eq('shop_id', shopId)
      .not('customer_phone', 'is', null)
      .ilike('customer_name', q ? `%${q}%` : '%')
      .order('created_at', { ascending: false })
      .limit(1);

    if (!lookupErr && data?.length > 0 && data[0].customer_phone) {
      if (data[0].customer_name) setCustomerName(toTitleCase(data[0].customer_name));
      setCustomerPhone(normalizeIndianPhone(data[0].customer_phone));
      setMessage(
        `আগের কাস্টমার পাওয়া গেছে: ${toTitleCase(data[0].customer_name || '')} (${data[0].customer_phone})`
      );
      return;
    }

    setError(
      'নতুন কাস্টমার হলে নাম ও ১০ ডিজিটের ফোন নম্বর একবার হাতে লিখুন—পরের বার এক ক্লিকেই চলে আসবে।'
    );
  };

  const getUnitPrice = useCallback(
    (part, type = customerType) => {
      if (shopFeatures.enableMechanicRate && type === 'mechanic') {
        const mech = Number(part.mechanic_rate ?? part.mechanic_price);
        if (mech > 0) return mech;
      }
      return Number(part.retail_mrp ?? part.retail_price ?? 0);
    },
    [customerType, shopFeatures.enableMechanicRate]
  );

  const getMinUnitPrice = useCallback(
    (part, type = customerType) => {
      if (shopFeatures.enableMechanicRate && type === 'mechanic') {
        const minMech = Number(part.min_mechanic_price);
        if (Number.isFinite(minMech) && minMech > 0) return minMech;
        return getUnitPrice(part, 'mechanic');
      }
      const minRet = Number(part.min_retail_price);
      if (Number.isFinite(minRet) && minRet > 0) return minRet;
      return getUnitPrice(part, 'retail');
    },
    [customerType, getUnitPrice, shopFeatures.enableMechanicRate]
  );

  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.isPack) {
          const baseRate = getUnitPrice(item.part, customerType);
          const meta = getPackMeta(item.part, baseRate);
          const unitPrice = meta ? meta.packPrice : item.unitPrice;
          const qtyNum = Math.max(1, Number(item.qty) || 1);
          return {
            ...item,
            unitPrice,
            lineTotal: Number((unitPrice * qtyNum).toFixed(2)),
          };
        }
        const unitPrice = getUnitPrice(item.part, customerType);
        const isWeight = item.unitLabel === 'kg' || item.part.unit_type === 'weight';
        const qtyNum = isWeight
          ? Math.max(0.001, Number(item.qty) || 0.001)
          : Math.max(1, Number(item.qty) || 1);
        const lineTotal = Number((unitPrice * qtyNum).toFixed(2));
        return { ...item, unitPrice, lineTotal };
      })
    );
    setAdminPinApproved(false);
  }, [customerType, getUnitPrice]);

  useEffect(() => {
    setAdminPinApproved(false);
  }, [paidInput, cart.length]);

  const addToCart = useCallback(
    (part) => {
      setError('');
      setMessage('');
      const partLabel = part.part_name || part.name || 'Item';
      const available = Number(part.current_stock ?? part.stock_qty ?? 0);
      if (available <= 0) {
        setError(`"${partLabel}"-এর স্টক নেই (0)।`);
        return;
      }
      const unitPrice = getUnitPrice(part, customerType);
      setCart((prev) => {
        const usedBase = getCartBaseQtyForPart(prev, part.id);
        if (usedBase + 1 > available) {
          setError(`"${partLabel}"-এর সর্বোচ্চ স্টক ${formatQty(available)} আছে।`);
          return prev;
        }
        const idx = prev.findIndex(
          (x) => x.part.id === part.id && x.unitLabel === 'pcs'
        );
        if (idx > -1) {
          const currentQty = Math.max(1, Number(prev[idx].qty) || 1);
          const nextQty = currentQty + 1;
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            qty: nextQty,
            unitPrice,
            lineTotal: Number((unitPrice * nextQty).toFixed(2)),
          };
          return updated;
        }
        return [
          ...prev,
          {
            part,
            qty: 1,
            unitPrice,
            lineTotal: unitPrice,
            unitLabel: 'pcs',
            isPack: false,
          },
        ];
      });
    },
    [customerType, getUnitPrice]
  );

  const addPackToCart = useCallback(
    (part) => {
      setError('');
      setMessage('');
      const partLabel = part.part_name || part.name || 'Item';
      const unitRate = getUnitPrice(part, customerType);
      const packMeta = getPackMeta(part, unitRate);
      if (!packMeta) return;

      const available = Number(part.current_stock ?? part.stock_qty ?? 0);
      const baseUnit =
        shopFeatures.enableWeightBilling && part.unit_type === 'weight'
          ? 'kg'
          : 'pcs';
      const labelKey = `pack:${packMeta.packUnit}`;

      setCart((prev) => {
        const usedBase = getCartBaseQtyForPart(prev, part.id);
        if (usedBase + packMeta.packSize > available) {
          setError(
            `"${partLabel}"-এর ১ ${packMeta.packUnit} (${packMeta.packSize} ${baseUnit}) দেওয়ার মতো স্টক নেই! বাকি: ${formatQty(available - usedBase)} ${baseUnit}`
          );
          return prev;
        }
        const idx = prev.findIndex(
          (x) => x.part.id === part.id && x.unitLabel === labelKey
        );
        if (idx > -1) {
          const nextQty = Math.max(1, Number(prev[idx].qty) || 1) + 1;
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            qty: nextQty,
            unitPrice: packMeta.packPrice,
            lineTotal: Number((packMeta.packPrice * nextQty).toFixed(2)),
          };
          return updated;
        }
        return [
          ...prev,
          {
            part,
            qty: 1,
            unitPrice: packMeta.packPrice,
            lineTotal: packMeta.packPrice,
            unitLabel: labelKey,
            isPack: true,
            packUnit: packMeta.packUnit,
            packSize: packMeta.packSize,
            baseUnit,
          },
        ];
      });
    },
    [customerType, getUnitPrice, shopFeatures.enableWeightBilling]
  );

  const handleSelectPart = useCallback(
    (part) => {
      const isWeightItem =
        shopFeatures.enableWeightBilling && part.unit_type === 'weight';
      if (isWeightItem) {
        setError('');
        setMessage('');
        const available = Number(part.current_stock ?? part.stock_qty ?? 0);
        if (available <= 0) {
          setError(`"${part.part_name || part.name || 'Item'}"-এর স্টক নেই (0 kg)।`);
          return;
        }
        setWeightTargetPart(part);
        return;
      }
      addToCart(part);
    },
    [addToCart, shopFeatures.enableWeightBilling]
  );

  const handleConfirmWeightItem = useCallback(
    ({ qty, unitPrice, lineTotal }) => {
      if (!weightTargetPart) return;
      const part = weightTargetPart;
      setCart((prev) => {
        const usedOther = prev.reduce((sum, x) => {
          if (String(x.part.id) !== String(part.id) || x.unitLabel === 'kg') {
            return sum;
          }
          return (
            sum +
            (x.isPack
              ? Number(x.qty || 0) * Number(x.packSize || 1)
              : Number(x.qty || 0))
          );
        }, 0);
        const maxStock = Number(part.current_stock ?? part.stock_qty ?? 0);
        const remaining = Math.max(0, Number((maxStock - usedOther).toFixed(3)));
        const idx = prev.findIndex(
          (x) => x.part.id === part.id && x.unitLabel === 'kg'
        );
        if (idx > -1) {
          const nextQty = Number((Number(prev[idx].qty || 0) + qty).toFixed(3));
          const safeQty = maxStock > 0 ? Math.min(nextQty, remaining) : nextQty;
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            qty: safeQty,
            unitPrice,
            lineTotal: Number((unitPrice * safeQty).toFixed(2)),
            unitLabel: 'kg',
            isPack: false,
          };
          return updated;
        }
        const safeQty = maxStock > 0 ? Math.min(qty, remaining) : qty;
        return [
          ...prev,
          {
            part,
            qty: safeQty,
            unitPrice,
            lineTotal: Number((unitPrice * safeQty).toFixed(2)),
            unitLabel: 'kg',
            isPack: false,
          },
        ];
      });
      setWeightTargetPart(null);
      setMessage(
        `${part.part_name || part.name} — ${formatQty(qty)} kg (₹${lineTotal}) কার্টে যোগ হয়েছে।`
      );
    },
    [weightTargetPart]
  );

  const handleLoadOrderToCart = (order) => {
    setError('');
    setMessage('');
    const orderItems = Array.isArray(order.items) ? order.items : [];
    const nextCart = [];
    const skippedNames = [];

    for (const row of orderItems) {
      const matchedPart = parts.find(
        (p) =>
          String(p.id) === String(row.part_id) ||
          (row.sku &&
            (String(p.barcode || '').toLowerCase() === String(row.sku).toLowerCase() ||
              String(p.sku || '').toLowerCase() === String(row.sku).toLowerCase())) ||
          (row.name &&
            String(p.part_name || p.name || '').toLowerCase() ===
              String(row.name).toLowerCase())
      );

      if (!matchedPart) {
        skippedNames.push(row.name || 'Unknown Item');
        continue;
      }

      const available = Number(
        matchedPart.current_stock ?? matchedPart.stock_qty ?? 0
      );
      const isWeight =
        shopFeatures.enableWeightBilling && matchedPart.unit_type === 'weight';
      const requestedQty = isWeight
        ? Math.max(0.05, Number(row.qty) || 0.5)
        : Math.max(1, Number(row.qty) || 1);
      const safeQty = available > 0 ? Math.min(requestedQty, available) : requestedQty;
      const unitPrice = getUnitPrice(matchedPart, customerType);

      nextCart.push({
        part: matchedPart,
        qty: safeQty,
        unitPrice,
        lineTotal: Number((unitPrice * safeQty).toFixed(2)),
        unitLabel: isWeight ? 'kg' : 'pcs',
        isPack: false,
      });
    }

    setCustomerName(toTitleCase(order.customer_name || ''));
    setCustomerPhone(normalizeIndianPhone(order.customer_phone || ''));
    setActiveOrderId(order.id);
    setCart(nextCart);
    setShowSuggestions(false);

    if (skippedNames.length > 0) {
      setError(
        `কাস্টমারের তথ্য বসেছে, তবে এই আইটেমগুলো লিস্টে মেলেনি: ${skippedNames.join(', ')}`
      );
    } else {
      setMessage(
        `${toTitleCase(order.customer_name)}-এর অর্ডার (#${String(order.id).slice(0, 8)}) কার্টে লোড হয়েছে।`
      );
    }
  };

  const handleUpdateOrderStatus = async (orderId, nextStatus, orderObj = null) => {
    if (!shopId) return;
    setUpdatingOrderId(orderId);
    setError('');
    const { error: updErr } = await supabase
      .from('customer_orders')
      .update({ status: nextStatus })
      .eq('id', orderId)
      .eq('shop_id', shopId);

    if (updErr) {
      setError(`অর্ডার স্ট্যাটাস আপডেট হয়নি: ${updErr.message}`);
    } else {
      setCustomerOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
      );
      setMessage(`অর্ডার #${String(orderId).slice(0, 8)} → ${nextStatus}`);

      if (nextStatus === 'cancelled' && orderObj) {
        const phone = normalizeIndianPhone(orderObj.customer_phone);
        if (phone) {
          const text = `নমস্কার ${toTitleCase(orderObj.customer_name || 'গ্রাহক')}, ${shopDisplayName} থেকে বলছি। দুঃখিত, আপনার অর্ডার #${String(orderId).slice(0, 8)} বাতিল করা হয়েছে। বিস্তারিত জানতে কল বা মেসেজ করুন।`;
          window.open(
            `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`,
            '_blank',
            'noopener,noreferrer'
          );
        }
      }
    }
    setUpdatingOrderId(null);
  };

  const handleDecodedCode = useCallback(
    async (decodedText) => {
      if (scanLockRef.current) return;
      const rawCode = (decodedText || '').trim();
      const code = rawCode.toLowerCase();
      if (!code) return;
      scanLockRef.current = true;
      const matched = parts.find(
        (p) =>
          (p.barcode || '').toLowerCase() === code ||
          (p.part_number || '').toLowerCase() === code ||
          (p.sku || '').toLowerCase() === code
      );
      if (matched) {
        handleSelectPart(matched);
        setMessage(
          `স্ক্যান হয়েছে: ${matched.part_name} (${
            matched.part_number || matched.barcode || ''
          })`
        );
      } else {
        setSearch(rawCode);
        setMessage(`স্ক্যান হয়েছে: ${rawCode}`);
      }
      await stopScanner();
    },
    [parts, handleSelectPart, stopScanner]
  );

  const startScanner = async () => {
    setError('');
    setMessage('');
    if (!window.isSecureContext && location.hostname !== 'localhost') {
      setError('ক্যামেরা চালানোর জন্য HTTPS সংযোগ প্রয়োজন।');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        'এই ব্রাউজারে লাইভ ক্যামেরা সাপোর্ট নেই। "ছবি" বাটন দিয়ে বারকোডের ছবি তুলুন।'
      );
      return;
    }
    setStartingCamera(true);
    setScanning(true);
    await stopSafeScanner(scannerRef.current);
    scannerRef.current = null;
    scanLockRef.current = false;
    await new Promise((resolve) => setTimeout(resolve, 160));
    if (!isMountedRef.current) return;

    const instance = await startSafeScanner(
      scannerContainerId,
      (decodedText) => handleDecodedCode(decodedText),
      (friendlyError) => {
        if (!isMountedRef.current) return;
        const msg = String(friendlyError || '');
        if (/permission|notallowed/i.test(msg)) {
          setError(
            'ক্যামেরা পারমিশন দেওয়া নেই। ব্রাউজার/ফোনের Settings থেকে Camera Allow করুন।'
          );
        } else {
          setError(
            msg ||
              'ক্যামেরা চালু করা যায়নি। "ছবি" বাটন দিয়ে বারকোডের ছবি তুলে স্ক্যান করুন।'
          );
        }
        setScanning(false);
        setStartingCamera(false);
      }
    );

    if (!isMountedRef.current) {
      await stopSafeScanner(instance);
      return;
    }
    scannerRef.current = instance;
    setStartingCamera(false);
    if (!instance) setScanning(false);
  };

  const handlePhotoScan = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setMessage('');
    try {
      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({
          formats: [
            'qr_code',
            'code_128',
            'code_39',
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
          ],
        });
        const bitmap = await createImageBitmap(file);
        const barcodes = await detector.detect(bitmap);
        if (barcodes?.length > 0 && barcodes[0].rawValue) {
          await handleDecodedCode(barcodes[0].rawValue);
          return;
        }
      }
      const { Html5Qrcode } = await import('html5-qrcode');
      const tempId = 'pos-file-scanner-temp';
      let tempEl = document.getElementById(tempId);
      if (!tempEl) {
        tempEl = document.createElement('div');
        tempEl.id = tempId;
        tempEl.style.display = 'none';
        document.body.appendChild(tempEl);
      }
      const tempScanner = new Html5Qrcode(tempId, false);
      try {
        const decoded = await tempScanner.scanFile(file, true);
        await handleDecodedCode(decoded);
      } finally {
        try {
          await tempScanner.clear();
        } catch {}
      }
    } catch {
      setError(
        'ছবি থেকে বারকোড পড়া যায়নি। পরিষ্কার আলোয় ছবি তুলুন বা সার্চ বক্সে কোড লিখুন।'
      );
    }
  };

  const updateCartQty = (partId, unitLabel, delta) => {
    setError('');
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.part.id !== partId || item.unitLabel !== unitLabel) return item;
          const isWeight = unitLabel === 'kg';
          const step = isWeight ? 0.25 : 1;
          const currentQty = Number(item.qty) || 0;
          const nextQty = Number((currentQty + delta * step).toFixed(3));
          if (nextQty <= 0) return null;

          const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
          const otherBaseUsed = prev.reduce((sum, x) => {
            if (x.part.id === partId && x.unitLabel === unitLabel) return sum;
            if (x.part.id !== partId) return sum;
            return (
              sum +
              (x.isPack
                ? Number(x.qty || 0) * Number(x.packSize || 1)
                : Number(x.qty || 0))
            );
          }, 0);
          const nextBase = item.isPack
            ? nextQty * Number(item.packSize || 1)
            : nextQty;

          if (otherBaseUsed + nextBase > maxStock) {
            setError(
              `"${item.part.part_name || 'Item'}"-এর স্টক ${formatQty(maxStock)} এর বেশি নয়।`
            );
            return item;
          }
          return {
            ...item,
            qty: nextQty,
            lineTotal: Number((item.unitPrice * nextQty).toFixed(2)),
          };
        })
        .filter(Boolean)
    );
  };

  const setCartQty = (partId, unitLabel, rawValue) => {
    setError('');
    if (rawValue === '') {
      setCart((prev) =>
        prev.map((item) =>
          item.part.id === partId && item.unitLabel === unitLabel
            ? { ...item, qty: '', lineTotal: 0 }
            : item
        )
      );
      return;
    }
    const isWeight = unitLabel === 'kg';
    const parsed = isWeight ? parseFloat(rawValue) : parseInt(rawValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setCart((prev) =>
      prev.map((item) => {
        if (item.part.id !== partId || item.unitLabel !== unitLabel) return item;
        const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
        const otherBaseUsed = prev.reduce((sum, x) => {
          if (x.part.id === partId && x.unitLabel === unitLabel) return sum;
          if (x.part.id !== partId) return sum;
          return (
            sum +
            (x.isPack
              ? Number(x.qty || 0) * Number(x.packSize || 1)
              : Number(x.qty || 0))
          );
        }, 0);
        const availForRow = Math.max(0, maxStock - otherBaseUsed);
        const maxRowQty = item.isPack
          ? Math.max(0, Math.floor(availForRow / Number(item.packSize || 1)))
          : availForRow;

        const safeQty = Math.min(parsed, maxRowQty);
        if (parsed > maxRowQty) {
          setError(
            `"${item.part.part_name || 'Item'}"-এর স্টক ${formatQty(maxStock)} এর বেশি নয়।`
          );
        }
        return {
          ...item,
          qty: safeQty,
          lineTotal: Number((item.unitPrice * safeQty).toFixed(2)),
        };
      })
    );
  };

  const removeFromCart = (partId, unitLabel) => {
    setCart((prev) =>
      prev.filter((item) => !(item.part.id === partId && item.unitLabel === unitLabel))
    );
  };

  const totalAmount = Number(
    cart.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0).toFixed(2)
  );
  const totalMinAllowed = cart.reduce((sum, item) => {
    const qtyNum = Math.max(0.001, Number(item.qty) || 0);
    if (item.isPack) {
      return sum + Number(item.unitPrice || 0) * qtyNum;
    }
    return sum + getMinUnitPrice(item.part, customerType) * qtyNum;
  }, 0);

  const effectivePaid = (() => {
    if (paidInput !== '') {
      const val = Number(paidInput);
      if (Number.isFinite(val) && val >= 0) return val;
    }
    return sellOnDue ? 0 : totalAmount;
  })();

  const isDueBill = sellOnDue || paymentMethod === 'due';
  const diffAmount = Math.max(0, Number((totalAmount - effectivePaid).toFixed(2)));
  const discountAmount = isDueBill ? 0 : diffAmount;
  const dueAmount = isDueBill ? diffAmount : 0;
  const isBelowMinPrice =
    !isDueBill && cart.length > 0 && paidInput !== '' && effectivePaid < totalMinAllowed;

  const fetchOldDueInfo = useCallback(
    async (nameValue, phoneValue) => {
      if (!shopId) return null;
      const cleanName = toTitleCase(nameValue || '');
      const cleanPhone = String(phoneValue || '').replace(/\D/g, '').slice(0, 10);
      if (!cleanPhone && cleanName.length < 2) return null;

      let query = supabase
        .from('bills')
        .select('id, bill_number, customer_name, customer_phone, due_amount')
        .eq('shop_id', shopId)
        .gt('due_amount', 0);

      if (cleanPhone) query = query.eq('customer_phone', cleanPhone);
      else query = query.ilike('customer_name', `%${cleanName}%`);

      const { data, error: dueErr } = await query;
      if (dueErr || !data || data.length === 0) return null;

      const oldDueTotal = data.reduce((sum, b) => sum + Number(b.due_amount || 0), 0);
      const matchedCustomers = [];
      const seen = new Set();
      for (const b of data) {
        const name = toTitleCase(b.customer_name || '') || 'নাম নেই';
        const phone = String(b.customer_phone || '').trim();
        const key = `${name.toLowerCase()}|${phone}`;
        if (!seen.has(key)) {
          seen.add(key);
          matchedCustomers.push({ name, phone });
        }
      }
      return {
        total: Number(oldDueTotal.toFixed(2)),
        billsCount: data.length,
        customers: matchedCustomers,
      };
    },
    [shopId]
  );

  useEffect(() => {
    const qName = customerName.trim();
    const qPhone = customerPhone.replace(/\D/g, '').slice(0, 10);

    if (!shopId || (!qName && !qPhone)) {
      setCustomerSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingSuggestions(true);
      try {
        let query = supabase
          .from('bills')
          .select('customer_name, customer_phone, due_amount, created_at')
          .eq('shop_id', shopId)
          .not('customer_name', 'is', null)
          .not('customer_phone', 'is', null)
          .order('created_at', { ascending: false })
          .limit(150);

        if (qPhone.length >= 3) {
          query = query.ilike('customer_phone', `%${qPhone}%`);
        } else if (qName.length >= 1) {
          query = query.ilike('customer_name', `%${qName}%`);
        }

        const { data, error: sugErr } = await query;
        if (cancelled || sugErr || !data) return;

        const dueByPhone = new Map();
        const customersMap = new Map();

        for (const row of data) {
          const cleanN = toTitleCase(row.customer_name || '');
          const cleanP = normalizeIndianPhone(row.customer_phone || '');
          if (!cleanN || cleanP.length < 10) continue;

          const key = `${cleanN.toLowerCase()}|${cleanP}`;
          const prevDue = dueByPhone.get(cleanP) || 0;
          dueByPhone.set(cleanP, prevDue + Number(row.due_amount || 0));

          if (!customersMap.has(key)) {
            customersMap.set(key, {
              name: cleanN,
              phone: cleanP,
              lastBillAt: row.created_at,
            });
          }
        }

        const matchedList = Array.from(customersMap.values())
          .map((c) => ({
            ...c,
            dueTotal: Number((dueByPhone.get(c.phone) || 0).toFixed(2)),
          }))
          .filter((c) => {
            const matchName =
              !qName || c.name.toLowerCase().includes(qName.toLowerCase());
            const matchPhone = !qPhone || c.phone.includes(qPhone);
            return matchName && matchPhone;
          })
          .slice(0, 6);

        if (!cancelled) setCustomerSuggestions(matchedList);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerName, customerPhone, shopId]);

  useEffect(() => {
    const cleanName = toTitleCase(customerName);
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);
    if (!shopId || (!cleanPhone && cleanName.length < 2)) {
      setCustomerDueAlert(null);
      setCheckingDue(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingDue(true);
      const info = await fetchOldDueInfo(cleanName, cleanPhone);
      if (!cancelled) {
        setCustomerDueAlert(info);
        setCheckingDue(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [customerName, customerPhone, fetchOldDueInfo, shopId]);

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (!shopId) {
      setError('দোকানের তথ্য (shop_id) পাওয়া যায়নি। আবার লগইন করে দেখুন।');
      return;
    }
    if (cart.length === 0) {
      setError('বিল তৈরি করার আগে কার্টে অন্তত ১টি আইটেম যোগ করুন।');
      return;
    }
    if (isBelowMinPrice && !adminPinApproved) {
      setError(
        'এই মূল্যে বিক্রি করা সম্ভব নয়! অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে।'
      );
      return;
    }

    const normalizedCart = cart.map((item) => {
      const isWeight = item.unitLabel === 'kg';
      const qtyNum = isWeight
        ? Math.max(0.001, parseFloat(item.qty) || 0.001)
        : Math.max(1, parseInt(item.qty, 10) || 1);
      const baseQty = item.isPack
        ? Number((qtyNum * Number(item.packSize || 1)).toFixed(3))
        : qtyNum;
      const lineTotal = Number((Number(item.unitPrice || 0) * qtyNum).toFixed(2));
      return {
        ...item,
        qty: qtyNum,
        baseQty,
        lineTotal,
      };
    });

    const finalTotal = Number(
      normalizedCart
        .reduce((sum, item) => sum + Number(item.lineTotal || 0), 0)
        .toFixed(2)
    );
    const finalPaid =
      paidInput !== '' ? Math.max(0, Number(paidInput) || 0) : isDueBill ? 0 : finalTotal;
    const finalDiff = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));
    const finalDiscount = isDueBill ? 0 : finalDiff;
    const finalDue = isDueBill ? finalDiff : 0;

    const cleanName = toTitleCase(customerName);
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);

    if (isDueBill && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError(
        'ডিউ বা বাকি বিল হলে সঠিক ১০ ডিজিটের ফোন নম্বর দিন (৬, ৭, ৮ বা ৯ দিয়ে শুরু)।'
      );
      return;
    }
    if (!isDueBill && cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('ফোন নম্বর দিলে সঠিক ১০ ডিজিটের নম্বর দিন, নাহলে ফাঁকা রাখুন।');
      return;
    }

    if (isDueBill) {
      const oldDue = await fetchOldDueInfo(cleanName, cleanPhone);
      setCustomerDueAlert(oldDue);
      if (oldDue) {
        const matchedNames =
          oldDue.customers
            ?.map((c) => (c.phone ? `${c.name} (${c.phone})` : c.name))
            .join(', ') ||
          cleanName ||
          cleanPhone;
        const ok = window.confirm(
          `সতর্কতা: "${matchedNames}"-এর আগে থেকেই ₹${oldDue.total} ডিউ আছে (${oldDue.billsCount}টি বিল)। তবুও কি নতুন ডিউ বিল করবেন?`
        );
        if (!ok) return;
      }
    }

    setSubmitting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id || null;
      const billNumber = `INV-${Date.now().toString().slice(-8)}`;

      const { data: billRow, error: billError } = await supabase
        .from('bills')
        .insert([
          {
            shop_id: shopId,
            bill_number: billNumber,
            customer_type: customerType,
            customer_name: cleanName || null,
            customer_phone: cleanPhone || null,
            payment_method: isDueBill ? 'due' : paymentMethod,
            total_amount: finalTotal,
            paid_amount: finalPaid,
            due_amount: finalDue,
            discount_amount: finalDiscount,
            created_by: userId,
          },
        ])
        .select()
        .single();
      if (billError) throw billError;

      const itemsPayload = normalizedCart.map((item) => {
        const baseName = item.part.part_name || item.part.name || 'Item';
        const displayName = item.isPack
          ? `${baseName} (${formatQty(item.qty)} ${item.packUnit} = ${formatQty(item.baseQty)} ${item.baseUnit || 'pcs'})`
          : baseName;
        const unitPriceForBase = item.isPack
          ? Number((item.lineTotal / Math.max(0.001, item.baseQty)).toFixed(2))
          : item.unitPrice;
        return {
          shop_id: shopId,
          bill_id: billRow.id,
          part_id: item.part.id,
          part_name: displayName,
          sku:
            item.part.sku ||
            item.part.part_number ||
            item.part.barcode ||
            String(item.part.id),
          qty: item.baseQty,
          unit_price: unitPriceForBase,
          line_total: item.lineTotal,
        };
      });

      const { error: itemsError } = await supabase
        .from('bill_items')
        .insert(itemsPayload);
      if (itemsError) throw itemsError;

      for (const item of normalizedCart) {
        const { error: stockErr } = await supabase.rpc('deduct_part_stock', {
          p_part_id: item.part.id,
          p_qty: item.baseQty,
        });
        if (stockErr) throw stockErr;
      }

      if (activeOrderId) {
        await supabase
          .from('customer_orders')
          .update({ status: 'completed' })
          .eq('id', activeOrderId)
          .eq('shop_id', shopId);
        setCustomerOrders((prev) =>
          prev.map((o) =>
            o.id === activeOrderId ? { ...o, status: 'completed' } : o
          )
        );
      }

      const activeMethod = (isDueBill ? 'DUE' : paymentMethod).toUpperCase();
      await logActivity('CREATE_BILL', {
        entityType: 'bills',
        entityId: billRow.id,
        description: `Bill ${billNumber} (${customerType.toUpperCase()}, ${activeMethod}) Total: ₹${finalTotal}, Discount: ₹${finalDiscount}, Due: ₹${finalDue}${
          adminPinApproved ? ' [ADMIN PIN APPROVED]' : ''
        }`,
        metadata: {
          shop_id: shopId,
          bill_number: billNumber,
          customer_name: cleanName || 'Walk-in Customer',
          customer_phone: cleanPhone || '-',
          payment_method: isDueBill ? 'due' : paymentMethod,
          total_amount: finalTotal,
          paid_amount: finalPaid,
          discount_amount: finalDiscount,
          due_amount: finalDue,
          admin_pin_override: adminPinApproved,
          created_by: userId,
        },
      });

      const createdSummary = {
        billId: billRow.id,
        billNumber,
        customerName: cleanName || 'Walk-in Customer',
        customerPhone: cleanPhone || '',
        totalAmount: finalTotal,
        paidAmount: finalPaid,
        discountAmount: finalDiscount,
        dueAmount: finalDue,
        createdAt: billRow.created_at || new Date().toISOString(),
        items: itemsPayload,
      };
      setLastCreatedBill(createdSummary);

      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setPaidInput('');
      setSellOnDue(false);
      setAdminPinApproved(false);
      setCustomerDueAlert(null);
      setActiveOrderId(null);
      setShowSuggestions(false);
      setMessage(
        `বিল ${billNumber} সেভ হয়েছে (মোট: ₹${finalTotal}, ছাড়: ₹${finalDiscount}, বাকি: ₹${finalDue})।`
      );
      await loadParts();
    } catch (err) {
      setError(err?.message || 'বিল সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareBillText = () => {
    if (!lastCreatedBill) return;
    openWhatsAppText(
      lastCreatedBill.customerPhone,
      buildBillTextMessage(lastCreatedBill, shopBrandPayload)
    );
  };

  const handleShareBillPdf = async () => {
    if (!lastCreatedBill) return;
    setSharingType('pdf');
    try {
      const msg = buildBillTextMessage(lastCreatedBill, shopBrandPayload);
      const pdfBlob = createBrandedBillPdfBlob(lastCreatedBill, shopBrandPayload);
      await shareFileOrFallback({
        phone: lastCreatedBill.customerPhone,
        textMessage: msg,
        blob: pdfBlob,
        fileName: `${lastCreatedBill.billNumber || 'bill'}.pdf`,
        mimeType: 'application/pdf',
        shop: shopBrandPayload,
      });
    } finally {
      setSharingType('');
    }
  };

  const handleShareBillImage = async () => {
    if (!lastCreatedBill) return;
    setSharingType('image');
    try {
      const msg = buildBillTextMessage(lastCreatedBill, shopBrandPayload);
      const imgBlob = await createBrandedBillImageBlob(
        lastCreatedBill,
        shopBrandPayload
      );
      if (!imgBlob) {
        handleShareBillText();
        return;
      }
      await shareFileOrFallback({
        phone: lastCreatedBill.customerPhone,
        textMessage: msg,
        blob: imgBlob,
        fileName: `${lastCreatedBill.billNumber || 'bill'}.png`,
        mimeType: 'image/png',
        shop: shopBrandPayload,
      });
    } finally {
      setSharingType('');
    }
  };

  const fastPartsCount = useMemo(
    () => parts.filter((p) => Boolean(p.is_fast_select)).length,
    [parts]
  );

  const isSearching = search.trim().length > 0;
  const activeTab =
    shopFeatures.fastSelection && fastPartsCount > 0 ? posViewTab : 'all';
  const showFastGrid =
    shopFeatures.fastSelection && activeTab === 'fast' && !isSearching;

  const uniqueCategories = useMemo(() => {
    const set = new Set();
    parts.forEach((p) => {
      if (showFastGrid && !p.is_fast_select) return;
      const cat = String(p.category || '').trim();
      if (cat && cat.toLowerCase() !== 'general') set.add(cat);
    });
    return ['ALL', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [parts, showFastGrid]);

  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parts.filter((item) => {
      if (showFastGrid && !item.is_fast_select) return false;
      if (
        selectedCategory !== 'ALL' &&
        String(item.category || '').trim().toLowerCase() !==
          selectedCategory.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (item.part_name || '').toLowerCase().includes(q) ||
        (item.name || '').toLowerCase().includes(q) ||
        (item.part_number || '').toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.bike_model || '').toLowerCase().includes(q) ||
        (item.brand || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
      );
    });
  }, [parts, search, selectedCategory, showFastGrid]);

  const pendingOrdersCount = customerOrders.filter(
    (o) => (o.status || 'pending') === 'pending'
  ).length;

  const visibleOrders = customerOrders.filter((o) => {
    const status = o.status || 'pending';
    if (orderFilter === 'all') return true;
    return status === orderFilter;
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-emerald-700" />
            <h2 className="text-xs font-bold text-emerald-950 sm:text-sm">
              ক্যাটালগ অর্ডার ({pendingOrdersCount} পেন্ডিং)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {showOrdersPanel && (
              <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 text-[11px] font-bold">
                {[
                  ['pending', 'পেন্ডিং'],
                  ['completed', 'সম্পন্ন'],
                  ['cancelled', 'বাতিল'],
                  ['all', 'সব'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOrderFilter(key)}
                    className={`rounded-md px-2 py-1 ${
                      orderFilter === key
                        ? 'bg-emerald-700 text-white'
                        : 'text-emerald-900 hover:bg-emerald-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={loadCustomerOrders}
              disabled={loadingOrders}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingOrders ? 'animate-spin' : ''}`}
              />
              রিফ্রেশ
            </button>
            <button
              type="button"
              onClick={() => setShowOrdersPanel((p) => !p)}
              className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-800"
            >
              {showOrdersPanel ? 'লুকান' : 'দেখুন'}
            </button>
          </div>
        </div>

        {showOrdersPanel && (
          <div className="mt-3">
            {loadingOrders ? (
              <p className="py-3 text-center text-xs text-slate-600">
                অর্ডার লোড হচ্ছে...
              </p>
            ) : visibleOrders.length === 0 ? (
              <p className="rounded-xl bg-white p-3 text-center text-xs text-slate-500">
                {orderFilter === 'pending'
                  ? 'কোনো পেন্ডিং অর্ডার নেই।'
                  : 'এই ফিল্টারে কোনো অর্ডার নেই।'}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {visibleOrders.map((order) => {
                  const status = order.status || 'pending';
                  const itemsList = Array.isArray(order.items) ? order.items : [];
                  const isActive = activeOrderId === order.id;
                  const cleanOrderPhone = normalizeIndianPhone(order.customer_phone);

                  return (
                    <div
                      key={order.id}
                      className={`rounded-xl border bg-white p-3 ${
                        isActive
                          ? 'border-blue-500 ring-2 ring-blue-200'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {toTitleCase(order.customer_name || 'Customer')}{' '}
                            <span className="text-xs font-semibold text-slate-500">
                              • {order.customer_phone || '-'}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            #{String(order.id).slice(0, 8)} •{' '}
                            {order.created_at
                              ? new Date(order.created_at).toLocaleString('en-IN')
                              : ''}
                          </p>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : status === 'cancelled'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {status}
                        </span>
                      </div>

                      <div className="mt-2 space-y-1 text-xs text-slate-700">
                        {itemsList.map((row, i) => (
                          <div key={i} className="flex justify-between">
                            <span>
                              {row.name} × {row.qty}
                            </span>
                            <span className="font-semibold">
                              ₹{Number(row.unit_price || 0) * Number(row.qty || 0)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {order.notes && (
                        <p className="mt-1.5 rounded-lg bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                          নোট: {order.notes}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <span className="text-xs font-extrabold text-slate-900">
                          মোট: ₹{order.estimated_total ?? 0}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLoadOrderToCart(order)}
                            className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-700"
                          >
                            কার্টে লোড করুন
                          </button>
                          {cleanOrderPhone && (
                            <a
                              href={`tel:+91${cleanOrderPhone}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                            >
                              <Phone className="h-3 w-3" />
                              কল
                            </a>
                          )}
                          {cleanOrderPhone && (
                            <a
                              href={`https://wa.me/91${cleanOrderPhone}?text=${encodeURIComponent(
                                `নমস্কার ${order.customer_name}, ${shopDisplayName} থেকে বলছি। আপনার অর্ডার (#${String(order.id).slice(0, 8)}) পেয়েছি।`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              WhatsApp
                            </a>
                          )}
                          {status !== 'completed' && (
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={() =>
                                handleUpdateOrderStatus(order.id, 'completed', order)
                              }
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              সম্পন্ন
                            </button>
                          )}
                          {status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={() =>
                                handleUpdateOrderStatus(order.id, 'cancelled', order)
                              }
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                            >
                              বাতিল
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3.5 lg:col-span-7">
          {message && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{message}</span>
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">
              {error}
            </div>
          )}

          {lastCreatedBill && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-emerald-950">
                    সর্বশেষ বিল: {lastCreatedBill.billNumber} •{' '}
                    {lastCreatedBill.customerName}
                  </p>
                  <p className="text-xs text-emerald-800">
                    ফোন: {lastCreatedBill.customerPhone || 'দেওয়া হয়নি'} • মোট: ₹
                    {lastCreatedBill.totalAmount} • বাকি: ₹
                    {lastCreatedBill.dueAmount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLastCreatedBill(null)}
                  className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleShareBillText}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp টেক্সট
                </button>

                <button
                  type="button"
                  disabled={sharingType === 'pdf'}
                  onClick={handleShareBillPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {sharingType === 'pdf' ? 'PDF হচ্ছে...' : 'ব্র্যান্ডেড PDF'}
                </button>

                <button
                  type="button"
                  disabled={sharingType === 'image'}
                  onClick={handleShareBillImage}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  {sharingType === 'image' ? 'ছবি হচ্ছে...' : 'বিলের ছবি (PNG)'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    printBillReceipt(lastCreatedBill, shopBrandPayload, '58mm')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print (58mm)
                </button>

                <button
                  type="button"
                  onClick={() =>
                    printBillReceipt(lastCreatedBill, shopBrandPayload, '80mm')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print (80mm)
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">
              {labels.selectTitle}
              {shopFeatures.enableMechanicRate
                ? ` (${customerType === 'mechanic' ? 'Mechanic রেট' : 'Retail রেট'})`
                : ''}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {shopFeatures.fastSelection && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setPosViewTab('fast');
                      setSelectedCategory('ALL');
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                      activeTab === 'fast'
                        ? 'bg-amber-500 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    <Star
                      className={`h-3 w-3 ${
                        activeTab === 'fast' ? 'fill-white' : 'fill-amber-400 text-amber-500'
                      }`}
                    />
                    Fast ({fastPartsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPosViewTab('all');
                      setSelectedCategory('ALL');
                    }}
                    className={`rounded-md px-2.5 py-1 transition ${
                      activeTab === 'all'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    সব আইটেম ({parts.length})
                  </button>
                </div>
              )}

              {shopFeatures.enableMechanicRate && (
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setCustomerType('retail')}
                    className={`rounded-md px-3 py-1.5 ${
                      customerType === 'retail'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Retail
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerType('mechanic')}
                    className={`rounded-md px-3 py-1.5 ${
                      customerType === 'mechanic'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Mechanic
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder={labels.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoScan}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <ImagePlus className="h-4 w-4" />
              ছবি
            </button>

            {!scanning ? (
              <button
                type="button"
                disabled={startingCamera}
                onClick={startScanner}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {startingCamera ? 'খুলছে...' : 'স্ক্যান'}
              </button>
            ) : (
              <button
                type="button"
                onClick={stopScanner}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-sm font-medium text-white hover:bg-rose-700"
              >
                <X className="h-4 w-4" />
                বন্ধ
              </button>
            )}
          </div>

          {scanning && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 p-3">
              {startingCamera && (
                <p className="mb-2 text-center text-xs text-slate-300">
                  ক্যামেরা চালু হচ্ছে...
                </p>
              )}
              <div id={scannerContainerId} className="min-h-[220px] w-full" />
            </div>
          )}

          {uniqueCategories.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {uniqueCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold transition ${
                    selectedCategory === cat
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat === 'ALL' ? 'সব' : cat}
                </button>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            {shopFeatures.fastSelection && fastPartsCount === 0 && !isSearching && (
              <div className="mb-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] font-semibold text-amber-950">
                ★ Fast Select-এ এখনো কোনো আইটেম দেওয়া হয়নি—<strong>Stock</strong> পেজে
                গিয়ে পছন্দের আইটেমের পাশের স্টারে ক্লিক করুন, তখন সেগুলো বড় বাটনে আলাদা
                দেখাবে।
              </div>
            )}

            {loadingParts ? (
              <p className="py-8 text-center text-sm text-slate-500">
                লোড হচ্ছে...
              </p>
            ) : filteredParts.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                {labels.emptyList}
              </p>
            ) : showFastGrid ? (
              <div className="grid max-h-[520px] grid-cols-2 gap-2.5 overflow-y-auto">
                {filteredParts.map((part) => {
                  const rate = getUnitPrice(part, customerType);
                  const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                  const outOfStock = stock <= 0;
                  const isWeightItem =
                    shopFeatures.enableWeightBilling && part.unit_type === 'weight';
                  const packMeta = shopFeatures.enablePackBilling
                    ? getPackMeta(part, rate)
                    : null;

                  return (
                    <div
                      key={part.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/30 p-3 transition hover:border-blue-400"
                    >
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => handleSelectPart(part)}
                        className="flex flex-1 flex-col justify-between text-left disabled:opacity-50"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="text-base font-extrabold leading-snug text-slate-900 sm:text-lg">
                            {part.part_name || part.name}
                          </span>
                          {isWeightItem && (
                            <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              kg
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-amber-200/60 pt-2">
                          <span className="text-[11px] font-semibold text-slate-500">
                            স্টক: {formatQty(stock)} {isWeightItem ? 'kg' : 'pcs'}
                          </span>
                          <span className="text-sm font-extrabold text-blue-700">
                            ₹{rate}
                            {isWeightItem ? '/kg' : ''}
                          </span>
                        </div>
                      </button>

                      {packMeta && (
                        <button
                          type="button"
                          disabled={stock < packMeta.packSize}
                          onClick={() => addPackToCart(part)}
                          className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
                        >
                          <Package className="h-3 w-3 shrink-0" />
                          <span className="truncate">
                            +1 {packMeta.packUnit} ({formatQty(packMeta.packSize)}) ₹
                            {packMeta.packPrice}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
                {filteredParts.map((part) => {
                  const rate = getUnitPrice(part, customerType);
                  const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                  const outOfStock = stock <= 0;
                  const isWeightItem =
                    shopFeatures.enableWeightBilling && part.unit_type === 'weight';
                  const packMeta = shopFeatures.enablePackBilling
                    ? getPackMeta(part, rate)
                    : null;

                  return (
                    <div
                      key={part.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {part.part_name || part.name}
                          </span>
                          {part.is_fast_select && shopFeatures.fastSelection && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-900">
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-600" />
                              Fast
                            </span>
                          )}
                          {isWeightItem && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              ওজন (kg)
                            </span>
                          )}
                          {shopFeatures.enableRackLocation && part.rack_location && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {part.rack_location}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          Code: {part.part_number || part.sku || '-'} • Stock:{' '}
                          {formatQty(stock)} {isWeightItem ? 'kg' : 'pcs'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-sm font-bold text-slate-900">
                          ₹{rate}
                          {isWeightItem ? '/kg' : ''}
                        </span>
                        {packMeta && (
                          <button
                            type="button"
                            disabled={stock < packMeta.packSize}
                            onClick={() => addPackToCart(part)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 disabled:opacity-40"
                          >
                            <Package className="h-3 w-3" />
                            1 {packMeta.packUnit} (₹{packMeta.packPrice})
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => handleSelectPart(part)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {isWeightItem ? 'ওজন/দাম' : 'যোগ'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <form
          onSubmit={handleCheckout}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <ShoppingCart className="h-4 w-4 shrink-0 text-blue-600" />
              <h2 className="truncate whitespace-nowrap text-sm font-bold text-slate-900 sm:text-base">
                কার্ট ও বিলিং ({cart.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={handlePickFromContacts}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Contact className="h-3.5 w-3.5" />
              কন্টাক্ট
            </button>
          </div>

          {cart.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
              কার্ট খালি। বাম দিক থেকে আইটেম যোগ করুন।
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {cart.map((item) => {
                const isWeight = item.unitLabel === 'kg';
                const unitDisplay = item.isPack
                  ? item.packUnit
                  : isWeight
                    ? 'kg'
                    : 'pcs';
                const maxStock = Math.max(
                  isWeight ? 0.001 : 1,
                  Number(item.part.current_stock ?? item.part.stock_qty ?? 1)
                );
                const maxRowVal = item.isPack
                  ? Math.max(1, Math.floor(maxStock / Number(item.packSize || 1)))
                  : maxStock;

                return (
                  <div
                    key={`${item.part.id}-${item.unitLabel || 'pcs'}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="truncate text-xs font-bold text-slate-900">
                          {item.part.part_name || item.part.name}
                        </span>
                        {isWeight && (
                          <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-900">
                            kg
                          </span>
                        )}
                        {item.isPack && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                            {item.packUnit} ({formatQty(item.packSize)}{' '}
                            {item.baseUnit || 'pcs'})
                          </span>
                        )}
                        {shopFeatures.enableRackLocation && item.part.rack_location && (
                          <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] text-slate-700">
                            {item.part.rack_location}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600">
                        ₹{item.unitPrice}/{unitDisplay} × {item.qty || 0}{' '}
                        {unitDisplay} ={' '}
                        <strong className="text-slate-900">₹{item.lineTotal}</strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQty(item.part.id, item.unitLabel || 'pcs', -1)
                        }
                        className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="number"
                        inputMode={isWeight ? 'decimal' : 'numeric'}
                        step={isWeight ? '0.001' : '1'}
                        min={isWeight ? '0.001' : '1'}
                        max={maxRowVal}
                        value={item.qty}
                        onChange={(e) =>
                          setCartQty(
                            item.part.id,
                            item.unitLabel || 'pcs',
                            e.target.value
                          )
                        }
                        onBlur={() => {
                          if (item.qty === '' || Number(item.qty) <= 0) {
                            setCartQty(
                              item.part.id,
                              item.unitLabel || 'pcs',
                              isWeight ? '0.25' : '1'
                            );
                          }
                        }}
                        className="w-16 rounded border border-slate-300 bg-white px-1 py-0.5 text-center text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateCartQty(item.part.id, item.unitLabel || 'pcs', 1)
                        }
                        className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          removeFromCart(item.part.id, item.unitLabel || 'pcs')
                        }
                        className="ml-1 rounded p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div ref={customerBoxRef} className="relative space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ক্রেতার নাম {isDueBill ? '(ডিউ আছে — দিন)' : '(ঐচ্ছিক)'}
              </label>
              <input
                type="text"
                placeholder={labels.customerPlaceholder}
                value={customerName}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setShowSuggestions(true);
                }}
                onBlur={(e) => setCustomerName(toTitleCase(e.target.value))}
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                  isDueBill
                    ? 'border-amber-500 bg-amber-50/40 focus:border-amber-600'
                    : 'border-slate-300 focus:border-blue-600'
                }`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ফোন নম্বর{' '}
                {isDueBill ? '(ডিউ আছে — ১০ ডিজিট আবশ্যক)' : '(ঐচ্ছিক, ১০ ডিজিট)'}
              </label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                required={isDueBill}
                placeholder="যেমন: 9830012345"
                value={customerPhone}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setShowSuggestions(true);
                }}
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                  isDueBill
                    ? 'border-amber-500 bg-amber-50/40 focus:border-amber-600'
                    : 'border-slate-300 focus:border-blue-600'
                }`}
              />
            </div>

            {showSuggestions && (customerName.trim() || customerPhone.trim()) && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2 shadow-sm">
                <div className="mb-1 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-blue-900">
                    আগের কাস্টমার সাজেশন
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSuggestions(false)}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                  >
                    বন্ধ
                  </button>
                </div>
                {loadingSuggestions ? (
                  <p className="px-2 py-1 text-[11px] text-slate-500">
                    খোঁজা হচ্ছে...
                  </p>
                ) : customerSuggestions.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-slate-500">
                    মিলছে এমন আগের কাস্টমার পাওয়া যায়নি।
                  </p>
                ) : (
                  <div className="space-y-1">
                    {customerSuggestions.map((c) => (
                      <button
                        key={`${c.name}-${c.phone}`}
                        type="button"
                        onClick={() => {
                          setCustomerName(c.name);
                          setCustomerPhone(c.phone);
                          setShowSuggestions(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${
                          c.dueTotal > 0
                            ? 'border border-rose-200 bg-rose-50 hover:bg-rose-100/80'
                            : 'bg-white hover:bg-blue-100/70'
                        }`}
                      >
                        <div>
                          <p className="font-bold text-slate-900">{c.name}</p>
                          <p className="text-[11px] font-medium text-slate-600">
                            {c.phone}
                          </p>
                        </div>
                        {c.dueTotal > 0 ? (
                          <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            ₹{c.dueTotal} ডিউ আছে
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            ডিউ নেই
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  পেমেন্ট মাধ্যম
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => {
                    const nextMethod = e.target.value;
                    setPaymentMethod(nextMethod);
                    if (nextMethod === 'due') setSellOnDue(true);
                    else setSellOnDue(false);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="due">Due (বাকি)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  জমা টাকা (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={`খালি = ₹${totalAmount}`}
                  value={paidInput}
                  onChange={(e) => setPaidInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={sellOnDue}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSellOnDue(checked);
                  if (checked) setPaymentMethod('due');
                  else if (paymentMethod === 'due') setPaymentMethod('cash');
                }}
                className="rounded border-slate-300"
              />
              বাকিতে বিক্রি (Due)
            </label>
          </div>

          {isBelowMinPrice && !adminPinApproved && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <p className="font-semibold">
                ⚠️ এই মূল্যে বিক্রি করা সম্ভব নয়! অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে।
              </p>
              <p>
                (কাস্টমার বাকি রাখলে &apos;বাকিতে বিক্রি&apos; বক্সে টিক দিন অথবা অ্যাডমিন পিন ব্যবহার করুন)
              </p>
              <button
                type="button"
                onClick={() => setShowPinModal(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin PIN দিয়ে অনুমোদন করুন
              </button>
            </div>
          )}

          {isBelowMinPrice && adminPinApproved && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              ✅ Admin PIN দিয়ে এই দামের অনুমোদন দেওয়া হয়েছে।
            </div>
          )}

          {checkingDue && (
            <p className="text-xs text-slate-500">পুরনো ডিউ যাচাই হচ্ছে...</p>
          )}

          {customerDueAlert && (
            <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
              <p className="font-semibold">
                ⚠️ সতর্কতা!{' '}
                {customerDueAlert.customers?.length
                  ? customerDueAlert.customers
                      .map((c) => (c.phone ? `${c.name} (${c.phone})` : c.name))
                      .join(', ')
                  : 'এই কাস্টমারের'}{' '}
                — আগে থেকেই ₹{customerDueAlert.total} ডিউ আছে (
                {customerDueAlert.billsCount}টি বিল)
                {isDueBill ? ' — আবার ডিউ দিচ্ছেন!' : ' (নগদ/UPI বিল করছেন)'}
              </p>
              {customerDueAlert.customers?.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customerDueAlert.customers.map((c, idx) => (
                    <button
                      key={`${c.name}-${c.phone}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (c.name && c.name !== 'নাম নেই')
                          setCustomerName(toTitleCase(c.name));
                        if (c.phone) setCustomerPhone(c.phone);
                        setShowSuggestions(false);
                      }}
                      className="rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                    >
                      {c.name} {c.phone ? `• ${c.phone}` : ''} বসান
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">মোট বিল:</span>
              <strong className="text-slate-900">₹{totalAmount}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">জমা:</span>
              <strong className="text-slate-900">₹{effectivePaid}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">ছাড় (Discount):</span>
              <strong className="text-slate-900">₹{discountAmount}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">বাকি (Due):</span>
              <strong className="text-rose-700">₹{dueAmount}</strong>
            </div>
          </div>

          <button
            type="submit"
            disabled={
              submitting ||
              !shopId ||
              cart.length === 0 ||
              (isBelowMinPrice && !adminPinApproved)
            }
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 simple-btn-primary"
          >
            <Receipt className="h-4 w-4" />
            {submitting
              ? 'বিল সেভ হচ্ছে...'
              : `বিল সম্পন্ন করুন (₹${effectivePaid})`}
          </button>

          {showPinModal && (
            <OwnerPasswordModal
              title="Admin PIN দিয়ে অনুমোদন করুন"
              description="অনুমোদিত সর্বনিম্ন বিক্রয়মূল্যের কমে বিল করার জন্য Owner পাসওয়ার্ড/পিন দিন।"
              onConfirm={async () => {
                setAdminPinApproved(true);
                setShowPinModal(false);
              }}
              onClose={() => setShowPinModal(false)}
            />
          )}
        </form>
      </div>

      {weightTargetPart && (
        <TwoWayWeightPriceModal
          part={weightTargetPart}
          ratePerKg={getUnitPrice(weightTargetPart, customerType)}
          onClose={() => setWeightTargetPart(null)}
          onConfirm={handleConfirmWeightItem}
        />
      )}
    </div>
  );
}
