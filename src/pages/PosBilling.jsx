import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import {
  Camera, CheckCircle2, ClipboardList, Contact, FileText, Image as ImageIcon,
  ImagePlus, Layers, MessageCircle, Minus, Package, Phone, Plus, Printer,
  Receipt, RefreshCw, Scale, Search, ShieldCheck, ShoppingCart, Star, Trash2,
  Warehouse, X,
} from 'lucide-react';
import { logActivity } from '../services/auditService';
import {
  buildBillTextMessage, createBrandedBillImageBlob, createBrandedBillPdfBlob,
  openWhatsAppText, shareFileOrFallback,
} from '../services/whatsappShareService';

function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function getPosLabels(businessType) {
  if (businessType === 'grocery') {
    return { selectTitle: 'পণ্য নির্বাচন', searchPlaceholder: 'পণ্যের নাম, ব্র্যান্ড বা কোড খুঁজুন...', emptyList: 'কোনো পণ্য পাওয়া যায়নি।', customerPlaceholder: 'যেমন: Raju Das' };
  }
  if (businessType === 'stationery') {
    return { selectTitle: 'আইটেম নির্বাচন', searchPlaceholder: 'আইটেমের নাম, সাইজ বা কোড খুঁজুন...', emptyList: 'কোনো আইটেম পাওয়া যায়নি।', customerPlaceholder: 'যেমন: Suman Roy' };
  }
  return { selectTitle: 'পার্টস নির্বাচন', searchPlaceholder: 'পার্টসের নাম, মডেল বা কোড খুঁজুন...', emptyList: 'কোনো পার্টস পাওয়া যায়নি।', customerPlaceholder: 'যেমন: Raju Garage' };
}

function getVariantLabel(part) {
  const m = String(part?.bike_model || '').trim();
  if (!m || ['General', 'Standard', 'Universal'].includes(m)) return '';
  return m;
}

function getBrandLabel(part) {
  const b = String(part?.brand || '').trim();
  if (!b || b === 'Generic') return '';
  return b;
}

function getPackMeta(part, unitPrice) {
  const packUnit = String(part?.pack_unit || '').trim();
  const packSize = Number(part?.pack_size || 0);
  if (!packUnit || !Number.isFinite(packSize) || packSize <= 0) return null;
  const customPrice = Number(part?.pack_price || 0);
  const packPrice = Number.isFinite(customPrice) && customPrice > 0
    ? Number(customPrice.toFixed(2))
    : Number((Number(unitPrice || 0) * packSize).toFixed(2));
  return { packUnit, packSize, packPrice };
}

function getCartBaseQtyForPart(cartList, partId) {
  return cartList.reduce((sum, item) => {
    if (String(item.part.id) !== String(partId)) return sum;
    const qtyNum = Number(item.qty || 0);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) return sum;
    return sum + (item.isPack ? qtyNum * Number(item.packSize || 1) : qtyNum);
  }, 0);
}

function printBillReceipt(bill, shopInfo, paperSize = '58mm') {
  const is80 = paperSize === '80mm';
  const pageW = is80 ? '80mm' : '58mm';
  const bodyW = is80 ? '74mm' : '54mm';
  const dateStr = bill.createdAt ? new Date(bill.createdAt).toLocaleString('en-IN') : new Date().toLocaleString('en-IN');

  const rowsHtml = (bill.items || []).map((it) => `
    <tr><td colspan="3" style="padding-top:4px;font-weight:700;">${escapeHtml(it.part_name || 'Item')}</td></tr>
    <tr style="border-bottom:1px dotted #aaa;">
      <td style="padding-bottom:4px;color:#333;">${escapeHtml(formatQty(it.qty))} × ₹${escapeHtml(Number(it.unit_price || 0).toFixed(2))}</td>
      <td></td>
      <td style="padding-bottom:4px;text-align:right;font-weight:700;">₹${escapeHtml(Number(it.line_total || 0).toFixed(2))}</td>
    </tr>`).join('');

  const html = `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(bill.billNumber || 'Bill')}</title>
  <style>@page{size:${pageW} auto;margin:2mm;}*{box-sizing:border-box;}body{width:${bodyW};margin:0 auto;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:${is80 ? '12px' : '11px'};color:#000;line-height:1.35;}.center{text-align:center;}.line{border-top:1px dashed #000;margin:6px 0;}table{width:100%;border-collapse:collapse;}.row{display:flex;justify-content:space-between;margin:2px 0;}.bold{font-weight:700;}</style></head>
  <body>
    <div class="center"><div style="font-size:${is80 ? '16px' : '14px'};font-weight:800;">${escapeHtml(shopInfo?.name || 'Shop')}</div>${shopInfo?.ownerPhone ? `<div>Ph: ${escapeHtml(shopInfo.ownerPhone)}</div>` : ''}</div>
    <div class="line"></div>
    <div class="row"><span>Bill:</span><span class="bold">${escapeHtml(bill.billNumber || '-')}</span></div>
    <div class="row"><span>Date:</span><span>${escapeHtml(dateStr)}</span></div>
    <div class="row"><span>Customer:</span><span>${escapeHtml(bill.customerName || 'Walk-in')}</span></div>
    ${bill.customerPhone ? `<div class="row"><span>Phone:</span><span>${escapeHtml(bill.customerPhone)}</span></div>` : ''}
    <div class="line"></div><table>${rowsHtml}</table><div class="line"></div>
    <div class="row bold"><span>Total:</span><span>₹${Number(bill.totalAmount || 0).toFixed(2)}</span></div>
    ${Number(bill.discountAmount || 0) > 0 ? `<div class="row"><span>Discount:</span><span>-₹${Number(bill.discountAmount).toFixed(2)}</span></div>` : ''}
    <div class="row"><span>Paid:</span><span>₹${Number(bill.paidAmount || 0).toFixed(2)}</span></div>
    ${Number(bill.dueAmount || 0) > 0 ? `<div class="row bold"><span>Due:</span><span>₹${Number(bill.dueAmount).toFixed(2)}</span></div>` : ''}
    <div class="line"></div><div class="center" style="margin-top:6px;">ধন্যবাদ! আবার আসবেন।</div>
  </body></html>`;

  const printWin = window.open('', '_blank', 'width=400,height=650');
  if (printWin) {
    printWin.document.open(); printWin.document.write(html); printWin.document.close(); printWin.focus();
    setTimeout(() => { try { printWin.print(); } catch {} }, 250);
    return;
  }
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open(); doc.write(html); doc.close();
    setTimeout(() => { try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } finally { setTimeout(() => iframe.remove(), 1000); } }, 250);
  }
}

