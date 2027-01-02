import React, { useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
import { toTitleCase } from '../utils/textFormat';
import { logActivity } from '../services/auditService';
import {
  Calendar, CheckCircle2, ClipboardList, Lock, Phone, Receipt,
  RefreshCw, RotateCcw, Search,
} from 'lucide-react';

function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function localDateKey(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseAdvanceFromNotes(notes) {
  const m = String(notes || '').match(/অগ্রিম\s*₹\s*(\d+(?:\.\d+)?)/);
  return m ? Math.max(0, Number(m[1]) || 0) : 0;
}

export default function CatalogOrdersPanel({
  shopId,
  shopDisplayName,
  parts,
  customerType,
  getUnitPrice,
  activeOrderId,
  orders,
  loadingOrders,
  onRefreshOrders,
  onOrderStatusChanged,
  onLoadOrderToCart,
  onAutoBillCreated,
  onError,
  onMessage,
}) {
  const [showPanel, setShowPanel] = useState(false);
  const [orderFilter, setOrderFilter] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateMode, setDateMode] = useState('all'); // 'all' | 'today' | 'exact' | 'range'
  const [exactDate, setExactDate] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  const [updatingOrderId, setUpdatingOrderId] = useState(null);
  const [completingOrder, setCompletingOrder] = useState(null);
  const [billPayMethod, setBillPayMethod] = useState('cash');
  const [billPaidInput, setBillPaidInput] = useState('');
  const [autoBilling, setAutoBilling] = useState(false);

  const todayStr = useMemo(() => localDateKey(new Date().toISOString()), []);
  const pendingCount = useMemo(
    () => orders.filter((o) => (o.status || 'pending') === 'pending').length,
    [orders]
  );

  const visibleOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = orders.filter((o) => {
      const status = o.status || 'pending';
      if (orderFilter !== 'all' && status !== orderFilter) return false;

      const dKey = localDateKey(o.created_at);
      if (dateMode === 'today' && dKey !== todayStr) return false;
      if (dateMode === 'exact' && exactDate && dKey !== exactDate) return false;
      if (dateMode === 'range') {
        if (fromDate && dKey < fromDate) return false;
        if (toDate && dKey > toDate) return false;
      }

      if (!q) return true;
      const itemsText = (Array.isArray(o.items) ? o.items : [])
        .map((it) => `${it.name || ''} ${it.display_name || ''}`)
        .join(' ');
      return `${o.customer_name || ''} ${o.customer_phone || ''} ${o.id || ''} ${o.notes || ''} ${itemsText}`
        .toLowerCase()
        .includes(q);
    });

    const sorted = [...filtered];
    if (sortBy === 'oldest') {
      sorted.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    } else if (sortBy === 'name_az') {
      sorted.sort((a, b) => String(a.customer_name || '').localeCompare(String(b.customer_name || '')));
    } else if (sortBy === 'name_za') {
      sorted.sort((a, b) => String(b.customer_name || '').localeCompare(String(a.customer_name || '')));
    } else if (sortBy === 'amount_desc') {
      sorted.sort((a, b) => Number(b.estimated_total || 0) - Number(a.estimated_total || 0));
    } else {
      sorted.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    }
    return sorted;
  }, [orders, orderFilter, searchQuery, dateMode, exactDate, fromDate, toDate, sortBy, todayStr]);

  const handleCancelOrder = async (order) => {
    if (!shopId || (order.status || 'pending') !== 'pending') return;
    if (!window.confirm(`অর্ডার #${String(order.id).slice(0, 8)} বাতিল করবেন? বাতিল করলে আর ফিরে আনা যাবে না।`)) {
      return;
    }
    setUpdatingOrderId(order.id);
    onError?.('');
    const { data: updRows, error: updErr } = await supabase
      .from('customer_orders')
      .update({ status: 'cancelled' })
      .eq('id', order.id)
      .eq('shop_id', shopId)
      .eq('status', 'pending')
      .select('id');

    if (updErr) {
      onError?.(`অর্ডার বাতিল হয়নি: ${updErr.message}`);
    } else if (!updRows || updRows.length === 0) {
      onError?.('অর্ডারটি আগেই সম্পন্ন বা বাতিল হয়ে গেছে।');
      onRefreshOrders?.();
    } else {
      onOrderStatusChanged?.(order.id, 'cancelled');
      onMessage?.(`অর্ডার #${String(order.id).slice(0, 8)} বাতিল হয়েছে।`);
      const phone = normalizeIndianPhone(order.customer_phone);
      if (phone) {
        const text = `নমস্কার ${toTitleCase(order.customer_name || 'গ্রাহক')}, ${shopDisplayName} থেকে বলছি। দুঃখিত, আপনার অর্ডার #${String(order.id).slice(0, 8)} বাতিল করা হয়েছে।`;
        window.open(`https://wa.me/91${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      }
    }
    setUpdatingOrderId(null);
  };

  const openAutoCompleteBox = (order) => {
    onError?.('');
    if ((order.status || 'pending') !== 'pending') return;
    const total = Number(order.estimated_total || 0);
    setCompletingOrder(order);
    setBillPayMethod('cash');
    setBillPaidInput(total > 0 ? String(total) : '');
  };

  const handleConfirmAutoBillAndComplete = async (order) => {
    if (!shopId || autoBilling) return;
    onError?.('');
    const orderItems = Array.isArray(order.items) ? order.items : [];
    if (orderItems.length === 0) {
      onError?.('এই অর্ডারে কোনো আইটেম নেই।');
      return;
    }

    const matchedCart = [];
    const missingNames = [];
    for (const row of orderItems) {
      const matched = parts.find(
        (p) =>
          String(p.id) === String(row.part_id) ||
          (row.sku &&
            (String(p.barcode || '').toLowerCase() === String(row.sku).toLowerCase() ||
              String(p.sku || '').toLowerCase() === String(row.sku).toLowerCase())) ||
          (row.name &&
            String(p.part_name || p.name || '').toLowerCase() === String(row.name).toLowerCase())
      );
      if (!matched) {
        missingNames.push(row.display_name || row.name || 'Item');
        continue;
      }
      const qty = Math.max(0.001, Number(row.qty || 1));
      const available = Number(matched.current_stock ?? matched.stock_qty ?? 0);
      if (qty > available) {
        onError?.(`"${matched.part_name || matched.name}"-এর দোকানে স্টক আছে মাত্র ${formatQty(available)} (অর্ডার ${formatQty(qty)})! আগে গোডাউন থেকে ট্রান্সফার করুন বা "কার্টে লোড" করে ঠিক করুন।`);
        return;
      }
      const unitPrice = Number(row.unit_price || getUnitPrice(matched, customerType) || 0);
      const lineTotal = Number(row.line_total ?? (unitPrice * qty).toFixed(2));
      matchedCart.push({ part: matched, qty, unitPrice, lineTotal, displayName: row.display_name || row.name || matched.part_name });
    }

    if (missingNames.length > 0) {
      onError?.(`এই আইটেমগুলো ইনভেন্টরিতে মেলেনি: ${missingNames.join(', ')}`);
      return;
    }

    const finalTotal = Number(matchedCart.reduce((s, x) => s + Number(x.lineTotal || 0), 0).toFixed(2));
    const isDue = billPayMethod === 'due';
    const finalPaid = billPaidInput !== '' ? Math.max(0, Number(billPaidInput) || 0) : isDue ? parseAdvanceFromNotes(order.notes) : finalTotal;
    const finalDiff = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));
    const finalDiscount = isDue ? 0 : finalDiff;
    const finalDue = isDue ? finalDiff : 0;
    const cleanName = toTitleCase(order.customer_name || '');
    const cleanPhone = normalizeIndianPhone(order.customer_phone || '');

    if (isDue && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      onError?.('বাকি রাখতে হলে সঠিক ১০ ডিজিটের ফোন নম্বর প্রয়োজন।');
      return;
    }

    setAutoBilling(true);
    try {
      const { data: orderLockRows, error: lockErr } = await supabase
        .from('customer_orders')
        .update({ status: 'completed' })
        .eq('id', order.id)
        .eq('shop_id', shopId)
        .eq('status', 'pending')
        .select('id');

      if (lockErr) throw lockErr;
      if (!orderLockRows || orderLockRows.length === 0) {
        onError?.('এই অর্ডারটি ইতিমধ্যেই সম্পন্ন বা বাতিল হয়ে গেছে!');
        setCompletingOrder(null);
        await onRefreshOrders?.();
        return;
      }

      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id || null;
      const billNumber = `INV-${Date.now().toString().slice(-8)}`;

      const { data: billRow, error: billErr } = await supabase
        .from('bills')
        .insert([{
          shop_id: shopId,
          bill_number: billNumber,
          customer_type: customerType,
          customer_name: cleanName || null,
          customer_phone: cleanPhone || null,
          payment_method: isDue ? 'due' : billPayMethod,
          total_amount: finalTotal,
          paid_amount: finalPaid,
          due_amount: finalDue,
          discount_amount: finalDiscount,
          created_by: userId,
        }])
        .select()
        .single();
      if (billErr) throw billErr;

      const itemsPayload = matchedCart.map((item) => ({
        shop_id: shopId,
        bill_id: billRow.id,
        part_id: item.part.id,
        part_name: item.displayName,
        sku: item.part.sku || item.part.part_number || item.part.barcode || String(item.part.id),
        qty: item.qty,
        unit_price: item.unitPrice,
        line_total: item.lineTotal,
      }));

      const { error: itemsErr } = await supabase.from('bill_items').insert(itemsPayload);
      if (itemsErr) throw itemsErr;

      for (const item of matchedCart) {
        const { error: stockErr } = await supabase.rpc('deduct_part_stock', { p_part_id: item.part.id, p_qty: item.qty });
        if (stockErr) throw stockErr;
      }

      await logActivity('CREATE_BILL', {
        shopId,
        entityType: 'bills',
        entityId: billRow.id,
        description: `Auto-bill ${billNumber} from Online Order #${String(order.id).slice(0, 8)} Total: ₹${finalTotal}, Due: ₹${finalDue}`,
        metadata: { shop_id: shopId, bill_number: billNumber, order_id: order.id, customer_name: cleanName, customer_phone: cleanPhone, total_amount: finalTotal, paid_amount: finalPaid, due_amount: finalDue },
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

      setCompletingOrder(null);
      onOrderStatusChanged?.(order.id, 'completed');
      await onAutoBillCreated?.(createdSummary);
    } catch (err) {
      onError?.(err?.message || 'অটো বিল তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setAutoBilling(false);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setDateMode('all');
    setExactDate('');
    setFromDate('');
    setToDate('');
    setSortBy('newest');
  };

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-2.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-emerald-700" />
          <h2 className="text-xs font-bold text-emerald-950 sm:text-sm">
            ক্যাটালগ অর্ডার ({pendingCount} পেন্ডিং)
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {showPanel && (
            <div className="inline-flex rounded-lg border border-emerald-200 bg-white p-0.5 text-[11px] font-bold">
              {[['pending', 'পেন্ডিং'], ['completed', 'সম্পন্ন'], ['cancelled', 'বাতিল'], ['all', 'সব']].map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => { setOrderFilter(k); setCompletingOrder(null); }}
                  className={`rounded-md px-2 py-1 ${orderFilter === k ? 'bg-emerald-700 text-white' : 'text-emerald-900 hover:bg-emerald-50'}`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={onRefreshOrders} disabled={loadingOrders} className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-900">
            <RefreshCw className={`h-3 w-3 ${loadingOrders ? 'animate-spin' : ''}`} /> রিফ্রেশ
          </button>
          <button type="button" onClick={() => setShowPanel((p) => !p)} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-bold text-white">
            {showPanel ? 'লুকান' : 'দেখুন'}
          </button>
        </div>
      </div>

      {showPanel && (
        <div className="mt-3 space-y-3">
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-white p-2.5 text-xs">
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="নাম, ফোন নম্বর, অর্ডার # বা আইটেম খুঁজুন..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
                />
              </div>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold">
                <option value="newest">তারিখ: নতুন আগে</option>
                <option value="oldest">তারিখ: পুরোনো আগে</option>
                <option value="name_az">নাম: A → Z</option>
                <option value="name_za">নাম: Z → A</option>
                <option value="amount_desc">বেশি টাকা আগে</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
              <select value={dateMode} onChange={(e) => setDateMode(e.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 font-semibold">
                <option value="all">সব তারিখ</option>
                <option value="today">শুধু আজকে</option>
                <option value="exact">নির্দিষ্ট তারিখ</option>
                <option value="range">তারিখ থেকে তারিখ</option>
              </select>
              {dateMode === 'exact' && (
                <input type="date" value={exactDate} onChange={(e) => setExactDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1" />
              )}
              {dateMode === 'range' && (
                <>
                  <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1" />
                  <span className="font-bold text-slate-500">→</span>
                  <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1" />
                </>
              )}
              {(searchQuery || dateMode !== 'all' || sortBy !== 'newest') && (
                <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-bold text-slate-700 hover:bg-slate-50">
                  <RotateCcw className="h-3 w-3" /> রিসেট
                </button>
              )}
              <span className="ml-auto font-bold text-slate-500">মোট: {visibleOrders.length}</span>
            </div>
          </div>

          {loadingOrders ? (
            <p className="py-3 text-center text-xs text-slate-600">অর্ডার লোড হচ্ছে...</p>
          ) : visibleOrders.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-center text-xs text-slate-500">এই ফিল্টারে কোনো অর্ডার পাওয়া যায়নি।</p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {visibleOrders.map((order) => {
                const status = order.status || 'pending';
                const isPending = status === 'pending';
                const itemsList = Array.isArray(order.items) ? order.items : [];
                const cleanOrderPhone = normalizeIndianPhone(order.customer_phone);
                const isAutoOpen = completingOrder?.id === order.id;

                return (
                  <div key={order.id} className={`rounded-xl border bg-white p-3 ${activeOrderId === order.id ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {toTitleCase(order.customer_name || 'Customer')}{' '}
                          <span className="text-xs font-semibold text-slate-500">• {order.customer_phone || '-'}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          #{String(order.id).slice(0, 8)} • {order.created_at ? new Date(order.created_at).toLocaleString('en-IN') : ''}
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${status === 'completed' ? 'bg-emerald-100 text-emerald-800' : status === 'cancelled' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'}`}>
                        {!isPending && <Lock className="h-2.5 w-2.5" />}
                        {status === 'completed' ? 'সম্পন্ন' : status === 'cancelled' ? 'বাতিল' : 'পেন্ডিং'}
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-xs text-slate-700">
                      {itemsList.map((row, i) => (
                        <div key={i} className="flex justify-between">
                          <span>{row.display_name || row.name} × {formatQty(row.qty)}</span>
                          <span className="font-semibold">₹{row.line_total ?? Number(row.unit_price || 0) * Number(row.qty || 0)}</span>
                        </div>
                      ))}
                    </div>

                    {order.notes && <p className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-950">নোট: {order.notes}</p>}

                    {isAutoOpen && isPending && (
                      <div className="mt-2.5 space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/70 p-2.5 text-xs">
                        <p className="font-bold text-emerald-950">অটো বিল ও স্টক কেটে সম্পন্ন করুন (মোট ₹{order.estimated_total ?? 0})</p>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={billPayMethod}
                            onChange={(e) => {
                              const m = e.target.value;
                              setBillPayMethod(m);
                              if (m === 'due') setBillPaidInput(String(parseAdvanceFromNotes(order.notes)));
                              else setBillPaidInput(String(order.estimated_total ?? 0));
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                          >
                            <option value="cash">Cash</option>
                            <option value="upi">UPI</option>
                            <option value="due">Due (বাকি)</option>
                          </select>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={billPaidInput}
                            onChange={(e) => setBillPaidInput(e.target.value)}
                            placeholder="জমা টাকা ₹"
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => setCompletingOrder(null)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold">বাতিল</button>
                          <button type="button" disabled={autoBilling} onClick={() => handleConfirmAutoBillAndComplete(order)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-bold text-white disabled:opacity-50">
                            <Receipt className="h-3.5 w-3.5" /> {autoBilling ? 'বিল হচ্ছে...' : 'বিল সেভ ও সম্পন্ন'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                      <span className="text-xs font-extrabold">মোট: ₹{order.estimated_total ?? 0}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {cleanOrderPhone && (
                          <a href={`tel:+91${cleanOrderPhone}`} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950">
                            <Phone className="h-3 w-3" /> কল
                          </a>
                        )}
                        {isPending ? (
                          <>
                            <button type="button" onClick={() => onLoadOrderToCart?.(order)} className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white">কার্টে লোড</button>
                            <button type="button" onClick={() => openAutoCompleteBox(order)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                              <CheckCircle2 className="h-3 w-3" /> সম্পন্ন ও বিল
                            </button>
                            <button type="button" disabled={updatingOrderId === order.id} onClick={() => handleCancelOrder(order)} className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700">বাতিল</button>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">
                            <Lock className="h-3 w-3" /> লকড ({status === 'completed' ? 'সম্পন্ন' : 'বাতিল'})
                          </span>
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
  );
}
