import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import {
  Camera,
  CheckCircle2,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  X,
  ImagePlus,
  ShieldCheck,
} from 'lucide-react';
import { logActivity } from '../services/auditService';

export default function PosBilling() {
  const [parts, setParts] = useState([]);
  const [loadingParts, setLoadingParts] = useState(true);
  const [search, setSearch] = useState('');
  const [customerType, setCustomerType] = useState('retail');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paidInput, setPaidInput] = useState('');
  const [sellOnDue, setSellOnDue] = useState(false);
  const [adminPinApproved, setAdminPinApproved] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);

  const [cart, setCart] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [customerDueAlert, setCustomerDueAlert] = useState(null);
  const [checkingDue, setCheckingDue] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const scannerRef = useRef(null);
  const isMountedRef = useRef(true);
  const scanLockRef = useRef(false);
  const fileInputRef = useRef(null);
  const scannerContainerId = 'pos-qr-scanner';

  const loadParts = async () => {
    setLoadingParts(true);
    setError('');
    const { data, error: fetchError } = await supabase
      .from('parts')
      .select('*')
      .order('part_name', { ascending: true });

    if (fetchError) {
      setError(fetchError.message || 'Parts লোড করা যায়নি');
    } else {
      setParts(data || []);
    }
    setLoadingParts(false);
  };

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

    const handleVisibilityChange = () => {
      if (document.hidden) stopScanner();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopSafeScanner(scannerRef.current);
      scannerRef.current = null;
    };
  }, [stopScanner]);

  const getUnitPrice = (part, type = customerType) => {
    if (type === 'mechanic') {
      const mech = Number(part.mechanic_rate ?? part.mechanic_price);
      if (mech > 0) return mech;
    }
    return Number(part.retail_mrp ?? part.retail_price ?? 0);
  };

  const getMinUnitPrice = (part, type = customerType) => {
    if (type === 'mechanic') {
      const minMech = Number(part.min_mechanic_price);
      if (Number.isFinite(minMech) && minMech > 0) return minMech;
      return getUnitPrice(part, 'mechanic');
    }
    const minRet = Number(part.min_retail_price);
    if (Number.isFinite(minRet) && minRet > 0) return minRet;
    return getUnitPrice(part, 'retail');
  };

  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => {
        const unitPrice = getUnitPrice(item.part, customerType);
        const qtyNum = Math.max(1, Number(item.qty) || 1);
        return {
          ...item,
          unitPrice,
          lineTotal: unitPrice * qtyNum,
        };
      })
    );
    setAdminPinApproved(false);
  }, [customerType]);

  // জমা বা কার্ট বদলালে পুরনো PIN অনুমোদন রিসেট
  useEffect(() => {
    setAdminPinApproved(false);
  }, [paidInput, cart.length]);

  const addToCart = useCallback(
    (part) => {
      setError('');
      setMessage('');
      const partLabel = part.part_name || 'Part';
      const available = Number(part.current_stock ?? part.stock_qty ?? 0);
      if (available <= 0) {
        setError(`"${partLabel}"-এর স্টক নেই (0)।`);
        return;
      }

      const unitPrice = getUnitPrice(part, customerType);

      setCart((prev) => {
        const idx = prev.findIndex((x) => x.part.id === part.id);
        if (idx > -1) {
          const currentQty = Math.max(1, Number(prev[idx].qty) || 1);
          if (currentQty + 1 > available) {
            setError(`"${partLabel}"-এর সর্বোচ্চ স্টক ${available} পিস আছে।`);
            return prev;
          }
          const nextQty = currentQty + 1;
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            qty: nextQty,
            unitPrice,
            lineTotal: unitPrice * nextQty,
          };
          return updated;
        }
        return [...prev, { part, qty: 1, unitPrice, lineTotal: unitPrice }];
      });
    },
    [customerType]
  );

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
        addToCart(matched);
        setMessage(
          `স্ক্যান ও কার্টে যুক্ত: ${matched.part_name} (${
            matched.part_number || matched.barcode || ''
          })`
        );
      } else {
        setSearch(rawCode);
        setMessage(`স্ক্যান হয়েছে: ${rawCode}`);
      }
      await stopScanner();
    },
    [parts, addToCart, stopScanner]
  );

  const startScanner = async () => {
    setError('');
    setMessage('');
    if (!window.isSecureContext && location.hostname !== 'localhost') {
      setError('ক্যামেরা চালানোর জন্য HTTPS সংযোগ প্রয়োজন।');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('এই ব্রাউজারে লাইভ ক্যামেরা সাপোর্ট নেই। "ছবি" বাটন দিয়ে বারকোডের ছবি তুলুন।');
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
          setError('ক্যামেরা পারমিশন দেওয়া নেই। ব্রাউজার/ফোনের Settings থেকে Camera Allow করুন।');
        } else {
          setError(msg || 'ক্যামেরা চালু করা যায়নি। "ছবি" বাটন দিয়ে বারকোডের ছবি তুলে স্ক্যান করুন।');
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
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'],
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
        } catch (_) {}
      }
    } catch (_) {
      setError('ছবি থেকে বারকোড পড়া যায়নি। পরিষ্কার আলোয় ছবি তুলুন বা সার্চ বক্সে কোড লিখুন।');
    }
  };

  const updateCartQty = (partId, delta) => {
    setError('');
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.part.id !== partId) return item;
          const currentQty = Math.max(1, Number(item.qty) || 1);
          const nextQty = currentQty + delta;
          if (nextQty <= 0) return null;
          const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
          if (nextQty > maxStock) {
            setError(`"${item.part.part_name || 'Part'}"-এর স্টক ${maxStock} পিসের বেশি নয়।`);
            return item;
          }
          return { ...item, qty: nextQty, lineTotal: item.unitPrice * nextQty };
        })
        .filter(Boolean)
    );
  };

  const setCartQty = (partId, rawValue) => {
    setError('');
    if (rawValue === '') {
      setCart((prev) =>
        prev.map((item) =>
          item.part.id === partId ? { ...item, qty: '', lineTotal: 0 } : item
        )
      );
      return;
    }
    const parsed = parseInt(rawValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.part.id !== partId) return item;
        const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
        if (parsed > maxStock) {
          setError(`"${item.part.part_name || 'Part'}"-এর স্টক ${maxStock} পিসের বেশি নয়।`);
          return { ...item, qty: maxStock, lineTotal: item.unitPrice * maxStock };
        }
        return { ...item, qty: parsed, lineTotal: item.unitPrice * parsed };
      })
    );
  };

  const removeFromCart = (partId) => {
    setCart((prev) => prev.filter((item) => item.part.id !== partId));
  };

  const totalAmount = cart.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0);
  const totalMinAllowed = cart.reduce((sum, item) => {
    const qtyNum = Math.max(1, Number(item.qty) || 1);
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
    !isDueBill &&
    cart.length > 0 &&
    paidInput !== '' &&
    effectivePaid < totalMinAllowed;

  const fetchOldDueInfo = async (nameValue, phoneValue) => {
    const cleanName = String(nameValue || '').trim();
    const cleanPhone = String(phoneValue || '').replace(/\D/g, '').slice(0, 10);
    if (!cleanPhone && cleanName.length < 2) return null;

    let query = supabase
      .from('bills')
      .select('id, bill_number, customer_name, customer_phone, due_amount')
      .gt('due_amount', 0);

    if (cleanPhone) query = query.eq('customer_phone', cleanPhone);
    else query = query.ilike('customer_name', `%${cleanName}%`);

    const { data, error: dueErr } = await query;
    if (dueErr || !data || data.length === 0) return null;

    const oldDueTotal = data.reduce((sum, b) => sum + Number(b.due_amount || 0), 0);
    const matchedCustomers = [];
    const seen = new Set();
    for (const b of data) {
      const name = String(b.customer_name || '').trim() || 'নাম নেই';
      const phone = String(b.customer_phone || '').trim();
      const key = `${name.toLowerCase()}|${phone}`;
      if (!seen.has(key)) {
        seen.add(key);
        matchedCustomers.push({ name, phone });
      }
    }
    return { total: Number(oldDueTotal.toFixed(2)), billsCount: data.length, customers: matchedCustomers };
  };

  useEffect(() => {
    if (!isDueBill) {
      setCustomerDueAlert(null);
      setCheckingDue(false);
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);
    if (!cleanPhone && cleanName.length < 2) {
      setCustomerDueAlert(null);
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
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isDueBill, customerName, customerPhone]);

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (cart.length === 0) {
      setError('বিল তৈরি করার আগে কার্টে অন্তত ১টি পার্টস যোগ করুন।');
      return;
    }

    if (isBelowMinPrice && !adminPinApproved) {
      setError(
        "⚠️ এই মূল্যে বিক্রি করা সম্ভব নয়! অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে। (কাস্টমার বাকি রাখলে নিচের 'বাকিতে বিক্রি' বক্সে টিক দিন অথবা অ্যাডমিন পিন ব্যবহার করুন)"
      );
      return;
    }

    const normalizedCart = cart.map((item) => {
      const qtyNum = Math.max(1, parseInt(item.qty, 10) || 1);
      const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
      const safeQty = maxStock > 0 ? Math.min(qtyNum, maxStock) : qtyNum;
      return { ...item, qty: safeQty, lineTotal: Number(item.unitPrice || 0) * safeQty };
    });

    const finalTotal = normalizedCart.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0);
    const finalPaid = paidInput !== '' ? Math.max(0, Number(paidInput) || 0) : isDueBill ? 0 : finalTotal;
    const finalDiff = Math.max(0, Number((finalTotal - finalPaid).toFixed(2)));
    const finalDiscount = isDueBill ? 0 : finalDiff;
    const finalDue = isDueBill ? finalDiff : 0;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(0, 10);

    if (isDueBill && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('ডিউ বা বাকি বিল হলে সঠিক ১০ ডিজিটের ফোন নম্বর দিন (৬, ৭, ৮ বা ৯ দিয়ে শুরু)।');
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
          oldDue.customers?.map((c) => (c.phone ? `${c.name} (${c.phone})` : c.name)).join(', ') ||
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

      const itemsPayload = normalizedCart.map((item) => ({
        bill_id: billRow.id,
        part_id: item.part.id,
        part_name: item.part.part_name,
        sku: item.part.sku || item.part.part_number || item.part.barcode || String(item.part.id),
        qty: item.qty,
        unit_price: item.unitPrice,
        line_total: item.lineTotal,
      }));

      const { error: itemsError } = await supabase.from('bill_items').insert(itemsPayload);
      if (itemsError) throw itemsError;

      for (const item of normalizedCart) {
        const { error: stockErr } = await supabase.rpc('deduct_part_stock', {
          p_part_id: item.part.id,
          p_qty: item.qty,
        });
        if (stockErr) throw stockErr;
      }

      await logActivity('CREATE_BILL', {
        entityType: 'bills',
        entityId: billRow.id,
        description: `Bill ${billNumber} (${customerType.toUpperCase()}, ${(isDueBill ? 'DUE' : paymentMethod).toUpperCase()}) Total: ₹${finalTotal}, Discount: ₹${finalDiscount}, Due: ₹${finalDue}${adminPinApproved ? ' [ADMIN PIN APPROVED]' : ''}`,
        metadata: {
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

      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setPaidInput('');
      setSellOnDue(false);
      setAdminPinApproved(false);
      setCustomerDueAlert(null);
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

  const filteredParts = parts.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (item.part_name || '').toLowerCase().includes(q) ||
      (item.part_number || '').toLowerCase().includes(q) ||
      (item.barcode || '').toLowerCase().includes(q) ||
      (item.bike_model || '').toLowerCase().includes(q) ||
      (item.brand || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 pb-6">
      {message && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Search className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">
              পার্টস নির্বাচন ({customerType === 'mechanic' ? 'Mechanic রেট' : 'Retail রেট'})
            </h2>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setCustomerType('retail')}
              className={`rounded-md px-3 py-1.5 ${
                customerType === 'retail' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Retail
            </button>
            <button
              type="button"
              onClick={() => setCustomerType('mechanic')}
              className={`rounded-md px-3 py-1.5 ${
                customerType === 'mechanic' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              Mechanic
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="পার্টসের নাম, নম্বর বা বারকোড খুঁজুন..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          />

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
            <ImagePlus className="h-4 w-4 text-emerald-600" />
            ছবি
          </button>

          {!scanning ? (
            <button
              type="button"
              disabled={startingCamera}
              onClick={startScanner}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              <Camera className="h-4 w-4 text-blue-600" />
              {startingCamera ? 'খুলছে...' : 'স্ক্যান'}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopScanner}
              className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700"
            >
              <X className="h-4 w-4" />
              বন্ধ
            </button>
          )}
        </div>

        {scanning && (
          <div className="mb-3 overflow-hidden rounded-lg border border-blue-200 bg-slate-950 p-2">
            {startingCamera && (
              <p className="py-2 text-center text-xs text-slate-300">ক্যামেরা চালু হচ্ছে...</p>
            )}
            <div id={scannerContainerId} className="min-h-[220px] w-full" />
          </div>
        )}

        {loadingParts ? (
          <p className="py-4 text-center text-sm text-slate-500">পার্টস লোড হচ্ছে...</p>
        ) : filteredParts.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">কোনো পার্টস পাওয়া যায়নি।</p>
        ) : (
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {filteredParts.map((part) => {
              const rate = getUnitPrice(part, customerType);
              const outOfStock = Number(part.current_stock ?? part.stock_qty ?? 0) <= 0;
              return (
                <div
                  key={part.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {part.part_name}{' '}
                      {part.rack_location && (
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {part.rack_location}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">
                      Part No:{' '}
                      <span className="font-mono">{part.part_number || part.barcode || '-'}</span> •
                      Stock: {part.current_stock ?? part.stock_qty ?? 0}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-bold text-slate-900">₹{rate}</span>
                    <button
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addToCart(part)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      যোগ
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <form
        onSubmit={handleCheckout}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm simple-card"
      >
        <div className="mb-3 flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">কার্ট ও বিলিং ({cart.length})</h2>
        </div>

        {cart.length === 0 ? (
          <p className="rounded-lg bg-slate-50 py-4 text-center text-sm text-slate-500">
            কার্ট খালি। ওপরে পার্টস থেকে **যোগ** চাপুন।
          </p>
        ) : (
          <div className="mb-4 space-y-2">
            {cart.map((item) => (
              <div
                key={item.part.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                    <span className="truncate">{item.part.part_name}</span>
                    {item.part.rack_location && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                        {item.part.rack_location}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    ₹{item.unitPrice} × {item.qty || 0} ={' '}
                    <strong className="text-slate-800">₹{item.lineTotal}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.part.id, -1)}
                    className="rounded border border-slate-300 p-1 text-slate-700 hover:bg-slate-100"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max={Math.max(1, Number(item.part.current_stock ?? item.part.stock_qty ?? 1))}
                    value={item.qty}
                    onChange={(e) => setCartQty(item.part.id, e.target.value)}
                    onBlur={() => {
                      if (item.qty === '' || Number(item.qty) < 1) {
                        setCartQty(item.part.id, '1');
                      }
                    }}
                    className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 text-center text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.part.id, 1)}
                    className="rounded border border-slate-300 p-1 text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.part.id)}
                    className="ml-1 rounded p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ক্রেতা বা মিস্ত্রির নাম {isDueBill ? '(ডিউ আছে — দিন)' : '(ঐচ্ছিক)'}
            </label>
            <input
              type="text"
              placeholder="যেমন: Raju Garage"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                isDueBill
                  ? 'border-amber-500 bg-amber-50/40 focus:border-amber-600'
                  : 'border-slate-300 focus:border-blue-600'
              }`}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ফোন নম্বর {isDueBill ? '(ডিউ আছে — ১০ ডিজিট আবশ্যক)' : '(ঐচ্ছিক, ১০ ডিজিট)'}
            </label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              required={isDueBill}
              placeholder="যেমন: 9830012345"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                isDueBill
                  ? 'border-amber-500 bg-amber-50/40 focus:border-amber-600'
                  : 'border-slate-300 focus:border-blue-600'
              }`}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              পেমেন্ট মাধ্যম
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value);
                if (e.target.value === 'due') setSellOnDue(true);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="due">Due (বাকি)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              জমা দেওয়া টাকা (₹) — খালি রাখলে পুরো বিল (₹{totalAmount})
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder={`${totalAmount}`}
                value={paidInput}
                onChange={(e) => setPaidInput(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
              <div className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-bold text-emerald-800">
                ছাড় (Discount): ₹{discountAmount}
              </div>
            </div>

            <label className="flex items-center gap-2 pt-0.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={sellOnDue}
                onChange={(e) => {
                  setSellOnDue(e.target.checked);
                  if (!e.target.checked && paymentMethod === 'due') {
                    setPaymentMethod('cash');
                  }
                }}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              বাকিতে বিক্রি (Due হিসেবে রাখুন)
            </label>
          </div>
        </div>

        {isBelowMinPrice && !adminPinApproved && (
          <div className="mt-3 space-y-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
            <p className="font-bold">
              ⚠️ এই মূল্যে বিক্রি করা সম্ভব নয়! অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে। (কাস্টমার বাকি রাখলে নিচের &apos;বাকিতে বিক্রি&apos; বক্সে টিক দিন অথবা অ্যাডমিন পিন ব্যবহার করুন)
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
          <div className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
            ✅ Admin PIN দিয়ে এই দামের অনুমোদন দেওয়া হয়েছে।
          </div>
        )}

        {isDueBill && checkingDue && (
          <p className="mt-3 text-xs text-slate-500">পুরনো ডিউ যাচাই হচ্ছে...</p>
        )}

        {isDueBill && customerDueAlert && (
          <div className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <p className="font-bold text-rose-800">
              সতর্কতা!{' '}
              {customerDueAlert.customers?.length
                ? customerDueAlert.customers
                    .map((c) => (c.phone ? `${c.name} (${c.phone})` : c.name))
                    .join(', ')
                : 'এই কাস্টমারের'}{' '}
              — আগে থেকেই ₹{customerDueAlert.total} ডিউ আছে ({customerDueAlert.billsCount}টি বিল) — আবার ডিউ দিচ্ছেন!
            </p>
            {customerDueAlert.customers?.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {customerDueAlert.customers.map((c, idx) => (
                  <button
                    key={`${c.name}-${c.phone}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (c.name && c.name !== 'নাম নেই') setCustomerName(c.name);
                      if (c.phone) setCustomerPhone(c.phone);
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

        <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex justify-between text-slate-700">
            <span>মোট বিল:</span>
            <span className="font-bold text-slate-900">₹{totalAmount}</span>
          </div>
          <div className="mt-1 flex justify-between text-slate-700">
            <span>জমা:</span>
            <span className="font-semibold text-emerald-700">₹{effectivePaid}</span>
          </div>
          <div className="mt-1 flex justify-between text-slate-700">
            <span>ছাড় (Discount):</span>
            <span className="font-semibold text-blue-700">₹{discountAmount}</span>
          </div>
          <div className="mt-1 flex justify-between border-t border-slate-200 pt-1.5 text-slate-800">
            <span>বাকি (Due):</span>
            <span className="font-bold text-rose-700">₹{dueAmount}</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || cart.length === 0 || (isBelowMinPrice && !adminPinApproved)}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50 simple-btn-primary"
        >
          <Receipt className="h-4 w-4" />
          {submitting ? 'বিল সেভ হচ্ছে...' : `বিল সম্পন্ন করুন (₹${effectivePaid})`}
        </button>
      </form>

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
    </div>
  );
}
```[cite: 3]
