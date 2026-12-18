import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { isStrictlyOwner } from '../utils/ownerDeleteGuard';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import { BarcodePdfModal } from '../components/BarcodePdfModal';
import { AppShell } from '../components/layout/AppShell';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import {
  Camera,
  CheckCircle2,
  FileDown,
  Minus,
  PackageCheck,
  PackagePlus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { logActivity } from '../services/auditService';

const EMPTY_FORM = {
  sku: '',
  barcode: '',
  name: '',
  category: 'Engine & Clutch',
  cost_price: '',
  retail_price: '',
  mechanic_price: '',
  stock_qty: '',
  min_stock: '2',
};

export default function Parts() {
  const { profile } = useAuth();
  const canDeleteAsOwner = isStrictlyOwner(profile);

  const [parts, setParts] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [orderQtyMap, setOrderQtyMap] = useState({});
  const [receiveQtyMap, setReceiveQtyMap] = useState({});
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const [partToDelete, setPartToDelete] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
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
        .select('*, parts(name)')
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
        name: row.parts?.name || 'Unknown Part',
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

  async function handleAddPart(e) {
    e.preventDefault();
    setMessage('');
    setError('');

    if (!form.name.trim()) {
      setError('পার্টসের নাম লিখতে হবে।');
      return;
    }

    setSaving(true);
    const retailVal = Number(form.retail_price || 0);
    const mechanicVal =
      form.mechanic_price !== '' ? Number(form.mechanic_price) : retailVal;

    const payload = {
      sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-6)}`,
      barcode:
        form.barcode.trim() ||
        form.sku.trim() ||
        Date.now().toString().slice(-8),
      name: form.name.trim(),
      category: form.category || 'Engine & Clutch',
      cost_price: Number(form.cost_price || 0),
      retail_price: retailVal,
      mechanic_price: mechanicVal,
      stock_qty: Number(form.stock_qty || 0),
      min_stock: Number(form.min_stock || 2),
    };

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
      setMessage('নতুন পার্টস ক্লাউডে সেভ হয়েছে।');
      await logActivity('ADD_PART', `Added part ${data.name}`);
    }
    setSaving(false);
  }

  async function handleAdjustStock(part, delta) {
    const nextQty = Math.max(0, Number(part.stock_qty || 0) + delta);
    const { error: updateError } = await supabase
      .from('parts')
      .update({ stock_qty: nextQty })
      .eq('id', part.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setParts((prev) =>
      prev.map((p) => (p.id === part.id ? { ...p, stock_qty: nextQty } : p))
    );
    await logActivity(
      'ADJUST_STOCK',
      `${part.name}: ${part.stock_qty} -> ${nextQty}`
    );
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

    const newOrder = {
      orderId: data.id,
      partId: part.id,
      name: part.name,
      orderedQty: qty,
      createdAt: data.created_at,
    };

    setPendingOrders((prev) => [newOrder, ...prev]);
    setReceiveQtyMap((prev) => ({ ...prev, [data.id]: String(qty) }));
    setOrderQtyMap((prev) => ({ ...prev, [part.id]: '' }));
    setMessage(`${part.name} — ${qty} পিস অর্ডার ডাটাবেসে সেভ হয়েছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} pcs of ${part.name}`);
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
    const nextStock = Number(currentPart.stock_qty || 0) + receivedQty;

    const { error: stockErr } = await supabase
      .from('parts')
      .update({ stock_qty: nextStock })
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

    setParts((prev) =>
      prev.map((p) =>
        p.id === currentPart.id ? { ...p, stock_qty: nextStock } : p
      )
    );
    setPendingOrders((prev) =>
      prev.filter((item) => item.orderId !== orderItem.orderId)
    );
    setMessage(
      `${currentPart.name} — ${receivedQty} পিস রিসিভ কনফার্ম হয়েছে (নতুন স্টক: ${nextStock})।`
    );
    await logActivity(
      'RECEIVE_STOCK',
      `Received ${receivedQty} pcs of ${currentPart.name} -> stock ${nextStock}`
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

    setParts((prev) => prev.filter((p) => p.id !== target.id));
    setPendingOrders((prev) => prev.filter((o) => o.partId !== target.id));
    setPartToDelete(null);
    setMessage(`${target.name} ডিলিট করা হয়েছে।`);
    await logActivity(
      'DELETE_PART_BY_OWNER',
      `Owner deleted part ${target.name} (${target.id})`
    );
  }

  const lowStockCount = parts.filter(
    (p) => Number(p.stock_qty ?? 0) <= Number(p.min_stock ?? 2)
  ).length;

  const filteredParts = parts.filter((p) => {
    const isLow = Number(p.stock_qty ?? 0) <= Number(p.min_stock ?? 2);
    if (onlyLowStock && !isLow) return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(p.name || '')
        .toLowerCase()
        .includes(q) ||
      String(p.barcode || '')
        .toLowerCase()
        .includes(q) ||
      String(p.sku || '')
        .toLowerCase()
        .includes(q)
    );
  });

  return (
    <AppShell title="Parts Inventory">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              স্পেয়ার পার্টস, স্টক ও অর্ডার
            </h2>
            <p className="text-xs text-slate-500">
              মোট আইটেম: {parts.length} | কম স্টক:{' '}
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
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <PackagePlus className="h-4 w-4 text-blue-600" />
            <span>নতুন পার্টস যুক্ত করুন</span>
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

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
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
              placeholder="নাম, বারকোড বা SKU দিয়ে খুঁজুন..."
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
              const isLow =
                Number(part.stock_qty ?? 0) <= Number(part.min_stock ?? 2);
              return (
                <div
                  key={part.id}
                  className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {part.name}
                        </p>
                        {isLow && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            Low Stock
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        কোড: {part.barcode || part.sku} | কেনা: ₹
                        {part.cost_price ?? 0} | Retail: ₹
                        {part.retail_price ?? 0} | Mechanic: ₹
                        {part.mechanic_price ?? part.retail_price ?? 0} | min:{' '}
                        {part.min_stock ?? 2}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAdjustStock(part, -1)}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[2rem] text-center text-sm font-bold">
                        {part.stock_qty ?? 0}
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
            parts={parts}
            onClose={() => setShowBarcodeModal(false)}
          />
        )}

        {partToDelete && canDeleteAsOwner && (
          <OwnerPasswordModal
            title="Owner পাসওয়ার্ড দিয়ে ডিলিট করুন"
            description={`"${partToDelete.name}" পার্টসটি ডিলিট করতে চাইলে তোমার Owner পাসওয়ার্ড লিখো।`}
            onConfirm={handleConfirmDeletePart}
            onClose={() => setPartToDelete(null)}
          />
        )}
      </div>
    </AppShell>
  );
}