function createThermalBwPngBlob(bill, shopInfo) {
  const width = 384; // 58mm thermal head standard width
  const items = Array.isArray(bill.items) ? bill.items : [];
  const height = Math.max(360, 260 + items.length * 46);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(String(shopInfo?.name || 'Shop').slice(0, 26), width / 2, 34);
  if (shopInfo?.ownerPhone) {
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(`Ph: ${shopInfo.ownerPhone}`, width / 2, 56);
  }

  ctx.textAlign = 'left';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.moveTo(12, 70); ctx.lineTo(width - 12, 70); ctx.stroke();

  let y = 92;
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`Bill: ${bill.billNumber || '-'}`, 12, y); y += 20;
  ctx.font = '13px monospace';
  ctx.fillText(`Date: ${new Date(bill.createdAt || Date.now()).toLocaleString('en-IN')}`, 12, y); y += 18;
  ctx.fillText(`Cust: ${String(bill.customerName || 'Walk-in').slice(0, 26)}`, 12, y); y += 14;

  ctx.beginPath(); ctx.moveTo(12, y); ctx.lineTo(width - 12, y); ctx.stroke();
  y += 22;

  items.forEach((it) => {
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(String(it.part_name || 'Item').slice(0, 32), 12, y);
    y += 18;
    ctx.font = '13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${formatQty(it.qty)} x Rs.${Number(it.unit_price || 0).toFixed(2)}`, 12, y);
    ctx.textAlign = 'right';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`Rs.${Number(it.line_total || 0).toFixed(2)}`, width - 12, y);
    ctx.textAlign = 'left';
    y += 22;
  });

  ctx.beginPath(); ctx.moveTo(12, y); ctx.lineTo(width - 12, y); ctx.stroke();
  y += 24;

  const drawRow = (label, val, bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}15px monospace`;
    ctx.textAlign = 'left'; ctx.fillText(label, 12, y);
    ctx.textAlign = 'right'; ctx.fillText(val, width - 12, y);
    y += 22;
  };
  drawRow('Total:', `Rs.${Number(bill.totalAmount || 0).toFixed(2)}`, true);
  if (Number(bill.discountAmount || 0) > 0) drawRow('Discount:', `-Rs.${Number(bill.discountAmount).toFixed(2)}`);
  drawRow('Paid:', `Rs.${Number(bill.paidAmount || 0).toFixed(2)}`);
  if (Number(bill.dueAmount || 0) > 0) drawRow('Due:', `Rs.${Number(bill.dueAmount).toFixed(2)}`, true);

  ctx.beginPath(); ctx.moveTo(12, y); ctx.lineTo(width - 12, y); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('ধন্যবাদ! আবার আসবেন।', width / 2, y + 24);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function printViaRawBt(bill, shopInfo) {
  const lines = [
    String(shopInfo?.name || 'SHOP').toUpperCase(),
    shopInfo?.ownerPhone ? `Ph: ${shopInfo.ownerPhone}` : '',
    '--------------------------------',
    `Bill: ${bill.billNumber || '-'}`,
    `Date: ${new Date(bill.createdAt || Date.now()).toLocaleString('en-IN')}`,
    `Cust: ${bill.customerName || 'Walk-in'}`,
    '--------------------------------',
    ...(bill.items || []).map((it) => `${String(it.part_name || 'Item').slice(0, 28)}\n  ${formatQty(it.qty)} x ${Number(it.unit_price || 0).toFixed(2)} = Rs.${Number(it.line_total || 0).toFixed(2)}`),
    '--------------------------------',
    `Total: Rs.${Number(bill.totalAmount || 0).toFixed(2)}`,
    Number(bill.discountAmount || 0) > 0 ? `Discount: Rs.${Number(bill.discountAmount).toFixed(2)}` : '',
    `Paid: Rs.${Number(bill.paidAmount || 0).toFixed(2)}`,
    Number(bill.dueAmount || 0) > 0 ? `Due: Rs.${Number(bill.dueAmount).toFixed(2)}` : '',
    '--------------------------------',
    'Thank You! Visit Again.',
    '\n\n\n',
  ].filter(Boolean).join('\n');

  const base64 = btoa(unescape(encodeURIComponent(lines)));
  window.location.href = `rawbt:base64,${base64}`;
}

function TwoWayWeightPriceModal({ part, ratePerKg, onClose, onConfirm }) {
  const maxStock = Number(part?.current_stock ?? part?.stock_qty ?? 0);
  const safeRate = Math.max(0, Number(ratePerKg || 0));
  const [kgInput, setKgInput] = useState('1');
  const [gramInput, setGramInput] = useState('1000');
  const [priceInput, setPriceInput] = useState(safeRate > 0 ? String(Number(safeRate.toFixed(2))) : '');

  const parsedKg = Number(kgInput || 0);
  const parsedPrice = Number(priceInput || 0);
  const isOverStock = maxStock > 0 && parsedKg > maxStock;
  const isValid = parsedKg > 0 && safeRate > 0 && !isOverStock;

  const updateFromKg = (rawVal) => {
    setKgInput(rawVal);
    if (rawVal === '') { setGramInput(''); setPriceInput(''); return; }
    const kg = parseFloat(rawVal);
    if (!Number.isFinite(kg) || kg < 0) return;
    setGramInput(String(Math.round(kg * 1000)));
    setPriceInput(String(Number((kg * safeRate).toFixed(2))));
  };

  const updateFromGrams = (rawVal) => {
    setGramInput(rawVal);
    if (rawVal === '') { setKgInput(''); setPriceInput(''); return; }
    const gm = parseFloat(rawVal);
    if (!Number.isFinite(gm) || gm < 0) return;
    const kg = Number((gm / 1000).toFixed(3));
    setKgInput(String(kg));
    setPriceInput(String(Number((kg * safeRate).toFixed(2))));
  };

  const updateFromPrice = (rawVal) => {
    setPriceInput(rawVal);
    if (rawVal === '') { setKgInput(''); setGramInput(''); return; }
    const amt = parseFloat(rawVal);
    if (!Number.isFinite(amt) || amt < 0 || safeRate <= 0) return;
    const kg = Number((amt / safeRate).toFixed(3));
    setKgInput(String(kg));
    setGramInput(String(Math.round(kg * 1000)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <form onSubmit={(e) => { e.preventDefault(); if (!isValid) return; const finalKg = Number(parsedKg.toFixed(3)); onConfirm({ qty: finalKg, unitPrice: safeRate, lineTotal: Number((finalKg * safeRate).toFixed(2)), unitLabel: 'kg' }); }} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-3">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-600" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">{part?.part_name || part?.name}</h3>
              <p className="text-xs font-semibold text-slate-500">দর: <strong className="text-blue-700">₹{safeRate}/kg</strong> • স্টক: <strong>{formatQty(maxStock)} kg</strong></p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-700">টাকা লিখুন (₹) → ওজন অটো বের হবে</label>
          <input type="number" step="0.01" min="0" inputMode="decimal" value={priceInput} onChange={(e) => updateFromPrice(e.target.value)} placeholder="যেমন: 50" className="w-full rounded-xl border-2 border-blue-300 bg-blue-50/40 px-3 py-2.5 text-lg font-extrabold focus:border-blue-600 focus:outline-none" />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div><label className="mb-1 block text-xs font-bold text-slate-700">ওজন (kg)</label><input type="number" step="0.001" min="0" inputMode="decimal" value={kgInput} onChange={(e) => updateFromKg(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold" /></div>
          <div><label className="mb-1 block text-xs font-bold text-slate-700">ওজন (গ্রাম)</label><input type="number" step="1" min="0" inputMode="numeric" value={gramInput} onChange={(e) => updateFromGrams(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold" /></div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">{[100, 250, 500, 1000, 2000].map((gm) => <button key={gm} type="button" onClick={() => updateFromGrams(String(gm))} className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950">{gm >= 1000 ? `${gm / 1000} kg` : `${gm}g`}</button>)}</div>
          <div className="flex flex-wrap gap-1.5">{[10, 20, 50, 100, 200].map((amt) => <button key={amt} type="button" onClick={() => updateFromPrice(String(amt))} className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800">₹{amt}</button>)}</div>
        </div>

        {isOverStock && <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">স্টক আছে মাত্র {formatQty(maxStock)} kg!</p>}

        <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-extrabold">
          <span>{formatQty(parsedKg)} kg ({Math.round(parsedKg * 1000)}g)</span>
          <span className="text-blue-700">₹{Number.isFinite(parsedPrice) ? Number(parsedPrice.toFixed(2)) : 0}</span>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700">বাতিল</button>
          <button type="submit" disabled={!isValid} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50">কার্টে যোগ করুন</button>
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
    const raw = shop?.features && typeof shop.features === 'object' ? shop.features : {};
    const isBike = businessType === 'bike_parts';
    const isGrocery = businessType === 'grocery';
    const isStationery = businessType === 'stationery';
    const base = auth.shopFeatures || {};
    return {
      businessType,
      fastSelection: Boolean(base.fastSelection ?? raw.fast_selection ?? (isGrocery || isStationery)),
      enableWeightBilling: Boolean(base.enableWeightBilling ?? raw.enable_weight_billing ?? isGrocery),
      enablePackBilling: Boolean(base.enablePackBilling ?? raw.enable_pack_billing ?? (isGrocery || isStationery)),
      enableMechanicRate: Boolean(base.enableMechanicRate ?? raw.enable_mechanic_rate ?? isBike),
      enableBikeModel: Boolean(base.enableBikeModel ?? raw.enable_bike_model ?? isBike),
      enableRackLocation: Boolean(base.enableRackLocation ?? raw.enable_rack_location ?? (isBike || isStationery)),
      defaultPrintSize: ['58mm', '80mm', 'thermal_png', 'rawbt'].includes(raw.default_print_size) ? raw.default_print_size : '58mm',
      autoPrintAfterBill: Boolean(raw.auto_print_after_bill),
      barcodeScannerMode: raw.barcode_scanner_mode === 'usb_bt_scanner' ? 'usb_bt_scanner' : 'phone_camera',
    };
  }, [auth.shopFeatures, businessType, shop?.features]);

  const labels = useMemo(() => getPosLabels(businessType), [businessType]);
  const shopDisplayName = shop?.name || shop?.shop_name || 'Shop';
  const shopBrandPayload = useMemo(() => ({ name: shopDisplayName, englishName: String(shopDisplayName).toUpperCase(), ownerPhone: shop?.phone || shop?.owner_phone || '' }), [shopDisplayName, shop?.phone, shop?.owner_phone]);

  const [parts, setParts] = useState([]);
  const [loadingParts, setLoadingParts] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [posViewTab, setPosViewTab] = useState('fast');
  const [variantGroupKey, setVariantGroupKey] = useState(null);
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
  const searchInputRef = useRef(null);
  const customerBoxRef = useRef(null);
  const scannerContainerId = 'pos-qr-scanner';

  useEffect(() => { if (!shopFeatures.enableMechanicRate && customerType === 'mechanic') setCustomerType('retail'); }, [shopFeatures.enableMechanicRate, customerType]);
  useEffect(() => { if (shopFeatures.barcodeScannerMode === 'usb_bt_scanner') searchInputRef.current?.focus(); }, [shopFeatures.barcodeScannerMode]);

  const loadParts = useCallback(async () => {
    if (!shopId) { setParts([]); setLoadingParts(false); return; }
    setLoadingParts(true); setError('');
    const { data, error: fetchError } = await supabase.from('parts').select('*').eq('shop_id', shopId).order('part_name', { ascending: true });
    if (fetchError) { setError(fetchError.message || 'আইটেম লোড করা যায়নি'); setParts([]); }
    else setParts(data || []);
    setLoadingParts(false);
  }, [shopId]);

  const loadCustomerOrders = useCallback(async () => {
    if (!shopId) { setCustomerOrders([]); setLoadingOrders(false); return; }
    setLoadingOrders(true);
    const { data, error: ordErr } = await supabase.from('customer_orders').select('*').eq('shop_id', shopId).order('created_at', { ascending: false }).limit(40);
    if (ordErr) { setError((prev) => prev || `Customer orders লোড হয়নি: ${ordErr.message}`); setCustomerOrders([]); }
    else setCustomerOrders(data || []);
    setLoadingOrders(false);
  }, [shopId]);

  const stopScanner = useCallback(async () => {
    const activeScanner = scannerRef.current; scannerRef.current = null; scanLockRef.current = false;
    await stopSafeScanner(activeScanner);
    if (isMountedRef.current) { setScanning(false); setStartingCamera(false); }
  }, []);

  useEffect(() => {
    isMountedRef.current = true; loadParts(); loadCustomerOrders();
    const channel = supabase.channel(`pos-customer-orders-live-${shopId || 'none'}`).on('postgres_changes', { event: '*', schema: 'public', table: 'customer_orders' }, () => loadCustomerOrders()).subscribe();
    const onVis = () => { if (document.hidden) stopScanner(); };
    const onOut = (e) => { if (customerBoxRef.current && !customerBoxRef.current.contains(e.target)) setShowSuggestions(false); };
    document.addEventListener('visibilitychange', onVis); document.addEventListener('mousedown', onOut);
    return () => {
      isMountedRef.current = false; supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', onVis); document.removeEventListener('mousedown', onOut);
      stopSafeScanner(scannerRef.current); scannerRef.current = null;
    };
  }, [loadCustomerOrders, loadParts, shopId, stopScanner]);

  const handlePickFromContacts = async () => {
    setError(''); setMessage(''); if (!shopId) return;
    if (navigator.contacts && typeof navigator.contacts.select === 'function') {
      try {
        const selected = await navigator.contacts.select(['name', 'tel'], { multiple: false });
        if (selected?.length > 0) {
          const pickedName = toTitleCase(selected[0]?.name?.[0] || '');
          const cleanTel = normalizeIndianPhone(selected[0]?.tel?.[0] || '');
          if (pickedName) setCustomerName(pickedName);
          if (cleanTel) setCustomerPhone(cleanTel);
          return;
        }
      } catch (err) { if (err?.name === 'AbortError') return; }
    }
    const q = customerName.trim() || customerPhone.trim();
    const { data, error: lookupErr } = await supabase.from('bills').select('customer_name, customer_phone').eq('shop_id', shopId).not('customer_phone', 'is', null).ilike('customer_name', q ? `%${q}%` : '%').order('created_at', { ascending: false }).limit(1);
    if (!lookupErr && data?.length > 0 && data[0].customer_phone) {
      if (data[0].customer_name) setCustomerName(toTitleCase(data[0].customer_name));
      setCustomerPhone(normalizeIndianPhone(data[0].customer_phone));
      return setMessage(`আগের কাস্টমার: ${toTitleCase(data[0].customer_name || '')} (${data[0].customer_phone})`);
    }
    setError('নতুন কাস্টমার হলে নাম ও ১০ ডিজিটের ফোন নম্বর একবার লিখুন।');
  };

  const getUnitPrice = useCallback((part, type = customerType) => {
    if (shopFeatures.enableMechanicRate && type === 'mechanic') {
      const mech = Number(part.mechanic_rate ?? part.mechanic_price);
      if (mech > 0) return mech;
    }
    return Number(part.retail_mrp ?? part.retail_price ?? 0);
  }, [customerType, shopFeatures.enableMechanicRate]);

  const getMinUnitPrice = useCallback((part, type = customerType) => {
    if (shopFeatures.enableMechanicRate && type === 'mechanic') {
      const minMech = Number(part.min_mechanic_price);
      return Number.isFinite(minMech) && minMech > 0 ? minMech : getUnitPrice(part, 'mechanic');
    }
    const minRet = Number(part.min_retail_price);
    return Number.isFinite(minRet) && minRet > 0 ? minRet : getUnitPrice(part, 'retail');
  }, [customerType, getUnitPrice, shopFeatures.enableMechanicRate]);

  useEffect(() => {
    setCart((prev) => prev.map((item) => {
      if (item.isPack) {
        const meta = getPackMeta(item.part, getUnitPrice(item.part, customerType));
        const unitPrice = meta ? meta.packPrice : item.unitPrice;
        const qtyNum = Math.max(1, Number(item.qty) || 1);
        return { ...item, unitPrice, lineTotal: Number((unitPrice * qtyNum).toFixed(2)) };
      }
      const unitPrice = getUnitPrice(item.part, customerType);
      const isWeight = item.unitLabel === 'kg' || item.part.unit_type === 'weight';
      const qtyNum = isWeight ? Math.max(0.001, Number(item.qty) || 0.001) : Math.max(1, Number(item.qty) || 1);
      return { ...item, unitPrice, lineTotal: Number((unitPrice * qtyNum).toFixed(2)) };
    }));
    setAdminPinApproved(false);
  }, [customerType, getUnitPrice]);

  useEffect(() => { setAdminPinApproved(false); }, [paidInput, cart.length]);

  const addToCart = useCallback((part) => {
    setError(''); setMessage('');
    const partLabel = part.part_name || part.name || 'Item';
    const available = Number(part.current_stock ?? part.stock_qty ?? 0);
    if (available <= 0) return setError(`"${partLabel}"-এর দোকান স্টক নেই (0)${Number(part.godown_stock || 0) > 0 ? ` — গোডাউনে ${formatQty(part.godown_stock)} আছে!` : '।'}`);
    const unitPrice = getUnitPrice(part, customerType);
    setCart((prev) => {
      const usedBase = getCartBaseQtyForPart(prev, part.id);
      if (usedBase + 1 > available) { setError(`"${partLabel}"-এর সর্বোচ্চ দোকান স্টক ${formatQty(available)} আছে।`); return prev; }
      const idx = prev.findIndex((x) => x.part.id === part.id && x.unitLabel === 'pcs');
      if (idx > -1) {
        const nextQty = Math.max(1, Number(prev[idx].qty) || 1) + 1;
        const updated = [...prev];
        updated[idx] = { ...updated[idx], qty: nextQty, unitPrice, lineTotal: Number((unitPrice * nextQty).toFixed(2)) };
        return updated;
      }
      return [...prev, { part, qty: 1, unitPrice, lineTotal: unitPrice, unitLabel: 'pcs', isPack: false }];
    });
  }, [customerType, getUnitPrice]);

  const addPackToCart = useCallback((part) => {
    setError(''); setMessage('');
    const partLabel = part.part_name || part.name || 'Item';
    const packMeta = getPackMeta(part, getUnitPrice(part, customerType));
    if (!packMeta) return;
    const available = Number(part.current_stock ?? part.stock_qty ?? 0);
    const baseUnit = shopFeatures.enableWeightBilling && part.unit_type === 'weight' ? 'kg' : 'pcs';
    const labelKey = `pack:${packMeta.packUnit}`;
    setCart((prev) => {
      const usedBase = getCartBaseQtyForPart(prev, part.id);
      if (usedBase + packMeta.packSize > available) { setError(`"${partLabel}"-এর ১ ${packMeta.packUnit} দেওয়ার মতো দোকান স্টক নেই! বাকি: ${formatQty(available - usedBase)} ${baseUnit}`); return prev; }
      const idx = prev.findIndex((x) => x.part.id === part.id && x.unitLabel === labelKey);
      if (idx > -1) {
        const nextQty = Math.max(1, Number(prev[idx].qty) || 1) + 1;
        const updated = [...prev];
        updated[idx] = { ...updated[idx], qty: nextQty, unitPrice: packMeta.packPrice, lineTotal: Number((packMeta.packPrice * nextQty).toFixed(2)) };
        return updated;
      }
      return [...prev, { part, qty: 1, unitPrice: packMeta.packPrice, lineTotal: packMeta.packPrice, unitLabel: labelKey, isPack: true, packUnit: packMeta.packUnit, packSize: packMeta.packSize, baseUnit }];
    });
  }, [customerType, getUnitPrice, shopFeatures.enableWeightBilling]);

  const handleSelectPart = useCallback((part) => {
    const isWeightItem = shopFeatures.enableWeightBilling && part.unit_type === 'weight';
    if (isWeightItem) {
      setError(''); setMessage('');
      const available = Number(part.current_stock ?? part.stock_qty ?? 0);
      if (available <= 0) return setError(`"${part.part_name || part.name}"-এর দোকান স্টক নেই (0 kg)${Number(part.godown_stock || 0) > 0 ? ` — গোডাউনে ${formatQty(part.godown_stock)} kg আছে!` : '।'}`);
      setWeightTargetPart(part); return;
    }
    addToCart(part);
  }, [addToCart, shopFeatures.enableWeightBilling]);

  const handleConfirmWeightItem = useCallback(({ qty, unitPrice, lineTotal }) => {
    if (!weightTargetPart) return;
    const part = weightTargetPart;
    setCart((prev) => {
      const usedOther = prev.reduce((sum, x) => (String(x.part.id) !== String(part.id) || x.unitLabel === 'kg' ? sum : sum + (x.isPack ? Number(x.qty || 0) * Number(x.packSize || 1) : Number(x.qty || 0))), 0);
      const maxStock = Number(part.current_stock ?? part.stock_qty ?? 0);
      const remaining = Math.max(0, Number((maxStock - usedOther).toFixed(3)));
      const idx = prev.findIndex((x) => x.part.id === part.id && x.unitLabel === 'kg');
      if (idx > -1) {
        const nextQty = Number((Number(prev[idx].qty || 0) + qty).toFixed(3));
        const safeQty = maxStock > 0 ? Math.min(nextQty, remaining) : nextQty;
        const updated = [...prev];
        updated[idx] = { ...updated[idx], qty: safeQty, unitPrice, lineTotal: Number((unitPrice * safeQty).toFixed(2)), unitLabel: 'kg', isPack: false };
        return updated;
      }
      const safeQty = maxStock > 0 ? Math.min(qty, remaining) : qty;
      return [...prev, { part, qty: safeQty, unitPrice, lineTotal: Number((unitPrice * safeQty).toFixed(2)), unitLabel: 'kg', isPack: false }];
    });
    setWeightTargetPart(null);
    setMessage(`${part.part_name || part.name} — ${formatQty(qty)} kg (₹${lineTotal}) কার্টে যোগ হয়েছে।`);
  }, [weightTargetPart]);

  const handleLoadOrderToCart = (order) => {
    setError(''); setMessage('');
    const nextCart = [], skippedNames = [];
    for (const row of Array.isArray(order.items) ? order.items : []) {
      const matchedPart = parts.find((p) => String(p.id) === String(row.part_id) || (row.sku && (String(p.barcode || '').toLowerCase() === String(row.sku).toLowerCase() || String(p.sku || '').toLowerCase() === String(row.sku).toLowerCase())) || (row.name && String(p.part_name || p.name || '').toLowerCase() === String(row.name).toLowerCase()));
      if (!matchedPart) { skippedNames.push(row.name || 'Unknown Item'); continue; }
      const available = Number(matchedPart.current_stock ?? matchedPart.stock_qty ?? 0);
      const isWeight = shopFeatures.enableWeightBilling && matchedPart.unit_type === 'weight';
      const reqQty = isWeight ? Math.max(0.05, Number(row.qty) || 0.5) : Math.max(1, Number(row.qty) || 1);
      const safeQty = available > 0 ? Math.min(reqQty, available) : reqQty;
      const unitPrice = getUnitPrice(matchedPart, customerType);
      nextCart.push({ part: matchedPart, qty: safeQty, unitPrice, lineTotal: Number((unitPrice * safeQty).toFixed(2)), unitLabel: isWeight ? 'kg' : 'pcs', isPack: false });
    }
    setCustomerName(toTitleCase(order.customer_name || '')); setCustomerPhone(normalizeIndianPhone(order.customer_phone || ''));
    setActiveOrderId(order.id); setCart(nextCart); setShowSuggestions(false);
    if (skippedNames.length > 0) setError(`কিছু আইটেম মেলেনি: ${skippedNames.join(', ')}`);
    else setMessage(`${toTitleCase(order.customer_name)}-এর অর্ডার কার্টে লোড হয়েছে।`);
  };

  const handleUpdateOrderStatus = async (orderId, nextStatus, orderObj = null) => {
    if (!shopId) return;
    setUpdatingOrderId(orderId); setError('');
    const { error: updErr } = await supabase.from('customer_orders').update({ status: nextStatus }).eq('id', orderId).eq('shop_id', shopId);
    if (updErr) setError(`অর্ডার আপডেট হয়নি: ${updErr.message}`);
    else {
      setCustomerOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)));
      setMessage(`অর্ডার #${String(orderId).slice(0, 8)} → ${nextStatus}`);
      if (nextStatus === 'cancelled' && orderObj) {
        const phone = normalizeIndianPhone(orderObj.customer_phone);
        if (phone) window.open(`https://wa.me/91${phone}?text=${encodeURIComponent(`নমস্কার ${toTitleCase(orderObj.customer_name || 'গ্রাহক')}, ${shopDisplayName} থেকে বলছি। দুঃখিত, আপনার অর্ডার #${String(orderId).slice(0, 8)} বাতিল করা হয়েছে।`)}`, '_blank', 'noopener,noreferrer');
      }
    }
    setUpdatingOrderId(null);
  };

  const handleDecodedCode = useCallback(async (decodedText) => {
    if (scanLockRef.current) return;
    const rawCode = (decodedText || '').trim(); const code = rawCode.toLowerCase();
    if (!code) return;
    scanLockRef.current = true;
    const matched = parts.find((p) => (p.barcode || '').toLowerCase() === code || (p.part_number || '').toLowerCase() === code || (p.sku || '').toLowerCase() === code);
    if (matched) { handleSelectPart(matched); setMessage(`স্ক্যান: ${matched.part_name || matched.name}`); }
    else { setSearch(rawCode); setMessage(`স্ক্যান: ${rawCode}`); }
    await stopScanner();
  }, [parts, handleSelectPart, stopScanner]);

  const handleSearchKeyDown = (e) => {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = parts.find((p) => (p.barcode || '').toLowerCase() === q || (p.part_number || '').toLowerCase() === q || (p.sku || '').toLowerCase() === q);
    if (exact) {
      e.preventDefault();
      handleSelectPart(exact);
      setSearch('');
    }
  };

  const startScanner = async () => {
    setError(''); setMessage('');
    if (!window.isSecureContext && location.hostname !== 'localhost') return setError('ক্যামেরা চালানোর জন্য HTTPS সংযোগ প্রয়োজন।');
    if (!navigator.mediaDevices?.getUserMedia) return setError('ক্যামেরা সাপোর্ট নেই। "ছবি" বাটন ব্যবহার করুন।');
    setStartingCamera(true); setScanning(true);
    await stopSafeScanner(scannerRef.current); scannerRef.current = null; scanLockRef.current = false;
    await new Promise((r) => setTimeout(r, 160));
    if (!isMountedRef.current) return;
    const instance = await startSafeScanner(scannerContainerId, (txt) => handleDecodedCode(txt), (err) => {
      if (!isMountedRef.current) return;
      setError(/permission|notallowed/i.test(String(err || '')) ? 'Settings থেকে Camera Allow করুন।' : String(err || 'ক্যামেরা চালু করা যায়নি।'));
      setScanning(false); setStartingCamera(false);
    });
    if (!isMountedRef.current) { await stopSafeScanner(instance); return; }
    scannerRef.current = instance; setStartingCamera(false);
    if (!instance) setScanning(false);
  };

  const handlePhotoScan = async (e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    setError(''); setMessage('');
    try {
      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'] });
        const barcodes = await detector.detect(await createImageBitmap(file));
        if (barcodes?.length > 0 && barcodes[0].rawValue) return await handleDecodedCode(barcodes[0].rawValue);
      }
      const { Html5Qrcode } = await import('html5-qrcode');
      const tempId = 'pos-file-scanner-temp';
      let tempEl = document.getElementById(tempId);
      if (!tempEl) { tempEl = document.createElement('div'); tempEl.id = tempId; tempEl.style.display = 'none'; document.body.appendChild(tempEl); }
      const tempScanner = new Html5Qrcode(tempId, false);
      try { await handleDecodedCode(await tempScanner.scanFile(file, true)); }
      finally { try { await tempScanner.clear(); } catch {} }
    } catch { setError('ছবি থেকে বারকোড পড়া যায়নি।'); }
  };

  const updateCartQty = (partId, unitLabel, delta) => {
    setError('');
    setCart((prev) => prev.map((item) => {
      if (item.part.id !== partId || item.unitLabel !== unitLabel) return item;
      const step = unitLabel === 'kg' ? 0.25 : 1;
      const nextQty = Number(((Number(item.qty) || 0) + delta * step).toFixed(3));
      if (nextQty <= 0) return null;
      const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
      const otherBase = prev.reduce((s, x) => (x.part.id !== partId || x.unitLabel === unitLabel ? s : s + (x.isPack ? Number(x.qty || 0) * Number(x.packSize || 1) : Number(x.qty || 0))), 0);
      const nextBase = item.isPack ? nextQty * Number(item.packSize || 1) : nextQty;
      if (otherBase + nextBase > maxStock) { setError(`"${item.part.part_name || 'Item'}"-এর স্টক ${formatQty(maxStock)} এর বেশি নয়।`); return item; }
      return { ...item, qty: nextQty, lineTotal: Number((item.unitPrice * nextQty).toFixed(2)) };
    }).filter(Boolean));
  };

  const setCartQty = (partId, unitLabel, rawValue) => {
    setError('');
    if (rawValue === '') return setCart((prev) => prev.map((it) => (it.part.id === partId && it.unitLabel === unitLabel ? { ...it, qty: '', lineTotal: 0 } : it)));
    const parsed = unitLabel === 'kg' ? parseFloat(rawValue) : parseInt(rawValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setCart((prev) => prev.map((item) => {
      if (item.part.id !== partId || item.unitLabel !== unitLabel) return item;
      const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
      const otherBase = prev.reduce((s, x) => (x.part.id !== partId || x.unitLabel === unitLabel ? s : s + (x.isPack ? Number(x.qty || 0) * Number(x.packSize || 1) : Number(x.qty || 0))), 0);
      const avail = Math.max(0, maxStock - otherBase);
      const maxRow = item.isPack ? Math.max(0, Math.floor(avail / Number(item.packSize || 1))) : avail;
      const safeQty = Math.min(parsed, maxRow);
      if (parsed > maxRow) setError(`"${item.part.part_name || 'Item'}"-এর স্টক ${formatQty(maxStock)} এর বেশি নয়।`);
      return { ...item, qty: safeQty, lineTotal: Number((item.unitPrice * safeQty).toFixed(2)) };
    }));
  };

  const removeFromCart = (partId, unitLabel) => setCart((prev) => prev.filter((item) => !(item.part.id === partId && item.unitLabel === unitLabel)));

  const totalAmount = Number(cart.reduce((s, item) => s + Number(item.lineTotal || 0), 0).toFixed(2));
  const totalMinAllowed = cart.reduce((s, item) => s + (item.isPack ? Number(item.unitPrice || 0) : getMinUnitPrice(item.part, customerType)) * Math.max(0.001, Number(item.qty) || 0), 0);
  const effectivePaid = (() => { if (paidInput !== '') { const v = Number(paidInput); if (Number.isFinite(v) && v >= 0) return v; } return sellOnDue ? 0 : totalAmount; })();
  const isDueBill = sellOnDue || paymentMethod === 'due';
  const diffAmount = Math.max(0, Number((totalAmount - effectivePaid).toFixed(2)));
  const discountAmount = isDueBill ? 0 : diffAmount;
  const dueAmount = isDueBill ? diffAmount : 0;
  const isBelowMinPrice = !isDueBill && cart.length > 0 && paidInput !== '' && effectivePaid < totalMinAllowed;

  const fetchOldDueInfo = useCallback(async (nameValue, phoneValue) => {
    if (!shopId) return null;
    const cleanName = toTitleCase(nameValue || '');
    const cleanPhone = String(phoneValue || '').replace(/\D/g, '').slice(0, 10);
    if (!cleanPhone && cleanName.length < 2) return null;
    let query = supabase.from('bills').select('id, bill_number, customer_name, customer_phone, due_amount').eq('shop_id', shopId).gt('due_amount', 0);
    query = cleanPhone ? query.eq('customer_phone', cleanPhone) : query.ilike('customer_name', `%${cleanName}%`);
    const { data, error: dueErr } = await query;
    if (dueErr || !data?.length) return null;
    const seen = new Set(), matchedCustomers = [];
    for (const b of data) {
      const n = toTitleCase(b.customer_name || '') || 'নাম নেই'; const p = String(b.customer_phone || '').trim();
      if (!seen.has(`${n.toLowerCase()}|${p}`)) { seen.add(`${n.toLowerCase()}|${p}`); matchedCustomers.push({ name: n, phone: p }); }
    }
    return { total: Number(data.reduce((s, b) => s + Number(b.due_amount || 0), 0).toFixed(2)), billsCount: data.length, customers: matchedCustomers };
  }, [shopId]);

  useEffect(() => {
    const qName = customerName.trim(), qPhone = customerPhone.replace(/\D/g, '').slice(0, 10);
    if (!shopId || (!qName && !qPhone)) { setCustomerSuggestions([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingSuggestions(true);
      try {
        let query = supabase.from('bills').select('customer_name, customer_phone, due_amount, created_at').eq('shop_id', shopId).not('customer_name', 'is', null).not('customer_phone', 'is', null).order('created_at', { ascending: false }).limit(150);
        if (qPhone.length >= 3) query = query.ilike('customer_phone', `%${qPhone}%`);
        else query = query.ilike('customer_name', `%${qName}%`);
        const { data, error: sugErr } = await query;
        if (cancelled || sugErr || !data) return;
        const dueByPhone = new Map(), customersMap = new Map();
        for (const row of data) {
          const cleanN = toTitleCase(row.customer_name || ''), cleanP = normalizeIndianPhone(row.customer_phone || '');
          if (!cleanN || cleanP.length < 10) continue;
          dueByPhone.set(cleanP, (dueByPhone.get(cleanP) || 0) + Number(row.due_amount || 0));
          const key = `${cleanN.toLowerCase()}|${cleanP}`;
          if (!customersMap.has(key)) customersMap.set(key, { name: cleanN, phone: cleanP });
        }
        const matchedList = Array.from(customersMap.values()).map((c) => ({ ...c, dueTotal: Number((dueByPhone.get(c.phone) || 0).toFixed(2)) })).filter((c) => (!qName || c.name.toLowerCase().includes(qName.toLowerCase())) && (!qPhone || c.phone.includes(qPhone))).slice(0, 6);
        if (!cancelled) setCustomerSuggestions(matchedList);
      } finally { if (!cancelled) setLoadingSuggestions(false); }
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [customerName, customerPhone, shopId]);

  useEffect(() => {
    const cleanName = toTitleCase(customerName), cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);
    if (!shopId || (!cleanPhone && cleanName.length < 2)) { setCustomerDueAlert(null); setCheckingDue(false); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingDue(true);
      const info = await fetchOldDueInfo(cleanName, cleanPhone);
      if (!cancelled) { setCustomerDueAlert(info); setCheckingDue(false); }
    }, 280);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [customerName, customerPhone, fetchOldDueInfo, shopId]);

  const handleCheckout = async (e) => {
    e.preventDefault(); setError(''); setMessage('');
    if (!shopId) return setError('দোকানের তথ্য (shop_id) পাওয়া যায়নি।');
    if (cart.length === 0) return setError('কার্টে অন্তত ১টি আইটেম যোগ করুন।');
    if (isBelowMinPrice && !adminPinApproved) return setError('অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে!');

    const normalizedCart = cart.map((item) => {
      const qtyNum = item.unitLabel === 'kg' ? Math.max(0.001, parseFloat(item.qty) || 0.001) : Math.max(1, parseInt(item.qty, 10) || 1);
      const baseQty = item.isPack ? Number((qtyNum * Number(item.packSize || 1)).toFixed(3)) : qtyNum;
      return { ...item, qty: qtyNum, baseQty, lineTotal: Number((Number(item.unitPrice || 0) * qtyNum).toFixed(2)) };
    });

    const finalTotal = Number(normalizedCart.reduce((s, it) => s + Number(it.lineTotal || 0), 0).toFixed(2));
    const finalPaid = paidInput !== '' ? Math.max(0, Number(paidInput) || 0) : isDueBill ? 0 : finalTotal;
    const finalDiff = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));
    const finalDiscount = isDueBill ? 0 : finalDiff;
    const finalDue = isDueBill ? finalDiff : 0;
    const cleanName = toTitleCase(customerName), cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);

    if (isDueBill && !/^[6-9]\d{9}$/.test(cleanPhone)) return setError('ডিউ বিল হলে সঠিক ১০ ডিজিটের ফোন নম্বর দিন।');
    if (!isDueBill && cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) return setError('ফোন নম্বর দিলে সঠিক ১০ ডিজিট দিন, নাহলে ফাঁকা রাখুন।');

    if (isDueBill) {
      const oldDue = await fetchOldDueInfo(cleanName, cleanPhone); setCustomerDueAlert(oldDue);
      if (oldDue && !window.confirm(`সতর্কতা: আগে থেকেই ₹${oldDue.total} ডিউ আছে (${oldDue.billsCount}টি বিল)। তবুও নতুন ডিউ করবেন?`)) return;
    }

    setSubmitting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id || null;
      const billNumber = `INV-${Date.now().toString().slice(-8)}`;
      const { data: billRow, error: billError } = await supabase.from('bills').insert([{ shop_id: shopId, bill_number: billNumber, customer_type: customerType, customer_name: cleanName || null, customer_phone: cleanPhone || null, payment_method: isDueBill ? 'due' : paymentMethod, total_amount: finalTotal, paid_amount: finalPaid, due_amount: finalDue, discount_amount: finalDiscount, created_by: userId }]).select().single();
      if (billError) throw billError;

      const itemsPayload = normalizedCart.map((item) => {
        const baseName = item.part.part_name || item.part.name || 'Item';
        const variant = getVariantLabel(item.part);
        const nameWithVar = variant ? `${baseName} (${variant})` : baseName;
        const displayName = item.isPack ? `${nameWithVar} (${formatQty(item.qty)} ${item.packUnit} = ${formatQty(item.baseQty)} ${item.baseUnit || 'pcs'})` : nameWithVar;
        const unitPriceForBase = item.isPack ? Number((item.lineTotal / Math.max(0.001, item.baseQty)).toFixed(2)) : item.unitPrice;
        return { shop_id: shopId, bill_id: billRow.id, part_id: item.part.id, part_name: displayName, sku: item.part.sku || item.part.part_number || item.part.barcode || String(item.part.id), qty: item.baseQty, unit_price: unitPriceForBase, line_total: item.lineTotal };
      });

      const { error: itemsError } = await supabase.from('bill_items').insert(itemsPayload);
      if (itemsError) throw itemsError;

      for (const item of normalizedCart) {
        const { error: stockErr } = await supabase.rpc('deduct_part_stock', { p_part_id: item.part.id, p_qty: item.baseQty });
        if (stockErr) throw stockErr;
      }

      if (activeOrderId) {
        await supabase.from('customer_orders').update({ status: 'completed' }).eq('id', activeOrderId).eq('shop_id', shopId);
        setCustomerOrders((prev) => prev.map((o) => (o.id === activeOrderId ? { ...o, status: 'completed' } : o)));
      }

      await logActivity('CREATE_BILL', {
        shopId, entityType: 'bills', entityId: billRow.id,
        description: `Bill ${billNumber} (${customerType.toUpperCase()}, ${(isDueBill ? 'DUE' : paymentMethod).toUpperCase()}) Total: ₹${finalTotal}, Due: ₹${finalDue}`,
        metadata: { shop_id: shopId, bill_number: billNumber, customer_name: cleanName || 'Walk-in Customer', customer_phone: cleanPhone || '-', total_amount: finalTotal, paid_amount: finalPaid, due_amount: finalDue },
      });

      const createdSummary = { billId: billRow.id, billNumber, customerName: cleanName || 'Walk-in Customer', customerPhone: cleanPhone || '', totalAmount: finalTotal, paidAmount: finalPaid, discountAmount: finalDiscount, dueAmount: finalDue, createdAt: billRow.created_at || new Date().toISOString(), items: itemsPayload };
      setLastCreatedBill(createdSummary);
      setCart([]); setCustomerName(''); setCustomerPhone(''); setPaidInput(''); setSellOnDue(false);
      setAdminPinApproved(false); setCustomerDueAlert(null); setActiveOrderId(null); setShowSuggestions(false);
      setMessage(`বিল ${billNumber} সেভ হয়েছে (মোট: ₹${finalTotal}, বাকি: ₹${finalDue})।`);
      await loadParts();

      if (shopFeatures.autoPrintAfterBill) {
        if (shopFeatures.defaultPrintSize === '80mm') printBillReceipt(createdSummary, shopBrandPayload, '80mm');
        else if (shopFeatures.defaultPrintSize === '58mm') printBillReceipt(createdSummary, shopBrandPayload, '58mm');
        else if (shopFeatures.defaultPrintSize === 'rawbt') printViaRawBt(createdSummary, shopBrandPayload);
      }
      if (shopFeatures.barcodeScannerMode === 'usb_bt_scanner') searchInputRef.current?.focus();
    } catch (err) {
      setError(err?.message || 'বিল সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleShareBillText = () => { if (lastCreatedBill) openWhatsAppText(lastCreatedBill.customerPhone, buildBillTextMessage(lastCreatedBill, shopBrandPayload)); };

  const handleShareBillPdf = async () => {
    if (!lastCreatedBill) return; setSharingType('pdf');
    try { await shareFileOrFallback({ phone: lastCreatedBill.customerPhone, textMessage: buildBillTextMessage(lastCreatedBill, shopBrandPayload), blob: createBrandedBillPdfBlob(lastCreatedBill, shopBrandPayload), fileName: `${lastCreatedBill.billNumber || 'bill'}.pdf`, mimeType: 'application/pdf', shop: shopBrandPayload }); }
    finally { setSharingType(''); }
  };

  const handleShareBillImage = async () => {
    if (!lastCreatedBill) return; setSharingType('image');
    try {
      const imgBlob = await createBrandedBillImageBlob(lastCreatedBill, shopBrandPayload);
      if (!imgBlob) return handleShareBillText();
      await shareFileOrFallback({ phone: lastCreatedBill.customerPhone, textMessage: buildBillTextMessage(lastCreatedBill, shopBrandPayload), blob: imgBlob, fileName: `${lastCreatedBill.billNumber || 'bill'}.png`, mimeType: 'image/png', shop: shopBrandPayload });
    } finally { setSharingType(''); }
  };

  const handleShareThermalPng = async () => {
    if (!lastCreatedBill) return; setSharingType('thermal');
    try {
      const bwBlob = await createThermalBwPngBlob(lastCreatedBill, shopBrandPayload);
      if (!bwBlob) return;
      const file = new File([bwBlob], `${lastCreatedBill.billNumber || 'receipt'}-58mm.png`, { type: 'image/png' });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try { await navigator.share({ title: `${shopDisplayName} Receipt`, files: [file] }); return; }
        catch (err) { if (err?.name === 'AbortError') return; }
      }
      const url = URL.createObjectURL(bwBlob);
      const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      setMessage('সাদা-কালো 58mm রসিদ ডাউনলোড হয়েছে—SEZNIK অ্যাপ থেকে প্রিন্ট করুন!');
    } finally { setSharingType(''); }
  };

  const fastPartsCount = useMemo(() => parts.filter((p) => Boolean(p.is_fast_select)).length, [parts]);
  const isSearching = search.trim().length > 0;
  const activeTab = shopFeatures.fastSelection && fastPartsCount > 0 ? posViewTab : 'all';
  const showFastGrid = shopFeatures.fastSelection && activeTab === 'fast' && !isSearching;

  const uniqueCategories = useMemo(() => {
    const set = new Set();
    parts.forEach((p) => { if (showFastGrid && !p.is_fast_select) return; const cat = String(p.category || '').trim(); if (cat && cat.toLowerCase() !== 'general') set.add(cat); });
    return ['ALL', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [parts, showFastGrid]);

  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parts.filter((item) => {
      if (showFastGrid && !item.is_fast_select) return false;
      if (selectedCategory !== 'ALL' && String(item.category || '').trim().toLowerCase() !== selectedCategory.toLowerCase()) return false;
      if (!q) return true;
      return `${item.part_name || ''} ${item.name || ''} ${item.part_number || ''} ${item.barcode || ''} ${item.bike_model || ''} ${item.brand || ''} ${item.category || ''}`.toLowerCase().includes(q);
    });
  }, [parts, search, selectedCategory, showFastGrid]);

  const groupedDisplayEntries = useMemo(() => {
    const map = new Map();
    for (const p of filteredParts) {
      const baseName = String(p.part_name || p.name || 'Item').trim();
      const key = baseName.toLowerCase();
      if (!map.has(key)) map.set(key, { key, name: baseName, items: [] });
      map.get(key).items.push(p);
    }
    return Array.from(map.values());
  }, [filteredParts]);

  const activeVariantGroup = useMemo(() => {
    if (!variantGroupKey) return null;
    const matches = parts.filter((p) => String(p.part_name || p.name || '').trim().toLowerCase() === variantGroupKey && (!showFastGrid || p.is_fast_select));
    return matches.length > 0 ? { name: matches[0].part_name || matches[0].name, items: matches } : null;
  }, [variantGroupKey, parts, showFastGrid]);

  const pendingOrdersCount = customerOrders.filter((o) => (o.status || 'pending') === 'pending').length;
  const visibleOrders = customerOrders.filter((o) => (orderFilter === 'all' ? true : (o.status || 'pending') === orderFilter));

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><ClipboardList className="h-4 w-4 text-emerald-700" /><h2 className="text-xs font-bold text-emerald-950 sm:text-sm">ক্যাটালগ অর্ডার ({pendingOrdersCount} পেন্ডিং)</h2></div>
          <div className="flex flex-wrap items-center gap-1.5">
            {showOrdersPanel && <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 text-[11px] font-bold">{[['pending', 'পেন্ডিং'], ['completed', 'সম্পন্ন'], ['cancelled', 'বাতিল'], ['all', 'সব']].map(([k, l]) => <button key={k} type="button" onClick={() => setOrderFilter(k)} className={`rounded-md px-2 py-1 ${orderFilter === k ? 'bg-emerald-700 text-white' : 'text-emerald-900'}`}>{l}</button>)}</div>}
            <button type="button" onClick={loadCustomerOrders} disabled={loadingOrders} className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-900"><RefreshCw className={`h-3 w-3 ${loadingOrders ? 'animate-spin' : ''}`} />রিফ্রেশ</button>
            <button type="button" onClick={() => setShowOrdersPanel((p) => !p)} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-bold text-white">{showOrdersPanel ? 'লুকান' : 'দেখুন'}</button>
          </div>
        </div>
        {showOrdersPanel && (
          <div className="mt-3">
            {loadingOrders ? <p className="py-3 text-center text-xs text-slate-600">লোড হচ্ছে...</p> : visibleOrders.length === 0 ? <p className="rounded-xl bg-white p-3 text-center text-xs text-slate-500">কোনো অর্ডার নেই।</p> : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">{visibleOrders.map((order) => {
                const status = order.status || 'pending'; const itemsList = Array.isArray(order.items) ? order.items : []; const cleanOrderPhone = normalizeIndianPhone(order.customer_phone);
                return (
                  <div key={order.id} className={`rounded-xl border bg-white p-3 ${activeOrderId === order.id ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="text-sm font-bold text-slate-900">{toTitleCase(order.customer_name || 'Customer')} <span className="text-xs font-semibold text-slate-500">• {order.customer_phone || '-'}</span></p><p className="text-[11px] text-slate-500">#{String(order.id).slice(0, 8)} • {order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : ''}</p></div>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status === 'completed' ? 'bg-emerald-100 text-emerald-800' : status === 'cancelled' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>{status}</span>
                    </div>
                    <div className="mt-2 space-y-1 text-xs text-slate-700">{itemsList.map((row, i) => <div key={i} className="flex justify-between"><span>{row.display_name || row.name} × {formatQty(row.qty)}</span><span className="font-semibold">₹{row.line_total ?? Number(row.unit_price || 0) * Number(row.qty || 0)}</span></div>)}</div>
                    {order.notes && <p className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-950">নোট: {order.notes}</p>}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                      <span className="text-xs font-extrabold">মোট: ₹{order.estimated_total ?? 0}</span>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => handleLoadOrderToCart(order)} className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white">কার্টে লোড</button>
                        {cleanOrderPhone && <a href={`tel:+91${cleanOrderPhone}`} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"><Phone className="h-3 w-3" />কল</a>}
                        {status !== 'completed' && <button type="button" disabled={updatingOrderId === order.id} onClick={() => handleUpdateOrderStatus(order.id, 'completed', order)} className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800">সম্পন্ন</button>}
                        {status !== 'cancelled' && <button type="button" disabled={updatingOrderId === order.id} onClick={() => handleUpdateOrderStatus(order.id, 'cancelled', order)} className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700">বাতিল</button>}
                      </div>
                    </div>
                  </div>
                );
              })}</div>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3.5 lg:col-span-7">
          {message && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800"><CheckCircle2 className="h-4 w-4 shrink-0" /><span>{message}</span></div>}
          {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800">{error}</div>}

          {lastCreatedBill && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div><p className="text-sm font-bold text-emerald-950">সর্বশেষ বিল: {lastCreatedBill.billNumber} • {lastCreatedBill.customerName}</p><p className="text-xs text-emerald-800">ফোন: {lastCreatedBill.customerPhone || 'নেই'} • মোট: ₹{lastCreatedBill.totalAmount} • বাকি: ₹{lastCreatedBill.dueAmount}</p></div>
                <button type="button" onClick={() => setLastCreatedBill(null)} className="rounded-lg p-1 text-emerald-800"><X className="h-4 w-4" /></button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={handleShareBillText} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"><MessageCircle className="h-3.5 w-3.5" />WhatsApp টেক্সট</button>
                <button type="button" disabled={sharingType === 'pdf'} onClick={handleShareBillPdf} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><FileText className="h-3.5 w-3.5" />{sharingType === 'pdf' ? 'PDF...' : 'ব্র্যান্ডেড PDF'}</button>
                <button type="button" disabled={sharingType === 'image'} onClick={handleShareBillImage} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50"><ImageIcon className="h-3.5 w-3.5" />{sharingType === 'image' ? 'ছবি...' : 'বিলের ছবি (PNG)'}</button>
                <button type="button" disabled={sharingType === 'thermal'} onClick={handleShareThermalPng} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900 bg-slate-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Printer className="h-3.5 w-3.5" />{sharingType === 'thermal' ? 'তৈরি...' : 'SEZNIK সাদা-কালো PNG'}</button>
                <button type="button" onClick={() => printBillReceipt(lastCreatedBill, shopBrandPayload, '58mm')} className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-2 text-xs font-semibold text-blue-900"><Printer className="h-3.5 w-3.5" />58mm</button>
                <button type="button" onClick={() => printBillReceipt(lastCreatedBill, shopBrandPayload, '80mm')} className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-2 text-xs font-semibold text-blue-900"><Printer className="h-3.5 w-3.5" />80mm</button>
                {shopFeatures.defaultPrintSize === 'rawbt' && <button type="button" onClick={() => printViaRawBt(lastCreatedBill, shopBrandPayload)} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-2 text-xs font-semibold text-white"><Printer className="h-3.5 w-3.5" />RawBT</button>}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">{labels.selectTitle}{shopFeatures.enableMechanicRate ? ` (${customerType === 'mechanic' ? 'Mechanic' : 'Retail'})` : ''}</h2>
            <div className="flex flex-wrap items-center gap-2">
              {shopFeatures.fastSelection && (
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-bold">
                  <button type="button" onClick={() => { setPosViewTab('fast'); setSelectedCategory('ALL'); }} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${activeTab === 'fast' ? 'bg-amber-500 text-white' : 'text-slate-700'}`}><Star className={`h-3 w-3 ${activeTab === 'fast' ? 'fill-white' : 'fill-amber-400 text-amber-500'}`} />Fast ({fastPartsCount})</button>
                  <button type="button" onClick={() => { setPosViewTab('all'); setSelectedCategory('ALL'); }} className={`rounded-md px-2.5 py-1 ${activeTab === 'all' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-700'}`}>সব ({parts.length})</button>
                </div>
              )}
              {shopFeatures.enableMechanicRate && (
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                  <button type="button" onClick={() => setCustomerType('retail')} className={`rounded-md px-3 py-1 ${customerType === 'retail' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'}`}>Retail</button>
                  <button type="button" onClick={() => setCustomerType('mechanic')} className={`rounded-md px-3 py-1 ${customerType === 'mechanic' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'}`}>Mechanic</button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input ref={searchInputRef} type="text" placeholder={labels.searchPlaceholder} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={handleSearchKeyDown} className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none" />
            </div>
            <input ref={fileInputRef} type="file" accept="image/*" capture="environment" onChange={handlePhotoScan} className="hidden" />
            <button type="button" onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium"><ImagePlus className="h-4 w-4" />ছবি</button>
            {!scanning ? <button type="button" disabled={startingCamera} onClick={startScanner} className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"><Camera className="h-4 w-4" />স্ক্যান</button> : <button type="button" onClick={stopScanner} className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-sm font-medium text-white"><X className="h-4 w-4" />বন্ধ</button>}
          </div>

          {scanning && <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 p-3"><div id={scannerContainerId} className="min-h-[220px] w-full" /></div>}

          {uniqueCategories.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {uniqueCategories.map((cat) => <button key={cat} type="button" onClick={() => setSelectedCategory(cat)} className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${selectedCategory === cat ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{cat === 'ALL' ? 'সব' : cat}</button>)}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            {loadingParts ? <p className="py-8 text-center text-sm text-slate-500">লোড হচ্ছে...</p> : groupedDisplayEntries.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">{labels.emptyList}</p> : showFastGrid ? (
              <div className="grid max-h-[520px] grid-cols-2 gap-2.5 overflow-y-auto">
                {groupedDisplayEntries.map((entry) => {
                  if (entry.items.length > 1) {
                    const rates = entry.items.map((x) => getUnitPrice(x, customerType)).filter((n) => n > 0);
                    const minR = rates.length ? Math.min(...rates) : 0; const maxR = rates.length ? Math.max(...rates) : 0;
                    const totalStk = entry.items.reduce((s, x) => s + Number(x.current_stock ?? x.stock_qty ?? 0), 0);
                    return (
                      <button key={entry.key} type="button" onClick={() => setVariantGroupKey(entry.key)} className="flex flex-col justify-between rounded-xl border-2 border-violet-300 bg-violet-50/50 p-3 text-left transition hover:border-violet-500">
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-base font-extrabold text-slate-900 sm:text-lg">{entry.name}</span>
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold text-white"><Layers className="h-2.5 w-2.5" />{entry.items.length}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1 border-t border-violet-200/70 pt-2">
                          <span className="text-[11px] font-semibold text-slate-600">স্টক: {formatQty(totalStk)}</span>
                          <span className="text-sm font-extrabold text-violet-800">{minR === maxR ? `₹${minR}` : `₹${minR}–₹${maxR}`}</span>
                        </div>
                      </button>
                    );
                  }
                  const part = entry.items[0];
                  const rate = getUnitPrice(part, customerType);
                  const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                  const godown = Number(part.godown_stock ?? 0);
                  const isWeightItem = shopFeatures.enableWeightBilling && part.unit_type === 'weight';
                  const packMeta = shopFeatures.enablePackBilling ? getPackMeta(part, rate) : null;
                  const variantTxt = getVariantLabel(part); const brandTxt = getBrandLabel(part);
                  return (
                    <div key={part.id} className="flex flex-col justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/30 p-3">
                      <button type="button" disabled={stock <= 0} onClick={() => handleSelectPart(part)} className="flex flex-1 flex-col justify-between text-left disabled:opacity-50">
                        <div>
                          <div className="flex items-start justify-between gap-1.5"><span className="text-base font-extrabold leading-snug text-slate-900 sm:text-lg">{part.part_name || part.name}</span>{isWeightItem && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">kg</span>}</div>
                          {(variantTxt || brandTxt) && <p className="mt-0.5 text-[11px] font-semibold text-slate-600">{[brandTxt, variantTxt].filter(Boolean).join(' • ')}</p>}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1 border-t border-amber-200/60 pt-2">
                          <span className="text-[11px] font-semibold text-slate-500">স্টক: {formatQty(stock)} {isWeightItem ? 'kg' : 'pcs'}{stock <= 0 && godown > 0 ? ` (গো: ${formatQty(godown)})` : ''}</span>
                          <span className="text-sm font-extrabold text-blue-700">₹{rate}{isWeightItem ? '/kg' : ''}</span>
                        </div>
                      </button>
                      {packMeta && <button type="button" disabled={stock < packMeta.packSize} onClick={() => addPackToCart(part)} className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-bold text-indigo-900 disabled:opacity-40"><Package className="h-3 w-3 shrink-0" /><span className="truncate">+1 {packMeta.packUnit} ({formatQty(packMeta.packSize)}) ₹{packMeta.packPrice}</span></button>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-[480px] divide-y divide-slate-100 overflow-y-auto">
                {groupedDisplayEntries.map((entry) => {
                  if (!isSearching && entry.items.length > 1) {
                    const rates = entry.items.map((x) => getUnitPrice(x, customerType)).filter((n) => n > 0);
                    const minR = rates.length ? Math.min(...rates) : 0; const maxR = rates.length ? Math.max(...rates) : 0;
                    const totalStk = entry.items.reduce((s, x) => s + Number(x.current_stock ?? x.stock_qty ?? 0), 0);
                    return (
                      <div key={entry.key} className="flex items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-bold text-slate-900">{entry.name}</span><span className="inline-flex items-center gap-0.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900"><Layers className="h-2.5 w-2.5" />{entry.items.length}টি ভ্যারিয়েন্ট</span></div>
                          <p className="text-xs text-slate-500">মোট স্টক: {formatQty(totalStk)} • দাম: {minR === maxR ? `₹${minR}` : `₹${minR} – ₹${maxR}`}</p>
                        </div>
                        <button type="button" onClick={() => setVariantGroupKey(entry.key)} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700">ভ্যারিয়েন্ট বাছুন</button>
                      </div>
                    );
                  }
                  return entry.items.map((part) => {
                    const rate = getUnitPrice(part, customerType);
                    const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                    const godown = Number(part.godown_stock ?? 0);
                    const isWeightItem = shopFeatures.enableWeightBilling && part.unit_type === 'weight';
                    const packMeta = shopFeatures.enablePackBilling ? getPackMeta(part, rate) : null;
                    const variantTxt = getVariantLabel(part); const brandTxt = getBrandLabel(part);
                    return (
                      <div key={part.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-slate-900">{part.part_name || part.name}</span>
                            {variantTxt && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">{variantTxt}</span>}
                            {brandTxt && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">{brandTxt}</span>}
                            {part.is_fast_select && shopFeatures.fastSelection && <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-900"><Star className="h-2.5 w-2.5 fill-amber-500 text-amber-600" />Fast</span>}
                            {isWeightItem && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">kg</span>}
                            {shopFeatures.enableRackLocation && part.rack_location && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{part.rack_location}</span>}
                          </div>
                          <p className="text-xs text-slate-500">Code: {part.part_number || part.sku || '-'} • দোকান: {formatQty(stock)} {isWeightItem ? 'kg' : 'pcs'}{godown > 0 ? ` • গোডাউন: ${formatQty(godown)}` : ''}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-sm font-bold text-slate-900">₹{rate}{isWeightItem ? '/kg' : ''}</span>
                          {packMeta && <button type="button" disabled={stock < packMeta.packSize} onClick={() => addPackToCart(part)} className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-bold text-indigo-900 disabled:opacity-40"><Package className="h-3 w-3" />1 {packMeta.packUnit} (₹{packMeta.packPrice})</button>}
                          <button type="button" disabled={stock <= 0} onClick={() => handleSelectPart(part)} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"><Plus className="h-3.5 w-3.5" />{isWeightItem ? 'ওজন/দাম' : 'যোগ'}</button>
                        </div>
                      </div>
                    );
                  });
                })}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleCheckout} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex min-w-0 items-center gap-2"><ShoppingCart className="h-4 w-4 shrink-0 text-blue-600" /><h2 className="truncate whitespace-nowrap text-sm font-bold text-slate-900 sm:text-base">কার্ট ও বিলিং ({cart.length})</h2></div>
            <button type="button" onClick={handlePickFromContacts} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Contact className="h-3.5 w-3.5" />কন্টাক্ট</button>
          </div>

          {cart.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">কার্ট খালি। বাম দিক থেকে আইটেম যোগ করুন।</p> : (
            <div className="max-h-64 space-y-2 overflow-y-auto">{cart.map((item) => {
              const isWeight = item.unitLabel === 'kg'; const unitDisplay = item.isPack ? item.packUnit : isWeight ? 'kg' : 'pcs';
              const maxStock = Math.max(isWeight ? 0.001 : 1, Number(item.part.current_stock ?? item.part.stock_qty ?? 1));
              const maxRowVal = item.isPack ? Math.max(1, Math.floor(maxStock / Number(item.packSize || 1))) : maxStock;
              const variantTxt = getVariantLabel(item.part); const brandTxt = getBrandLabel(item.part);
              return (
                <div key={`${item.part.id}-${item.unitLabel || 'pcs'}`} className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-xs font-bold text-slate-900">{item.part.part_name || item.part.name}</span>
                        {variantTxt && <span className="rounded bg-violet-100 px-1 py-0.5 text-[10px] font-bold text-violet-900">{variantTxt}</span>}
                        {brandTxt && <span className="rounded bg-slate-200 px-1 py-0.5 text-[10px] text-slate-700">{brandTxt}</span>}
                        {isWeight && <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-bold text-amber-900">kg</span>}
                        {item.isPack && <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">{item.packUnit} ({formatQty(item.packSize)} {item.baseUnit || 'pcs'})</span>}
                      </div>
                    </div>
                    <button type="button" onClick={() => removeFromCart(item.part.id, item.unitLabel || 'pcs')} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-600">₹{item.unitPrice}/{unitDisplay} × {item.qty || 0} = <strong className="text-slate-900">₹{item.lineTotal}</strong></p>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => updateCartQty(item.part.id, item.unitLabel || 'pcs', -1)} className="rounded border border-slate-300 bg-white p-1"><Minus className="h-3 w-3" /></button>
                      <input type="number" inputMode={isWeight ? 'decimal' : 'numeric'} step={isWeight ? '0.001' : '1'} min={isWeight ? '0.001' : '1'} max={maxRowVal} value={item.qty} onChange={(e) => setCartQty(item.part.id, item.unitLabel || 'pcs', e.target.value)} onBlur={() => { if (item.qty === '' || Number(item.qty) <= 0) setCartQty(item.part.id, item.unitLabel || 'pcs', isWeight ? '0.25' : '1'); }} className="w-16 rounded border border-slate-300 bg-white px-1 py-0.5 text-center text-xs font-bold" />
                      <button type="button" onClick={() => updateCartQty(item.part.id, item.unitLabel || 'pcs', 1)} className="rounded border border-slate-300 bg-white p-1"><Plus className="h-3 w-3" /></button>
                    </div>
                  </div>
                </div>
              );
            })}</div>
          )}

          <div ref={customerBoxRef} className="relative space-y-3">
            <div><label className="mb-1 block text-xs font-semibold text-slate-700">ক্রেতার নাম {isDueBill ? '(ডিউ আছে — দিন)' : '(ঐচ্ছিক)'}</label><input type="text" placeholder={labels.customerPlaceholder} value={customerName} onFocus={() => setShowSuggestions(true)} onChange={(e) => { setCustomerName(e.target.value); setShowSuggestions(true); }} onBlur={(e) => setCustomerName(toTitleCase(e.target.value))} className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${isDueBill ? 'border-amber-500 bg-amber-50/40' : 'border-slate-300 focus:border-blue-600'}`} /></div>
            <div><label className="mb-1 block text-xs font-semibold text-slate-700">ফোন নম্বর {isDueBill ? '(ডিউ — ১০ ডিজিট আবশ্যক)' : '(ঐচ্ছিক, ১০ ডিজিট)'}</label><input type="tel" inputMode="numeric" maxLength={10} required={isDueBill} placeholder="9830012345" value={customerPhone} onFocus={() => setShowSuggestions(true)} onChange={(e) => { setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setShowSuggestions(true); }} className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${isDueBill ? 'border-amber-500 bg-amber-50/40' : 'border-slate-300 focus:border-blue-600'}`} /></div>

            {showSuggestions && (customerName.trim() || customerPhone.trim()) && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2 shadow-sm">
                <div className="mb-1 flex items-center justify-between px-1"><span className="text-[11px] font-bold text-blue-900">আগের কাস্টমার</span><button type="button" onClick={() => setShowSuggestions(false)} className="text-[11px] font-semibold text-slate-500">বন্ধ</button></div>
                {loadingSuggestions ? <p className="px-2 py-1 text-[11px] text-slate-500">খোঁজা হচ্ছে...</p> : customerSuggestions.length === 0 ? <p className="px-2 py-1 text-[11px] text-slate-500">পাওয়া যায়নি।</p> : (
                  <div className="space-y-1">{customerSuggestions.map((c) => (
                    <button key={`${c.name}-${c.phone}`} type="button" onClick={() => { setCustomerName(c.name); setCustomerPhone(c.phone); setShowSuggestions(false); }} className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${c.dueTotal > 0 ? 'border border-rose-200 bg-rose-50' : 'bg-white'}`}>
                      <div><p className="font-bold">{c.name}</p><p className="text-[11px] text-slate-600">{c.phone}</p></div>
                      {c.dueTotal > 0 ? <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">₹{c.dueTotal} ডিউ</span> : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">ডিউ নেই</span>}
                    </button>
                  ))}</div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div><label className="mb-1 block text-xs font-semibold text-slate-700">পেমেন্ট</label><select value={paymentMethod} onChange={(e) => { setPaymentMethod(e.target.value); setSellOnDue(e.target.value === 'due'); }} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"><option value="cash">Cash</option><option value="upi">UPI</option><option value="due">Due (বাকি)</option></select></div>
              <div><label className="mb-1 block text-xs font-semibold text-slate-700">জমা টাকা (₹)</label><input type="number" min="0" step="0.01" placeholder={`খালি = ₹${totalAmount}`} value={paidInput} onChange={(e) => setPaidInput(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm" /></div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={sellOnDue} onChange={(e) => { setSellOnDue(e.target.checked); if (e.target.checked) setPaymentMethod('due'); else if (paymentMethod === 'due') setPaymentMethod('cash'); }} className="rounded border-slate-300" />বাকিতে বিক্রি (Due)</label>
          </div>

          {isBelowMinPrice && !adminPinApproved && (
            <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <p className="font-semibold">⚠️ অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে।</p>
              <button type="button" onClick={() => setShowPinModal(true)} className="inline-flex items-center gap-1 rounded-lg border border-rose-400 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700"><ShieldCheck className="h-3.5 w-3.5" />Admin PIN অনুমোদন</button>
            </div>
          )}
          {isBelowMinPrice && adminPinApproved && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">✅ Admin PIN অনুমোদিত।</div>}
          {checkingDue && <p className="text-xs text-slate-500">পুরনো ডিউ যাচাই হচ্ছে...</p>}

          {customerDueAlert && (
            <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
              <p className="font-semibold">⚠️ সতর্কতা! আগে থেকেই ₹{customerDueAlert.total} ডিউ আছে ({customerDueAlert.billsCount}টি বিল)</p>
              {customerDueAlert.customers?.length > 0 && <div className="flex flex-wrap gap-1.5">{customerDueAlert.customers.map((c, idx) => <button key={idx} type="button" onClick={() => { if (c.name && c.name !== 'নাম নেই') setCustomerName(toTitleCase(c.name)); if (c.phone) setCustomerPhone(c.phone); setShowSuggestions(false); }} className="rounded border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-800">{c.name} {c.phone ? `• ${c.phone}` : ''} বসান</button>)}</div>}
            </div>
          )}

          <div className="space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm">
            <div className="flex justify-between"><span className="text-slate-600">মোট বিল:</span><strong>₹{totalAmount}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">জমা:</span><strong>₹{effectivePaid}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">ছাড়:</span><strong>₹{discountAmount}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">বাকি (Due):</span><strong className="text-rose-700">₹{dueAmount}</strong></div>
          </div>

          <button type="submit" disabled={submitting || !shopId || cart.length === 0 || (isBelowMinPrice && !adminPinApproved)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 simple-btn-primary">
            <Receipt className="h-4 w-4" />{submitting ? 'বিল সেভ হচ্ছে...' : `বিল সম্পন্ন করুন (₹${effectivePaid})`}
          </button>

          {showPinModal && <OwnerPasswordModal title="Admin PIN দিয়ে অনুমোদন করুন" description="অনুমোদিত সর্বনিম্ন বিক্রয়মূল্যের কমে বিল করার জন্য Owner পাসওয়ার্ড দিন।" onConfirm={async () => { setAdminPinApproved(true); setShowPinModal(false); }} onClose={() => setShowPinModal(false)} />}
        </form>
      </div>

      {activeVariantGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2"><Layers className="h-5 w-5 text-violet-600" /><div><h3 className="text-sm font-extrabold text-slate-900">{activeVariantGroup.name}</h3><p className="text-xs text-slate-500">{activeVariantGroup.items.length}টি ভ্যারিয়েন্ট — যেকোনো একটি বাছুন</p></div></div>
              <button type="button" onClick={() => setVariantGroupKey(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {activeVariantGroup.items.map((part) => {
                const rate = getUnitPrice(part, customerType);
                const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                const godown = Number(part.godown_stock ?? 0);
                const isWeightItem = shopFeatures.enableWeightBilling && part.unit_type === 'weight';
                const packMeta = shopFeatures.enablePackBilling ? getPackMeta(part, rate) : null;
                const variantTxt = getVariantLabel(part); const brandTxt = getBrandLabel(part);
                return (
                  <div key={part.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">{variantTxt || brandTxt || part.part_name}</span>
                        {variantTxt && brandTxt && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold">{brandTxt}</span>}
                        {isWeightItem && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">kg</span>}
                      </div>
                      <p className="text-xs text-slate-500">দোকান: <strong>{formatQty(stock)} {isWeightItem ? 'kg' : 'pcs'}</strong>{godown > 0 ? <span className="ml-1.5 inline-flex items-center gap-0.5 text-teal-800"><Warehouse className="h-3 w-3" />গোডাউন: {formatQty(godown)}</span> : ''}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-blue-700">₹{rate}{isWeightItem ? '/kg' : ''}</span>
                      {packMeta && <button type="button" disabled={stock < packMeta.packSize} onClick={() => { addPackToCart(part); setVariantGroupKey(null); }} className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-[11px] font-bold text-indigo-900 disabled:opacity-40"><Package className="h-3 w-3" />1 {packMeta.packUnit}</button>}
                      <button type="button" disabled={stock <= 0} onClick={() => { setVariantGroupKey(null); handleSelectPart(part); }} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white disabled:bg-slate-300"><Plus className="h-3.5 w-3.5" />{isWeightItem ? 'ওজন' : 'যোগ'}</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {weightTargetPart && <TwoWayWeightPriceModal part={weightTargetPart} ratePerKg={getUnitPrice(weightTargetPart, customerType)} onClose={() => setWeightTargetPart(null)} onConfirm={handleConfirmWeightItem} />}
    </div>
  );
}
