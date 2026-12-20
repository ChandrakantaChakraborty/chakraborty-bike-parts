import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { isStrictlyOwner } from '../utils/ownerDeleteGuard';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import { BarcodePdfModal } from '../components/BarcodePdfModal';
import { AppShell } from '../components/layout/AppShell';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import {
  Calculator,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FileDown,
  Minus,
  PackageCheck,
  PackagePlus,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { logActivity } from '../services/auditService';

const EMPTY_FORM = {
  sku: '',
  part_number: '',
  barcode: '',
  name: '',
  bike_model: 'Universal',
  brand: 'Generic',
  rack_location: 'Main Rack',
  category: 'Engine & Clutch',
  restock_status: 'in_stock',
  cost_price: '',
  retail_price: '',
  mechanic_price: '',
  stock_qty: '',
  min_stock: '2',
};

function buildPartsPayload(raw, existingPart = null) {
  const partName = String(raw.name || raw.part_name || '').trim();
  const fallbackCode = `SKU-${Date.now().toString().slice(-6)}`;
  const cleanPartNumber =
    String(raw.part_number || raw.sku || raw.barcode || '').trim() ||
    existingPart?.part_number ||
    fallbackCode;
  const cleanSku =
    String(raw.sku || raw.part_number || raw.barcode || '').trim() ||
    existingPart?.sku ||
    cleanPartNumber;
  const cleanBarcode =
    String(raw.barcode || cleanSku || cleanPartNumber).trim() ||
    existingPart?.barcode ||
    fallbackCode;

  const costVal = Math.max(
    0,
    Number(raw.cost_price ?? raw.purchase_price ?? 0)
  );
  const retailVal = Math.max(
    0,
    Number(raw.retail_price ?? raw.retail_mrp ?? 0)
  );
  const mechanicRaw = raw.mechanic_price ?? raw.mechanic_rate;
  const mechanicVal =
    mechanicRaw === '' || mechanicRaw === undefined || mechanicRaw === null
      ? retailVal
      : Math.max(0, Number(mechanicRaw));
  const stockVal = Math.max(
    0,
    Number(raw.stock_qty ?? raw.current_stock ?? 0)
  );
  const minVal = Math.max(
    0,
    Number(raw.min_stock ?? raw.min_stock_alert ?? 2)
  );

  const statusVal =
    raw.restock_status ||
    (stockVal <= 0
      ? 'out_of_stock'
      : stockVal <= minVal
      ? 'low_stock'
      : 'in_stock');

  return {
    name: partName,
    part_name: partName,
    sku: cleanSku,
    part_number: cleanPartNumber,
    barcode: cleanBarcode,
    bike_model: String(raw.bike_model || '').trim() || 'Universal',
    brand: String(raw.brand || '').trim() || 'Generic',
    rack_location: String(raw.rack_location || '').trim() || 'Main Rack',
    category: String(raw.category || '').trim() || 'Engine & Clutch',
    restock_status: statusVal,
    cost_price: costVal,
    purchase_price: costVal,
    retail_price: retailVal,
    retail_mrp: retailVal,
    mechanic_price: mechanicVal,
    mechanic_rate: mechanicVal,
    stock_qty: stockVal,
    current_stock: stockVal,
    min_stock: minVal,
    min_stock_alert: minVal,
  };
}

export default function Parts() {
  const { profile } = useAuth();
  const canDeleteAsOwner = isStrictlyOwner(profile);

  const [parts, setParts] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [orderQtyMap, setOrderQtyMap] = useState({});
  const [receiveQtyMap, setReceiveQtyMap] = useState({});
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [updatingId, setUpdatingId] = useState(null);

  const [partToDelete, setPartToDelete] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);

  // রেফারেন্স MRP ক্যালকুলেটর (বক্সে অটো বসবে না)
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcMrp, setCalcMrp] = useState('');
  const [calcBuyPct, setCalcBuyPct] = useState('40');
  const [calcRetailPct, setCalcRetailPct] = useState('33');
  const [calcMechPct, setCalcMechPct] = useState('35');
  const [calcRound, setCalcRound] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');

  const [scanning, setScanning] = useState(false);
  const scannerRef = useRef(null);
  const isMountedRef = useRef(true);
  const scannerContainerId = 'parts-qr-scanner';

  useEffect(() => {
    isMountedRef.current = true;
    loadInitialData();
    return () => {
      isMountedRef.current = false;
      stopSafeScanner(scannerRef.current);
      scannerRef.current = null;
    };
  }, []);

  async function loadInitialData() {
    setLoading(true);
    setError('');

    const [partsRes, ordersRes] = await Promise.all([
      supabase
        .from('parts')
        .select('*')
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_orders')
        .select('*, parts(name, part_name)')
        .eq('status', 'pending')
        .order('created_at', { ascending: false }),
    ]);

    if (partsRes.error) {
      setError(partsRes.error.message);
    } else {
      setParts(partsRes.data || []);
    }

    if (!ordersRes.error && ordersRes.data) {
      const formatted = ordersRes.data.map((row) => ({
        orderId: row.id,
        partId: row.part_id,
        name: row.parts?.part_name || row.parts?.name || 'Unknown Part',
        orderedQty: row.ordered_qty,
        createdAt: row.created_at,
      }));
      setPendingOrders(formatted);
      const initialRecMap = {};
      formatted.forEach((item) => {
        initialRecMap[item.orderId] = String(item.orderedQty);
      });
      setReceiveQtyMap(initialRecMap);
    }

    setLoading(false);
  }

  async function stopScanner() {
    const activeScanner = scannerRef.current;
    scannerRef.current = null;
    await stopSafeScanner(activeScanner);
    if (isMountedRef.current) {
      setScanning(false);
    }
  }

  async function startScanner() {
    if (scanning) return;
    setScanning(true);
    setError('');

    await stopSafeScanner(scannerRef.current);
    scannerRef.current = null;

    await new Promise((resolve) => setTimeout(resolve, 120));
    if (!isMountedRef.current) return;

    const instance = await startSafeScanner(
      scannerContainerId,
      (decodedText) => {
        const cleaned = String(decodedText || '').trim();
        if (!cleaned) return;
        setForm((prev) => ({
          ...prev,
          barcode: cleaned,
          sku: prev.sku || cleaned,
          part_number: prev.part_number || cleaned,
        }));
        stopScanner();
      },
      (friendlyError) => {
        if (!isMountedRef.current) return;
        setError(
          friendlyError ||
            'ক্যামেরা চালু করা যায়নি। অনুমতি দেওয়া আছে কি না চেক করো।'
        );
        setScanning(false);
      }
    );

    if (!isMountedRef.current) {
      await stopSafeScanner(instance);
      return;
    }

    scannerRef.current = instance;
    if (!instance) {
      setScanning(false);
    }
  }

  async function handleCopyCalc(key, value) {
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1200);
    } catch {
      // clipboard বন্ধ থাকলেও শুধু স্ক্রিনে দেখা যাবে
    }
  }

  async function handleAddPart(e) {
    e.preventDefault();
    setMessage('');
    setError('');

    const partName = form.name.trim();
    if (!partName) {
      setError('পার্টসের নাম লিখতে হবে।');
      return;
    }

    setSaving(true);
    const payload = buildPartsPayload(form);

    const { data, error: insertError } = await supabase
      .from('parts')
      .insert([payload])
      .select()
      .single();

    if (insertError) {
      setError(insertError.message);
    } else {
      setParts((prev) => [data, ...prev]);
      setForm(EMPTY_FORM);
      setMessage('নতুন পার্টস ও সব তথ্য ক্লাউডে সেভ হয়েছে।');
      await logActivity('ADD_PART', `Added part ${partName}`);
    }
    setSaving(false);
  }

  function startEditingPart(part) {
    setError('');
    setMessage('');
    setEditingId(part.id);
    setEditForm({
      sku: part.sku || part.part_number || '',
      part_number: part.part_number || part.sku || '',
      barcode: part.barcode || '',
      name: part.name || part.part_name || '',
      bike_model: part.bike_model || 'Universal',
      brand: part.brand || 'Generic',
      rack_location: part.rack_location || 'Main Rack',
      category: part.category || 'Engine & Clutch',
      restock_status: part.restock_status || 'in_stock',
      cost_price: String(part.cost_price ?? part.purchase_price ?? 0),
      retail_price: String(part.retail_price ?? part.retail_mrp ?? 0),
      mechanic_price: String(
        part.mechanic_price ??
          part.mechanic_rate ??
          part.retail_price ??
          part.retail_mrp ??
          0
      ),
      stock_qty: String(part.stock_qty ?? part.current_stock ?? 0),
      min_stock: String(part.min_stock ?? part.min_stock_alert ?? 2),
    });
  }

  async function handleSaveEditPart(part) {
    const partName = editForm.name.trim();
    if (!partName) {
      setError('পার্টসের নাম ফাঁকা রাখা যাবে না।');
      return;
    }

    setUpdatingId(part.id);
    setError('');
    setMessage('');

    const payload = buildPartsPayload(editForm, part);

    const { data, error: updateErr } = await supabase
      .from('parts')
      .update(payload)
      .eq('id', part.id)
      .select()
      .single();

    if (updateErr) {
      setError(updateErr.message);
      setUpdatingId(null);
      return;
    }

    setParts((prev) =>
      prev.map((p) => (p.id === part.id ? data || { ...p, ...payload } : p))
    );
    setEditingId(null);
    setUpdatingId(null);
    setMessage(`${partName}-এর সব তথ্য আপডেট হয়েছে।`);
    await logActivity('UPDATE_PART', `Updated part details for ${partName}`);
  }

  async function handleAdjustStock(part, delta) {
    const currentQty = Number(part.stock_qty ?? part.current_stock ?? 0);
    const nextQty = Math.max(0, currentQty + delta);
    const minVal = Number(part.min_stock ?? part.min_stock_alert ?? 2);
    const nextStatus =
      nextQty <= 0 ? 'out_of_stock' : nextQty <= minVal ? 'low_stock' : 'in_stock';

    const { error: updateError } = await supabase
      .from('parts')
      .update({
        stock_qty: nextQty,
        current_stock: nextQty,
        restock_status: nextStatus,
      })
      .eq('id', part.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setParts((prev) =>
      prev.map((p) =>
        p.id === part.id
          ? {
              ...p,
              stock_qty: nextQty,
              current_stock: nextQty,
              restock_status: nextStatus,
            }
          : p
      )
    );
    const partLabel = part.name || part.part_name || 'Part';
    await logActivity('ADJUST_STOCK', `${partLabel}: ${currentQty} -> ${nextQty}`);
  }

  async function handlePlaceOrder(part) {
    const qty = Number(orderQtyMap[part.id] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('অর্ডারের সংখ্যা (১ বা তার বেশি) বসাও।');
      return;
    }

    setError('');
    setMessage('');

    const { data, error: orderErr } = await supabase
      .from('stock_orders')
      .insert([
        {
          part_id: part.id,
          ordered_qty: qty,
          status: 'pending',
        },
      ])
      .select()
      .single();

    if (orderErr) {
      setError(orderErr.message);
      return;
    }

    const partLabel = part.name || part.part_name || 'Part';
    const newOrder = {
      orderId: data.id,
      partId: part.id,
      name: partLabel,
      orderedQty: qty,
      createdAt: data.created_at,
    };

    setPendingOrders((prev) => [newOrder, ...prev]);
    setReceiveQtyMap((prev) => ({ ...prev, [data.id]: String(qty) }));
    setOrderQtyMap((prev) => ({ ...prev, [part.id]: '' }));
    setMessage(`${partLabel} — ${qty} পিস অর্ডার ডাটাবেসে সেভ হয়েছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} pcs of ${partLabel}`);
  }

  async function handleConfirmReceived(orderItem) {
    const receivedQty = Number(
      receiveQtyMap[orderItem.orderId] ?? orderItem.orderedQty
    );
    if (!Number.isFinite(receivedQty) || receivedQty <= 0) {
      setError('কত পিস মাল এসেছে তা বসাও।');
      return;
    }

    const currentPart = parts.find((p) => p.id === orderItem.partId);
    if (!currentPart) {
      setError('পার্টসটি খুঁজে পাওয়া যায়নি।');
      return;
    }

    setError('');
    setMessage('');
    const currentQty = Number(
      currentPart.stock_qty ?? currentPart.current_stock ?? 0
    );
    const nextStock = currentQty + receivedQty;
    const minVal = Number(
      currentPart.min_stock ?? currentPart.min_stock_alert ?? 2
    );
    const nextStatus =
      nextStock <= 0
        ? 'out_of_stock'
        : nextStock <= minVal
        ? 'low_stock'
        : 'in_stock';

    const { error: stockErr } = await supabase
      .from('parts')
      .update({
        stock_qty: nextStock,
        current_stock: nextStock,
        restock_status: nextStatus,
      })
      .eq('id', currentPart.id);

    if (stockErr) {
      setError(stockErr.message);
      return;
    }

    const { error: orderUpdateErr } = await supabase
      .from('stock_orders')
      .update({
        status: 'received',
        received_qty: receivedQty,
        received_at: new Date().toISOString(),
      })
      .eq('id', orderItem.orderId);

    if (orderUpdateErr) {
      setError(orderUpdateErr.message);
      return;
    }

    const partLabel = currentPart.name || currentPart.part_name || 'Part';
    setParts((prev) =>
      prev.map((p) =>
        p.id === currentPart.id
          ? {
              ...p,
              stock_qty: nextStock,
              current_stock: nextStock,
              restock_status: nextStatus,
            }
          : p
      )
    );
    setPendingOrders((prev) =>
      prev.filter((item) => item.orderId !== orderItem.orderId)
    );
    setMessage(
      `${partLabel} — ${receivedQty} পিস রিসিভ কনফার্ম হয়েছে (নতুন স্টক: ${nextStock})।`
    );
    await logActivity(
      'RECEIVE_STOCK',
      `Received ${receivedQty} pcs of ${partLabel} -> stock ${nextStock}`
    );
  }

  function handleRequestDeletePart(part) {
    if (!canDeleteAsOwner) {
      setError('শুধুমাত্র Owner অ্যাকাউন্ট থেকেই ডিলিট করা যাবে।');
      return;
    }
    setPartToDelete(part);
  }

  async function handleConfirmDeletePart() {
    if (!partToDelete || !canDeleteAsOwner) return;

    const target = partToDelete;
    const { error: deleteErr } = await supabase
      .from('parts')
      .delete()
      .eq('id', target.id);

    if (deleteErr) {
      throw new Error(deleteErr.message);
    }

    const partLabel = target.name || target.part_name || 'Part';
    setParts((prev) => prev.filter((p) => p.id !== target.id));
    setPendingOrders((prev) => prev.filter((o) => o.partId !== target.id));
    if (editingId === target.id) setEditingId(null);
    setPartToDelete(null);
    setMessage(`${partLabel} ডিলিট করা হয়েছে।`);
    await logActivity(
      'DELETE_PART_BY_OWNER',
      `Owner deleted part ${partLabel} (${target.id})`
    );
  }

  const normalizedParts = parts.map((p) => ({
    ...p,
    displayName: p.name || p.part_name || 'Unnamed Part',
    displayCode: p.barcode || p.sku || p.part_number || '',
    displayPartNumber: p.part_number || p.sku || '',
    displayModel: p.bike_model || 'Universal',
    displayBrand: p.brand || 'Generic',
    displayRack: p.rack_location || 'Main Rack',
    displayStatus: p.restock_status || 'in_stock',
    displayCost: Number(p.cost_price ?? p.purchase_price ?? 0),
    displayRetail: Number(p.retail_price ?? p.retail_mrp ?? 0),
    displayMechanic: Number(
      p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? p.retail_mrp ?? 0
    ),
    displayStock: Number(p.stock_qty ?? p.current_stock ?? 0),
    displayMin: Number(p.min_stock ?? p.min_stock_alert ?? 2),
  }));

  const lowStockCount = normalizedParts.filter(
    (p) => p.displayStock <= p.displayMin
  ).length;

  const filteredParts = normalizedParts.filter((p) => {
    const isLow = p.displayStock <= p.displayMin;
    if (onlyLowStock && !isLow) return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(p.displayName).toLowerCase().includes(q) ||
      String(p.displayCode).toLowerCase().includes(q) ||
      String(p.displayPartNumber).toLowerCase().includes(q) ||
      String(p.displayBrand).toLowerCase().includes(q) ||
      String(p.displayModel).toLowerCase().includes(q) ||
      String(p.displayRack).toLowerCase().includes(q)
    );
  });

  // ক্যালকুলেটরের হিসাব
  const mrpNum = Math.max(0, Number(calcMrp) || 0);
  const buyPctNum = Math.min(100, Math.max(0, Number(calcBuyPct) || 0));
  const retailPctNum = Math.min(100, Math.max(0, Number(calcRetailPct) || 0));
  const mechPctNum = Math.min(100, Math.max(0, Number(calcMechPct) || 0));
  const fmtCalc = (val) => (calcRound ? Math.round(val) : Number(val.toFixed(2)));
  const calcCost = fmtCalc(mrpNum * (1 - buyPctNum / 100));
  const calcRetail = fmtCalc(mrpNum * (1 - retailPctNum / 100));
  const calcMech = fmtCalc(mrpNum * (1 - mechPctNum / 100));
  const calcMargin = Number((calcRetail - calcCost).toFixed(2));

  return (
    <AppShell title="Parts Inventory">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              স্পেয়ার পার্টস, স্টক ও অর্ডার
            </h2>
            <p className="text-xs text-slate-500">
              মোট আইটেম: {normalizedParts.length} | কম স্টক:{' '}
              <strong>{lowStockCount}</strong> | পেন্ডিং অর্ডার:{' '}
              <strong>{pendingOrders.length}</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowBarcodeModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
          >
            <FileDown className="h-4 w-4" />
            ছোট স্টিকার PDF
          </button>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {message}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        {pendingOrders.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
              <PackageCheck className="h-4 w-4 text-amber-700" />
              <span>
                অর্ডার দেওয়া মাল — এলে কনফার্ম করো ({pendingOrders.length})
              </span>
            </div>

            {pendingOrders.map((orderItem) => (
              <div
                key={orderItem.orderId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-2.5"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {orderItem.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    অর্ডার দেওয়া: <strong>{orderItem.orderedQty}</strong> পিস
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    value={
                      receiveQtyMap[orderItem.orderId] ?? orderItem.orderedQty
                    }
                    onChange={(e) =>
                      setReceiveQtyMap((prev) => ({
                        ...prev,
                        [orderItem.orderId]: e.target.value,
                      }))
                    }
                    className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => handleConfirmReceived(orderItem)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    মাল এসেছে
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={handleAddPart}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <PackagePlus className="h-4 w-4 text-blue-600" />
              <span>নতুন পার্টস যুক্ত করুন</span>
            </div>

            <button
              type="button"
              onClick={() => setCalcOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
            >
              <Calculator className="h-4 w-4" />
              MRP ক্যালকুলেটর
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="পার্টসের নাম *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="বারকোড / SKU"
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={scanning ? stopScanner : startScanner}
                className="rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-slate-700"
                title="Scan Barcode"
              >
                {scanning ? (
                  <X className="h-4 w-4" />
                ) : (
                  <Camera className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {scanning && (
            <div
              id={scannerContainerId}
              className="min-h-[200px] overflow-hidden rounded-lg border border-slate-300 bg-slate-950"
            />
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input
              type="text"
              placeholder="পার্ট নম্বর / SKU"
              value={form.part_number}
              onChange={(e) =>
                setForm({
                  ...form,
                  part_number: e.target.value,
                  sku: e.target.value,
                })
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="বাইক মডেল"
              value={form.bike_model}
              onChange={(e) => setForm({ ...form, bike_model: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="ব্র্যান্ড"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="র‍্যাক লোকেশন"
              value={form.rack_location}
              onChange={(e) =>
                setForm({ ...form, rack_location: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            <select
              value={form.restock_status}
              onChange={(e) =>
                setForm({ ...form, restock_status: e.target.value })
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
            >
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="ordered">Ordered</option>
            </select>
            <input
              type="number"
              step="0.01"
              placeholder="কেনা দাম"
              value={form.cost_price}
              onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Retail দাম"
              value={form.retail_price}
              onChange={(e) =>
                setForm({ ...form, retail_price: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Mechanic দাম"
              value={form.mechanic_price}
              onChange={(e) =>
                setForm({ ...form, mechanic_price: e.target.value })
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="number"
              placeholder="স্টক সংখ্যা"
              value={form.stock_qty}
              onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
            <input
              type="number"
              placeholder="কম স্টক সীমা (min)"
              value={form.min_stock}
              onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'সেভ হচ্ছে...' : 'পার্টস সেভ করো'}
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="নাম, কোড, ব্র্যান্ড, মডেল বা র‍্যাক দিয়ে খুঁজুন..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm"
            />
          </div>

          <button
            type="button"
            onClick={() => setOnlyLowStock((prev) => !prev)}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold ${
              onlyLowStock
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            শুধু কম স্টক ({lowStockCount})
          </button>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-500">
            লোড হচ্ছে...
          </p>
        ) : filteredParts.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            কোনো পার্টস পাওয়া যায়নি।
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredParts.map((part) => {
              const isLow = part.displayStock <= part.displayMin;
              const isEditing = editingId === part.id;

              return (
                <div
                  key={part.id}
                  className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {part.displayName}
                        </p>
                        {isLow && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Low Stock
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {part.displayStatus}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        কোড: {part.displayCode} | মডেল: {part.displayModel} |
                        ব্র্যান্ড: {part.displayBrand} | র‍্যাক: {part.displayRack}
                      </p>
                      <p className="text-xs text-slate-500">
                        কেনা: ₹{part.displayCost} | Retail: ₹{part.displayRetail}{' '}
                        | Mechanic: ₹{part.displayMechanic} | min: {part.displayMin}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEditingPart(part)
                        }
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                        title="Edit Details"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAdjustStock(part, -1)}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[2rem] text-center text-sm font-bold">
                        {part.displayStock}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAdjustStock(part, 1)}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>

                      {canDeleteAsOwner && (
                        <button
                          type="button"
                          onClick={() => handleRequestDeletePart(part)}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                          title="Owner Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <input
                          type="text"
                          placeholder="নাম"
                          value={editForm.name}
                          onChange={(e) =>
                            setEditForm({ ...editForm, name: e.target.value })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="বাইক মডেল"
                          value={editForm.bike_model}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              bike_model: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="ব্র্যান্ড"
                          value={editForm.brand}
                          onChange={(e) =>
                            setEditForm({ ...editForm, brand: e.target.value })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          placeholder="র‍্যাক লোকেশন"
                          value={editForm.rack_location}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              rack_location: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                        <select
                          value={editForm.restock_status}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              restock_status: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="in_stock">In Stock</option>
                          <option value="low_stock">Low Stock</option>
                          <option value="out_of_stock">Out of Stock</option>
                          <option value="ordered">Ordered</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="কেনা"
                          value={editForm.cost_price}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              cost_price: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Retail"
                          value={editForm.retail_price}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              retail_price: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Mechanic"
                          value={editForm.mechanic_price}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              mechanic_price: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          placeholder="স্টক"
                          value={editForm.stock_qty}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              stock_qty: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          placeholder="Min"
                          value={editForm.min_stock}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              min_stock: e.target.value,
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCalcOpen(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
                        >
                          <Calculator className="h-3.5 w-3.5" />
                          ক্যালকুলেটর
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
                        >
                          বাতিল
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === part.id}
                          onClick={() => handleSaveEditPart(part)}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {updatingId === part.id ? 'সেভ হচ্ছে...' : 'আপডেট সেভ করো'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-2">
                    <input
                      type="number"
                      min="1"
                      placeholder="অর্ডার পিস"
                      value={orderQtyMap[part.id] ?? ''}
                      onChange={(e) =>
                        setOrderQtyMap((prev) => ({
                          ...prev,
                          [part.id]: e.target.value,
                        }))
                      }
                      className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handlePlaceOrder(part)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      অর্ডার দাও
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showBarcodeModal && (
          <BarcodePdfModal
            parts={normalizedParts}
            onClose={() => setShowBarcodeModal(false)}
          />
        )}

        {partToDelete && canDeleteAsOwner && (
          <OwnerPasswordModal
            title="Owner পাসওয়ার্ড দিয়ে ডিলিট করুন"
            description={`"${partToDelete.name || partToDelete.part_name}" পার্টসটি ডিলিট করতে চাইলে তোমার Owner পাসওয়ার্ড লিখো।`}
            onConfirm={handleConfirmDeletePart}
            onClose={() => setPartToDelete(null)}
          />
        )}

        {calcOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    MRP ডিসকাউন্ট ক্যালকুলেটর (শুধু হিসাব)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCalcOpen(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-3 text-sm">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    MRP (গায়ে লেখা দাম ₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    autoFocus
                    placeholder="যেমন: 1000"
                    value={calcMrp}
                    onChange={(e) => setCalcMrp(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      কেনা ছাড় (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={calcBuyPct}
                      onChange={(e) => setCalcBuyPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Retail ছাড় (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={calcRetailPct}
                      onChange={(e) => setCalcRetailPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Mechanic ছাড় (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={calcMechPct}
                      onChange={(e) => setCalcMechPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={calcRound}
                    onChange={(e) => setCalcRound(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  পূর্ণ সংখ্যায় হিসাব দেখাও (Round figure)
                </label>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">কেনা দাম</p>
                    <p className="text-sm font-extrabold text-slate-900">
                      ₹{calcCost}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyCalc('cost', calcCost)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'cost' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === 'cost' ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Retail দাম</p>
                    <p className="text-sm font-extrabold text-blue-700">
                      ₹{calcRetail}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyCalc('retail', calcRetail)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'retail' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === 'retail' ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Mechanic দাম</p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      ₹{calcMech}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyCalc('mech', calcMech)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'mech' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === 'mech' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-600">
                  আনুমানিক লাভ (Retail − Cost):{' '}
                  <strong
                    className={
                      calcMargin >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }
                  >
                    ₹{calcMargin}
                  </strong>
                </p>

                <button
                  type="button"
                  onClick={() => setCalcOpen(false)}
                  className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
