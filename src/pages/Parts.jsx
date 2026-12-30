import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { isStrictlyOwner } from '../utils/ownerDeleteGuard';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import { BarcodePdfModal } from '../components/BarcodePdfModal';
import { AppShell } from '../components/layout/AppShell';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import {
  ArrowUpDown,
  BookmarkPlus,
  Calculator,
  Camera,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileDown,
  Flame,
  Minus,
  PackageCheck,
  PackagePlus,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  X,
  XCircle,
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
  min_retail_price: '',
  min_mechanic_price: '',
  stock_qty: '',
  min_stock: '2',
};

function buildPartsPayload(raw, existingPart = null) {
  const partName = toTitleCase(raw.name || raw.part_name || '');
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

  const costVal = Math.max(0, Math.round(Number(raw.cost_price ?? raw.purchase_price ?? 0)));
  const retailVal = Math.max(0, Math.round(Number(raw.retail_price ?? raw.retail_mrp ?? 0)));
  const mechanicRaw = raw.mechanic_price ?? raw.mechanic_rate;
  const mechanicVal =
    mechanicRaw === '' || mechanicRaw === undefined || mechanicRaw === null
      ? retailVal
      : Math.max(0, Math.round(Number(mechanicRaw)));

  const minRetailRaw = raw.min_retail_price;
  const minRetailVal =
    minRetailRaw === '' || minRetailRaw === undefined || minRetailRaw === null
      ? retailVal
      : Math.max(0, Math.round(Number(minRetailRaw)));

  const minMechRaw = raw.min_mechanic_price;
  const minMechVal =
    minMechRaw === '' || minMechRaw === undefined || minMechRaw === null
      ? mechanicVal
      : Math.max(0, Math.round(Number(minMechRaw)));

  const stockVal = Math.max(0, Number(raw.stock_qty ?? raw.current_stock ?? 0));
  const minVal = Math.max(0, Number(raw.min_stock ?? raw.min_stock_alert ?? 2));

  const statusVal =
    raw.restock_status ||
    (stockVal <= 0 ? 'out_of_stock' : stockVal <= minVal ? 'low_stock' : 'in_stock');

  return {
    name: partName,
    part_name: partName,
    sku: cleanSku,
    part_number: cleanPartNumber,
    barcode: cleanBarcode,
    bike_model: toTitleCase(raw.bike_model || '') || 'Universal',
    brand: toTitleCase(raw.brand || '') || 'Generic',
    rack_location: toTitleCase(raw.rack_location || '') || 'Main Rack',
    category: toTitleCase(raw.category || '') || 'Engine & Clutch',
    restock_status: statusVal,
    cost_price: costVal,
    purchase_price: costVal,
    retail_price: retailVal,
    retail_mrp: retailVal,
    mechanic_price: mechanicVal,
    mechanic_rate: mechanicVal,
    min_retail_price: minRetailVal,
    min_mechanic_price: minMechVal,
    stock_qty: stockVal,
    current_stock: stockVal,
    min_stock: minVal,
    min_stock_alert: minVal,
  };
}

export default function Parts() {
  const { profile } = useAuth();
  const canDeleteAsOwner = isStrictlyOwner(profile);
  const isStrictOwnerRole = String(profile?.role || '').trim().toLowerCase() === 'owner';

  const [parts, setParts] = useState([]);
  const [toOrderList, setToOrderList] = useState([]);
  const [toOrderQtyMap, setToOrderQtyMap] = useState({});
  const [pendingOrders, setPendingOrders] = useState([]);
  const [orderQtyMap, setOrderQtyMap] = useState({});
  const [receiveQtyMap, setReceiveQtyMap] = useState({});

  const [showToOrderSection, setShowToOrderSection] = useState(false);
  const [showPendingSection, setShowPendingSection] = useState(false);
  const [showDemandSection, setShowDemandSection] = useState(false);

  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [sortBy, setSortBy] = useState('recent');
  const [selectedModelFilter, setSelectedModelFilter] = useState('ALL');

  const [demandRequests, setDemandRequests] = useState([]);
  const [demandLogs, setDemandLogs] = useState([]);
  const [demandName, setDemandName] = useState('');
  const [demandModel, setDemandModel] = useState('');
  const [demandNote, setDemandNote] = useState('');
  const [demandRange, setDemandRange] = useState('all');
  const [demandSort, setDemandSort] = useState('most');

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

  const [calcOpen, setCalcOpen] = useState(false);
  const [calcTarget, setCalcTarget] = useState('add');
  const [calcMrp, setCalcMrp] = useState('');
  const [calcBuyPct, setCalcBuyPct] = useState('40');
  const [calcRetailPct, setCalcRetailPct] = useState('33');
  const [calcMechPct, setCalcMechPct] = useState('35');
  const [calcRetailGapPct, setCalcRetailGapPct] = useState('50');
  const [calcRetailMaxCap, setCalcRetailMaxCap] = useState('20');
  const [calcMechProfitPct, setCalcMechProfitPct] = useState('30');
  const [calcMechMaxCap, setCalcMechMaxCap] = useState('50');

  const [scanning, setScanning] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const scannerRef = useRef(null);
  const isMountedRef = useRef(true);
  const scanLockRef = useRef(false);
  const addFormRef = useRef(null);
  const scannerContainerId = 'parts-qr-scanner';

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
    loadInitialData();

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

  async function loadInitialData() {
    setLoading(true);
    setError('');

    const [partsRes, ordersRes, demandRes, logsRes] = await Promise.all([
      supabase.from('parts').select('*').order('created_at', { ascending: false }),
      supabase
        .from('stock_orders')
        .select('*, parts(name, part_name, bike_model, brand, stock_qty, current_stock, cost_price, purchase_price)')
        .in('status', ['wishlist', 'to_order', 'pending'])
        .order('created_at', { ascending: false }),
      supabase
        .from('customer_part_requests')
        .select('*')
        .order('last_requested_at', { ascending: false }),
      supabase
        .from('customer_part_request_logs')
        .select('id, request_id, requested_at')
        .order('requested_at', { ascending: false })
        .limit(2000),
    ]);

    if (partsRes.error) setError(partsRes.error.message);
    else setParts(partsRes.data || []);

    if (ordersRes.error) {
      setError((prev) => prev || ordersRes.error.message);
    } else if (ordersRes.data) {
      const wishlist = [];
      const pending = [];
      const initialRecMap = {};

      ordersRes.data.forEach((row) => {
        const partName = row.parts?.part_name || row.parts?.name || 'Unknown Part';
        const bikeModel = row.parts?.bike_model || 'Universal';
        const unitCost = Number(row.parts?.cost_price ?? row.parts?.purchase_price ?? 0);
        const isWishlistRow =
          row.status === 'wishlist' ||
          row.status === 'to_order' ||
          (row.status === 'pending' &&
            Number(row.ordered_qty || 0) <= 0 &&
            row.notes === 'wishlist');

        if (isWishlistRow) {
          wishlist.push({
            orderId: row.id,
            partId: row.part_id,
            name: partName,
            bikeModel,
            unitCost,
            createdAt: row.created_at,
          });
        } else if (row.status === 'pending') {
          const orderedQty = Number(row.ordered_qty || 0);
          const receivedQty = Number(row.received_qty || 0);
          const remainingQty = Math.max(0, orderedQty - receivedQty);
          pending.push({
            orderId: row.id,
            partId: row.part_id,
            name: partName,
            bikeModel,
            unitCost,
            orderedQty,
            receivedQty,
            remainingQty,
            createdAt: row.created_at,
          });
          initialRecMap[row.id] = String(remainingQty || orderedQty);
        }
      });

      setToOrderList(wishlist);
      setPendingOrders(pending);
      setReceiveQtyMap(initialRecMap);
    }

    if (!demandRes.error && demandRes.data) setDemandRequests(demandRes.data);
    if (!logsRes.error && logsRes.data) setDemandLogs(logsRes.data);
    setLoading(false);
  }

  async function startScanner() {
    if (scanning || startingCamera) return;
    setError('');
    setMessage('');

    if (!window.isSecureContext && location.hostname !== 'localhost') {
      setError('ক্যামেরা চালানোর জন্য HTTPS সংযোগ প্রয়োজন।');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('এই ব্রাউজারে ক্যামেরা সাপোর্ট নেই।');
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
      async (decodedText) => {
        if (scanLockRef.current) return;
        const cleaned = String(decodedText || '').trim();
        if (!cleaned) return;
        scanLockRef.current = true;
        setForm((prev) => ({
          ...prev,
          barcode: cleaned,
          sku: prev.sku || cleaned,
          part_number: prev.part_number || cleaned,
        }));
        setMessage(`বারকোড স্ক্যান হয়েছে: ${cleaned} — বক্সে বসে গেছে।`);
        await stopScanner();
      },
      (friendlyError) => {
        if (!isMountedRef.current) return;
        const msg = String(friendlyError || '');
        setError(
          /permission|notallowed/i.test(msg)
            ? 'ক্যামেরা পারমিশন দেওয়া নেই। ব্রাউজার/ফোনের Settings থেকে Camera Allow করুন।'
            : msg || 'ক্যামেরা চালু করা যায়নি।'
        );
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
  }

  const mrpNum = Math.max(0, Number(calcMrp) || 0);
  const buyPctNum = Math.min(100, Math.max(0, Number(calcBuyPct) || 0));
  const retailPctNum = Math.min(100, Math.max(0, Number(calcRetailPct) || 0));
  const mechPctNum = Math.min(100, Math.max(0, Number(calcMechPct) || 0));
  const retailGapPctNum = Math.min(100, Math.max(0, Number(calcRetailGapPct) || 0));
  const retailMaxCapNum = Math.max(0, Number(calcRetailMaxCap) || 0);
  const mechProfitPctNum = Math.min(100, Math.max(0, Number(calcMechProfitPct) || 0));
  const mechMaxCapNum = Math.max(0, Number(calcMechMaxCap) || 0);

  const calcCost = Math.round(mrpNum * (1 - buyPctNum / 100));
  const calcRetail = Math.round(mrpNum * (1 - retailPctNum / 100));
  const calcMech = Math.round(mrpNum * (1 - mechPctNum / 100));

  const retailGap = calcRetail - calcMech;
  const retailBase = retailGap > 0 ? retailGap : Math.max(0, calcRetail - calcCost);
  const roundedRetailGapDisc = Math.round((retailBase * retailGapPctNum) / 100);
  const finalRetailDisc = Math.min(roundedRetailGapDisc, retailMaxCapNum);
  const calcMinRetail = Math.max(0, Math.round(calcRetail - finalRetailDisc));

  const mechProfit = Math.max(0, calcMech - calcCost);
  const roundedMechDisc = Math.round((mechProfit * mechProfitPctNum) / 100);
  const finalMechDisc = Math.min(roundedMechDisc, mechMaxCapNum);
  const calcMinMech = Math.max(0, Math.round(calcMech - finalMechDisc));

  const calcMinRetailMargin = Math.round(calcMinRetail - calcCost);
  const calcMinMechMargin = Math.round(calcMinMech - calcCost);

  function applySingleCalcValue(field, val) {
    const rounded = String(Math.round(Number(val) || 0));
    if (calcTarget === 'edit') {
      setEditForm((prev) => ({ ...prev, [field]: rounded }));
    } else {
      setForm((prev) => ({ ...prev, [field]: rounded }));
    }
  }

  function applyAllCalcValues() {
    const patch = {
      cost_price: String(calcCost),
      retail_price: String(calcRetail),
      mechanic_price: String(calcMech),
      min_retail_price: String(calcMinRetail),
      min_mechanic_price: String(calcMinMech),
    };
    if (calcTarget === 'edit') {
      setEditForm((prev) => ({ ...prev, ...patch }));
    } else {
      setForm((prev) => ({ ...prev, ...patch }));
    }
    setCalcOpen(false);
  }

  async function handleAddPart(e) {
    e.preventDefault();
    setMessage('');
    setError('');
    const partName = toTitleCase(form.name);
    if (!partName) {
      setError('পার্টসের নাম লিখতে হবে।');
      return;
    }

    setSaving(true);
    const payload = buildPartsPayload({ ...form, name: partName });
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
      setMessage('নতুন পার্টস ও বারকোড ক্লাউডে সেভ হয়েছে।');
      await logActivity('ADD_PART', `Added part ${partName}`);
    }
    setSaving(false);
  }

  function startEditingPart(part) {
    if (!isStrictOwnerRole) return;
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
        part.mechanic_price ?? part.mechanic_rate ?? part.retail_price ?? part.retail_mrp ?? 0
      ),
      min_retail_price: String(
        part.min_retail_price ?? part.retail_price ?? part.retail_mrp ?? 0
      ),
      min_mechanic_price: String(
        part.min_mechanic_price ??
          part.mechanic_price ??
          part.mechanic_rate ??
          part.retail_price ??
          0
      ),
      stock_qty: String(part.stock_qty ?? part.current_stock ?? 0),
      min_stock: String(part.min_stock ?? part.min_stock_alert ?? 2),
    });
  }

  async function handleSaveEditPart(part) {
    if (!isStrictOwnerRole) return;
    const partName = toTitleCase(editForm.name);
    if (!partName) {
      setError('পার্টসের নাম ফাঁকা রাখা যাবে না।');
      return;
    }

    setUpdatingId(part.id);
    setError('');
    setMessage('');
    const payload = buildPartsPayload({ ...editForm, name: partName }, part);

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
    if (!isStrictOwnerRole) return;
    const currentQty = Number(part.stock_qty ?? part.current_stock ?? 0);
    const nextQty = Math.max(0, currentQty + delta);
    const minVal = Number(part.min_stock ?? part.min_stock_alert ?? 2);
    const nextStatus =
      nextQty <= 0 ? 'out_of_stock' : nextQty <= minVal ? 'low_stock' : 'in_stock';

    const { error: updateError } = await supabase
      .from('parts')
      .update({ stock_qty: nextQty, current_stock: nextQty, restock_status: nextStatus })
      .eq('id', part.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setParts((prev) =>
      prev.map((p) =>
        p.id === part.id
          ? { ...p, stock_qty: nextQty, current_stock: nextQty, restock_status: nextStatus }
          : p
      )
    );
    await logActivity('ADJUST_STOCK', `${part.name || part.part_name || 'Part'}: ${currentQty} -> ${nextQty}`);
  }

  async function handleAddToOrderList(part) {
    setError('');
    setMessage('');
    if (toOrderList.some((x) => x.partId === part.id)) {
      setMessage(`"${part.displayName}" আগেই অর্ডার লিস্টে রাখা আছে।`);
      return;
    }

    let res = await supabase
      .from('stock_orders')
      .insert([{ part_id: part.id, ordered_qty: 0, received_qty: 0, status: 'wishlist', notes: 'wishlist' }])
      .select()
      .single();

    if (res.error && String(res.error.message).includes('stock_orders_status_check')) {
      res = await supabase
        .from('stock_orders')
        .insert([{ part_id: part.id, ordered_qty: 0, received_qty: 0, status: 'pending', notes: 'wishlist' }])
        .select()
        .single();
    }

    if (res.error) {
      setError(res.error.message);
      return;
    }

    const unitCost = Number(part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0);
    setToOrderList((prev) => [
      { orderId: res.data.id, partId: part.id, name: part.displayName, bikeModel: part.displayModel, unitCost, createdAt: res.data.created_at },
      ...prev,
    ]);
    setMessage(`"${part.displayName}" অর্ডার দিতে হবে লিস্টে যোগ হয়েছে।`);
  }

  async function handleRemoveFromToOrderList(item) {
    const { error: delErr } = await supabase.from('stock_orders').delete().eq('id', item.orderId);
    if (delErr) return setError(delErr.message);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
  }

  async function handleMoveWishlistToOrder(item) {
    const qty = Number(toOrderQtyMap[item.orderId] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('কত পিস অর্ডার করবে তার সংখ্যা বসাও।');
      return;
    }
    const { error: updErr } = await supabase
      .from('stock_orders')
      .update({ ordered_qty: qty, received_qty: 0, status: 'pending', notes: null, created_at: new Date().toISOString() })
      .eq('id', item.orderId);
    if (updErr) return setError(updErr.message);

    const unitCost = Number(liveCostByPartId[item.partId] ?? item.unitCost ?? 0);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
    setToOrderQtyMap((prev) => ({ ...prev, [item.orderId]: '' }));
    setPendingOrders((prev) => [
      { orderId: item.orderId, partId: item.partId, name: item.name, bikeModel: item.bikeModel, unitCost, orderedQty: qty, receivedQty: 0, remainingQty: qty, createdAt: new Date().toISOString() },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [item.orderId]: String(qty) }));
    setMessage(`${item.name} — ${qty} পিস অর্ডার লিস্টে চলে গেছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} pcs of ${item.name}`);
  }

  async function handlePlaceOrder(part) {
    const qty = Number(orderQtyMap[part.id] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('অর্ডারের সংখ্যা (১ বা তার বেশি) বসাও।');
      return;
    }
    const { data, error: orderErr } = await supabase
      .from('stock_orders')
      .insert([{ part_id: part.id, ordered_qty: qty, received_qty: 0, status: 'pending' }])
      .select()
      .single();
    if (orderErr) return setError(orderErr.message);

    const partLabel = part.name || part.part_name || 'Part';
    const unitCost = Number(part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0);
    setPendingOrders((prev) => [
      { orderId: data.id, partId: part.id, name: partLabel, bikeModel: part.bike_model || 'Universal', unitCost, orderedQty: qty, receivedQty: 0, remainingQty: qty, createdAt: data.created_at },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [data.id]: String(qty) }));
    setOrderQtyMap((prev) => ({ ...prev, [part.id]: '' }));
    setMessage(`${partLabel} — ${qty} পিস অর্ডার ডাটাবেসে সেভ হয়েছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} pcs of ${partLabel}`);
  }

  async function handleConfirmReceived(orderItem) {
    const arrivedNow = Number(receiveQtyMap[orderItem.orderId] ?? 0);
    if (!Number.isFinite(arrivedNow) || arrivedNow <= 0) {
      setError('কত পিস মাল এসেছে তা গুনতি করে বসাও।');
      return;
    }
    const currentPart = parts.find((p) => p.id === orderItem.partId);
    if (!currentPart) return setError('পার্টসটি খুঁজে পাওয়া যায়নি।');

    const currentQty = Number(currentPart.stock_qty ?? currentPart.current_stock ?? 0);
    const nextStock = currentQty + arrivedNow;
    const minVal = Number(currentPart.min_stock ?? currentPart.min_stock_alert ?? 2);
    const nextStatus = nextStock <= 0 ? 'out_of_stock' : nextStock <= minVal ? 'low_stock' : 'in_stock';
    const totalReceived = Number(orderItem.receivedQty || 0) + arrivedNow;
    const remaining = Math.max(0, Number(orderItem.orderedQty || 0) - totalReceived);
    const isFullyDone = remaining === 0;

    try {
      const { error: stockErr } = await supabase
        .from('parts')
        .update({ stock_qty: nextStock, current_stock: nextStock, restock_status: nextStatus })
        .eq('id', currentPart.id);
      if (stockErr) throw stockErr;

      const { error: orderUpdateErr } = await supabase
        .from('stock_orders')
        .update({ status: isFullyDone ? 'received' : 'pending', received_qty: totalReceived, received_at: new Date().toISOString() })
        .eq('id', orderItem.orderId);
      if (orderUpdateErr) throw orderUpdateErr;
    } catch (err) {
      setError(err?.message || 'রিসিভ কনফার্ম করা যায়নি।');
      return;
    }

    const partLabel = currentPart.name || currentPart.part_name || 'Part';
    setParts((prev) =>
      prev.map((p) => (p.id === currentPart.id ? { ...p, stock_qty: nextStock, current_stock: nextStock, restock_status: nextStatus } : p))
    );
    if (isFullyDone) {
      setPendingOrders((prev) => prev.filter((item) => item.orderId !== orderItem.orderId));
      setMessage(`${partLabel} — ${arrivedNow} পিস স্টকে যোগ হয়েছে (মোট স্টক: ${nextStock})।`);
    } else {
      setPendingOrders((prev) =>
        prev.map((item) => (item.orderId === orderItem.orderId ? { ...item, receivedQty: totalReceived, remainingQty: remaining } : item))
      );
      setReceiveQtyMap((prev) => ({ ...prev, [orderItem.orderId]: String(remaining) }));
      setMessage(`${partLabel} — ${arrivedNow} পিস স্টকে যোগ হয়েছে। এখনো ${remaining} পিস বাকি।`);
    }
    await logActivity('RECEIVE_STOCK', `Received ${arrivedNow} pcs of ${partLabel} -> stock ${nextStock}`);
  }

  async function handleCancelOrderRow(orderItem) {
    if (!window.confirm(`"${orderItem.name}"-এর বাকি অর্ডার ক্যানসেল করবেন?`)) return;
    const { error: cancelErr } = await supabase.from('stock_orders').update({ status: 'cancelled' }).eq('id', orderItem.orderId);
    if (cancelErr) return setError(cancelErr.message);
    setPendingOrders((prev) => prev.filter((item) => item.orderId !== orderItem.orderId));
  }

  async function handleAddDemandRequest(e) {
    e.preventDefault();
    const cleanName = toTitleCase(demandName);
    if (!cleanName) return setError('যে পার্টসটি কাস্টমার চেয়েছে তার নাম লিখো।');
    const existing = demandRequests.find((r) => r.part_name.trim().toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      await handleIncrementDemand(existing);
      setDemandName('');
      setDemandModel('');
      setDemandNote('');
      return;
    }
    const nowIso = new Date().toISOString();
    const { data, error: insErr } = await supabase
      .from('customer_part_requests')
      .insert([{ part_name: cleanName, bike_model: toTitleCase(demandModel) || 'Universal', notes: demandNote.trim() || null, request_count: 1, last_requested_at: nowIso }])
      .select()
      .single();
    if (insErr) return setError(insErr.message);
    const { data: logRow } = await supabase.from('customer_part_request_logs').insert([{ request_id: data.id, requested_at: nowIso }]).select().single();
    setDemandRequests((prev) => [data, ...prev]);
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
    setDemandName('');
    setDemandModel('');
    setDemandNote('');
  }

  async function handleIncrementDemand(reqItem) {
    const nowIso = new Date().toISOString();
    const nextCount = Number(reqItem.request_count || 0) + 1;
    const { error: updErr } = await supabase.from('customer_part_requests').update({ request_count: nextCount, last_requested_at: nowIso }).eq('id', reqItem.id);
    if (updErr) return setError(updErr.message);
    const { data: logRow } = await supabase.from('customer_part_request_logs').insert([{ request_id: reqItem.id, requested_at: nowIso }]).select().single();
    setDemandRequests((prev) => prev.map((r) => (r.id === reqItem.id ? { ...r, request_count: nextCount, last_requested_at: nowIso } : r)));
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
  }

  function handleMoveDemandToInventoryForm(reqItem) {
    setForm((prev) => ({ ...prev, name: toTitleCase(reqItem.part_name), bike_model: toTitleCase(reqItem.bike_model) || 'Universal' }));
    addFormRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleDeleteDemand(reqItem) {
    const { error: delErr } = await supabase.from('customer_part_requests').delete().eq('id', reqItem.id);
    if (delErr) return setError(delErr.message);
    setDemandRequests((prev) => prev.filter((r) => r.id !== reqItem.id));
    setDemandLogs((prev) => prev.filter((l) => l.request_id !== reqItem.id));
  }

  function handleRequestDeletePart(part) {
    if (!canDeleteAsOwner) return setError('শুধুমাত্র Owner অ্যাকাউন্ট থেকেই ডিলিট করা যাবে।');
    setPartToDelete(part);
  }

  async function handleConfirmDeletePart() {
    if (!partToDelete || !canDeleteAsOwner) return;
    const target = partToDelete;
    const { error: deleteErr } = await supabase.from('parts').delete().eq('id', target.id);
    if (deleteErr) throw new Error(deleteErr.message);
    setParts((prev) => prev.filter((p) => p.id !== target.id));
    setPendingOrders((prev) => prev.filter((o) => o.partId !== target.id));
    setToOrderList((prev) => prev.filter((o) => o.partId !== target.id));
    if (editingId === target.id) setEditingId(null);
    setPartToDelete(null);
    await logActivity('DELETE_PART_BY_OWNER', `Owner deleted part ${target.name || target.part_name || 'Part'}`);
  }

  const normalizedParts = useMemo(
    () =>
      parts.map((p) => ({
        ...p,
        displayName: p.name || p.part_name || 'Unnamed Part',
        displayCode: p.barcode || p.sku || p.part_number || '',
        displayPartNumber: p.part_number || p.sku || '',
        displayModel: p.bike_model || 'Universal',
        displayBrand: p.brand || 'Generic',
        displayRack: p.rack_location || 'Main Rack',
        displayCategory: p.category || 'Engine & Clutch',
        displayStatus: p.restock_status || 'in_stock',
        displayCost: Number(p.cost_price ?? p.purchase_price ?? 0),
        displayRetail: Number(p.retail_price ?? p.retail_mrp ?? 0),
        displayMechanic: Number(p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? p.retail_mrp ?? 0),
        displayMinRetail: Number(p.min_retail_price ?? p.retail_price ?? p.retail_mrp ?? 0),
        displayMinMechanic: Number(p.min_mechanic_price ?? p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? 0),
        displayStock: Number(p.stock_qty ?? p.current_stock ?? 0),
        displayMin: Number(p.min_stock ?? p.min_stock_alert ?? 2),
      })),
    [parts]
  );

  const liveStockByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => { map[p.id] = p.displayStock; });
    return map;
  }, [normalizedParts]);

  const liveCostByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => { map[p.id] = p.displayCost; });
    return map;
  }, [normalizedParts]);

  const grandTotalRemainingCost = useMemo(
    () =>
      pendingOrders.reduce((sum, orderItem) => {
        const unitCost = Number(liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0);
        const remainingCost = Math.round(unitCost * Number(orderItem.remainingQty || 0));
        return sum + remainingCost;
      }, 0),
    [pendingOrders, liveCostByPartId]
  );

  const uniqueBikeModels = useMemo(() => {
    const map = new Map();
    normalizedParts.forEach((p) => {
      const raw = String(p.displayModel || '').trim();
      if (!raw) return;
      const key = raw.toLowerCase();
      if (!map.has(key)) map.set(key, toTitleCase(raw));
    });
    return ['ALL', ...Array.from(map.values()).sort((a, b) => a.localeCompare(b))];
  }, [normalizedParts]);

  const lowStockCount = normalizedParts.filter((p) => p.displayStock <= p.displayMin).length;

  const filteredParts = useMemo(() => {
    const list = normalizedParts.filter((p) => {
      const isLow = p.displayStock <= p.displayMin;
      if (onlyLowStock && !isLow) return false;
      if (selectedModelFilter !== 'ALL' && p.displayModel.toLowerCase() !== selectedModelFilter.toLowerCase()) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        String(p.displayName).toLowerCase().includes(q) ||
        String(p.displayCode).toLowerCase().includes(q) ||
        String(p.displayPartNumber).toLowerCase().includes(q) ||
        String(p.displayBrand).toLowerCase().includes(q) ||
        String(p.displayModel).toLowerCase().includes(q) ||
        String(p.displayRack).toLowerCase().includes(q) ||
        String(p.displayCategory).toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    if (sortBy === 'alpha') sorted.sort((a, b) => a.displayName.localeCompare(b.displayName));
    else if (sortBy === 'model') sorted.sort((a, b) => a.displayModel.localeCompare(b.displayModel) || a.displayName.localeCompare(b.displayName));
    else if (sortBy === 'category') sorted.sort((a, b) => a.displayCategory.localeCompare(b.displayCategory) || a.displayName.localeCompare(b.displayName));
    else if (sortBy === 'low_first') sorted.sort((a, b) => a.displayStock - a.displayStock);
    return sorted;
  }, [normalizedParts, onlyLowStock, selectedModelFilter, search, sortBy]);

  const filteredDemands = useMemo(() => {
    const now = Date.now();
    const rangeMsMap = { '7d': 7 * 86400000, '1m': 30 * 86400000, '1y': 365 * 86400000 };
    const cutoff = demandRange === 'all' ? 0 : now - (rangeMsMap[demandRange] || 0);
    const periodCountMap = {};
    if (demandRange !== 'all') {
      demandLogs.forEach((log) => {
        if (new Date(log.requested_at).getTime() >= cutoff) {
          periodCountMap[log.request_id] = (periodCountMap[log.request_id] || 0) + 1;
        }
      });
    }
    const enriched = demandRequests
      .map((req) => ({ ...req, displayCount: demandRange === 'all' ? Number(req.request_count || 1) : periodCountMap[req.id] || 0 }))
      .filter((req) => (demandRange === 'all' ? true : req.displayCount > 0));
    if (demandSort === 'most') enriched.sort((a, b) => b.displayCount - a.displayCount || new Date(b.last_requested_at) - new Date(a.last_requested_at));
    else enriched.sort((a, b) => new Date(b.last_requested_at) - new Date(a.last_requested_at));
    return enriched;
  }, [demandRequests, demandLogs, demandRange, demandSort]);

  return (
    <AppShell title="Parts Inventory">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">স্পেয়ার পার্টস, স্টক ও অর্ডার</h2>
            <p className="text-xs text-slate-500">
              মোট: {normalizedParts.length} | কম স্টক: <strong>{lowStockCount}</strong> | অর্ডার দিতে হবে: <strong>{toOrderList.length}</strong> | পেন্ডিং অর্ডার: <strong>{pendingOrders.length}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setShowToOrderSection((p) => !p)} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${showToOrderSection ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-indigo-200 bg-indigo-50 text-indigo-800'}`}>
              <ClipboardList className="h-4 w-4" /> অর্ডার দিতে হবে ({toOrderList.length})
            </button>
            <button type="button" onClick={() => setShowPendingSection((p) => !p)} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${showPendingSection ? 'border-amber-600 bg-amber-600 text-white' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <PackageCheck className="h-4 w-4" /> অর্ডার দেওয়া মাল ({pendingOrders.length})
            </button>
            <button type="button" onClick={() => setShowDemandSection((p) => !p)} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${showDemandSection ? 'border-purple-700 bg-purple-700 text-white' : 'border-purple-200 bg-purple-50 text-purple-800'}`}>
              <Flame className="h-4 w-4" /> কাস্টমার ডিমান্ড ({demandRequests.length})
            </button>
            <button type="button" onClick={() => setShowBarcodeModal(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700">
              <FileDown className="h-4 w-4" /> ছোট স্টিকার PDF
            </button>
          </div>
        </div>

        {message && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{message}</div>}
        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</div>}

        {showToOrderSection && (
          <div className="space-y-2.5 rounded-xl border border-indigo-300 bg-indigo-50/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                <ClipboardList className="h-4 w-4 text-indigo-700" />
                <span>অর্ডার দিতে হবে লিস্ট — লাইভ স্টক ({toOrderList.length})</span>
              </div>
              <button type="button" onClick={() => setShowToOrderSection(false)} className="rounded-lg p-1 text-slate-500 hover:bg-white"><X className="h-4 w-4" /></button>
            </div>
            {toOrderList.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">লিস্টে কোনো আইটেম নেই।</p>
            ) : (
              toOrderList.map((item) => {
                const liveStock = liveStockByPartId[item.partId] ?? 0;
                const unitCost = Number(liveCostByPartId[item.partId] ?? item.unitCost ?? 0);
                return (
                  <div key={item.orderId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-2.5">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{item.name}</p>
                      <p className="text-xs text-slate-600">মডেল: {item.bikeModel} • <strong className={liveStock <= 0 ? 'text-rose-600' : 'text-indigo-700'}>লাইভ স্টক: {liveStock} পিস</strong></p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input type="number" min="1" placeholder="কত পিস?" value={toOrderQtyMap[item.orderId] ?? ''} onChange={(e) => setToOrderQtyMap((prev) => ({ ...prev, [item.orderId]: e.target.value }))} className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold" />
                      <span className="rounded-md bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-800">মোট: ₹{Math.round(unitCost * Number(toOrderQtyMap[item.orderId] || 0))}</span>
                      <button type="button" onClick={() => handleMoveWishlistToOrder(item)} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white"><ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও</button>
                      <button type="button" onClick={() => handleRemoveFromToOrderList(item)} className="rounded-lg border border-slate-300 p-1.5 text-slate-500"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {showPendingSection && (
          <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-amber-950">
                <PackageCheck className="h-4 w-4 text-amber-700" />
                <span>অর্ডার দেওয়া মাল — এলে কনফার্ম করো ({pendingOrders.length})</span>
                <span className="rounded-md bg-amber-200/80 px-2 py-0.5 text-xs font-extrabold text-amber-950">সব মিলিয়ে বাকি দাম: ₹{Math.round(grandTotalRemainingCost)}</span>
              </div>
              <button type="button" onClick={() => setShowPendingSection(false)} className="rounded-lg p-1 text-slate-500 hover:bg-white"><X className="h-4 w-4" /></button>
            </div>
            {pendingOrders.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">কোনো পেন্ডিং অর্ডার নেই।</p>
            ) : (
              pendingOrders.map((orderItem) => {
                const unitCost = Number(liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0);
                const remainingCost = Math.round(unitCost * Number(orderItem.remainingQty || 0));
                const arrivingNowQty = Math.max(0, Number(receiveQtyMap[orderItem.orderId] ?? 0));
                const arrivingNowCost = Math.round(unitCost * arrivingNowQty);
                const afterArrivalRemainingCost = Math.max(0, remainingCost - arrivingNowCost);
                return (
                  <div key={orderItem.orderId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-2.5">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{orderItem.name}</p>
                      <p className="text-xs text-slate-600">
                        মোট অর্ডার: <strong>{orderItem.orderedQty}</strong> • আগে এসেছে: <strong>{orderItem.receivedQty}</strong> • <span className="font-bold text-amber-800">বাকি: {orderItem.remainingQty}</span> • বাকি দাম: ₹{remainingCost} (এখন আসছে: {arrivingNowQty} পিস = ₹{arrivingNowCost} | এরপর বাকি থাকবে: ₹{afterArrivalRemainingCost})
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input type="number" min="1" value={receiveQtyMap[orderItem.orderId] ?? orderItem.remainingQty} onChange={(e) => setReceiveQtyMap((prev) => ({ ...prev, [orderItem.orderId]: e.target.value }))} className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm font-bold" />
                      <button type="button" onClick={() => handleConfirmReceived(orderItem)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> মাল এসেছে</button>
                      <button type="button" onClick={() => handleCancelOrderRow(orderItem)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700"><XCircle className="h-3.5 w-3.5" /> Cancel</button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {showDemandSection && (
          <div className="space-y-3 rounded-xl border border-purple-200 bg-purple-50/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-purple-950">
                <Flame className="h-4 w-4 text-purple-700" />
                <span>দোকানে নেই এমন পার্টসের চাহিদা (Customer Demand)</span>
              </div>
              <button type="button" onClick={() => setShowDemandSection(false)} className="rounded-lg p-1 text-slate-500 hover:bg-white"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleAddDemandRequest} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input type="text" placeholder="যে পার্টস কাস্টমার চেয়েছে *" value={demandName} onChange={(e) => setDemandName(e.target.value)} onBlur={(e) => setDemandName(toTitleCase(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
              <input type="text" placeholder="বাইক মডেল" value={demandModel} onChange={(e) => setDemandModel(e.target.value)} onBlur={(e) => setDemandModel(toTitleCase(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
              <input type="text" placeholder="নোট (ঐচ্ছিক)" value={demandNote} onChange={(e) => setDemandNote(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
              <button type="submit" className="rounded-lg bg-purple-700 py-2 text-xs font-bold text-white">+ ডিমান্ড সেভ করো</button>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-1">
                {[{ id: '7d', label: '৭ দিন' }, { id: '1m', label: '১ মাস' }, { id: '1y', label: '১ বছর' }, { id: 'all', label: 'All Time' }].map((tab) => (
                  <button key={tab.id} type="button" onClick={() => setDemandRange(tab.id)} className={`rounded-lg px-2.5 py-1 font-bold ${demandRange === tab.id ? 'bg-purple-700 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{tab.label}</button>
                ))}
              </div>
              <select value={demandSort} onChange={(e) => setDemandSort(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700">
                <option value="most">সবচেয়ে বেশি চাহিদা আগে</option>
                <option value="newest">তারিখ অনুযায়ী নতুন আগে</option>
              </select>
            </div>
            {filteredDemands.length === 0 ? (
              <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">কোনো চাহিদা রেকর্ড নেই।</p>
            ) : (
              <div className="space-y-2">
                {filteredDemands.map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-white p-2.5 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">{req.part_name} <span className="ml-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-extrabold text-purple-800">{req.displayCount} বার</span></p>
                      <p className="text-slate-500">মডেল: {req.bike_model || 'Universal'}{req.notes ? ` • ${req.notes}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => handleIncrementDemand(req)} className="inline-flex items-center gap-0.5 rounded-lg bg-purple-600 px-2.5 py-1.5 font-bold text-white"><Plus className="h-3.5 w-3.5" /> ১ জন</button>
                      <button type="button" onClick={() => handleMoveDemandToInventoryForm(req)} className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-bold text-blue-700">Parts-এ যোগ করো</button>
                      <button type="button" onClick={() => handleDeleteDemand(req)} className="rounded-lg border border-rose-200 p-1.5 text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <form ref={addFormRef} onSubmit={handleAddPart} className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <PackagePlus className="h-4 w-4 text-blue-600" />
              <span>নতুন পার্টস যুক্ত করুন</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCalcTarget('add');
                setCalcOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
            >
              <Calculator className="h-4 w-4" /> MRP ক্যালকুলেটর
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input type="text" placeholder="পার্টসের নাম *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} onBlur={(e) => setForm((prev) => ({ ...prev, name: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex gap-1.5">
              <input type="text" placeholder="বারকোড স্ক্যান করুন বা লিখুন" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <button type="button" disabled={startingCamera} onClick={scanning ? stopScanner : startScanner} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-xs font-semibold text-slate-700">
                {scanning ? <><X className="h-4 w-4" /> বন্ধ</> : <><Camera className="h-4 w-4 text-blue-600" /> {startingCamera ? 'খুলছে...' : 'স্ক্যান'}</>}
              </button>
            </div>
          </div>

          {scanning && (
            <div className="overflow-hidden rounded-lg border border-blue-200 bg-slate-950 p-2">
              {startingCamera && <p className="py-2 text-center text-xs text-slate-300">বারকোড ক্যামেরা চালু হচ্ছে...</p>}
              <div id={scannerContainerId} className="min-h-[200px] w-full" />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input type="text" placeholder="পার্ট নম্বর / SKU" value={form.part_number} onChange={(e) => setForm({ ...form, part_number: e.target.value, sku: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="text" placeholder="বাইক মডেল" value={form.bike_model} onChange={(e) => setForm({ ...form, bike_model: e.target.value })} onBlur={(e) => setForm((prev) => ({ ...prev, bike_model: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="text" placeholder="ব্র্যান্ড" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} onBlur={(e) => setForm((prev) => ({ ...prev, brand: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="text" placeholder="র‍্যাক লোকেশন" value={form.rack_location} onChange={(e) => setForm({ ...form, rack_location: e.target.value })} onBlur={(e) => setForm((prev) => ({ ...prev, rack_location: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <select value={form.restock_status} onChange={(e) => setForm({ ...form, restock_status: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm">
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="ordered">Ordered</option>
            </select>
            <input type="number" step="1" placeholder="কেনা দাম" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="number" step="1" placeholder="Retail দাম" value={form.retail_price} onChange={(e) => setForm({ ...form, retail_price: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="number" step="1" placeholder="Mechanic দাম" value={form.mechanic_price} onChange={(e) => setForm({ ...form, mechanic_price: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="number" step="1" placeholder="সর্বনিম্ন Retail দাম" value={form.min_retail_price} onChange={(e) => setForm({ ...form, min_retail_price: e.target.value })} className="rounded-lg border border-blue-300 bg-blue-50/40 px-2.5 py-2 text-sm" />
            <input type="number" step="1" placeholder="সর্বনিম্ন Mechanic দাম" value={form.min_mechanic_price} onChange={(e) => setForm({ ...form, min_mechanic_price: e.target.value })} className="rounded-lg border border-emerald-300 bg-emerald-50/40 px-2.5 py-2 text-sm" />
            <input type="number" placeholder="স্টক সংখ্যা" value={form.stock_qty} onChange={(e) => setForm({ ...form, stock_qty: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
            <input type="number" placeholder="কম স্টক সীমা (min)" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm" />
          </div>

          <button type="submit" disabled={saving} className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50">
            {saving ? 'সেভ হচ্ছে...' : 'পার্টস সেভ করো'}
          </button>
        </form>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input type="text" placeholder="নাম, কোড, ব্র্যান্ড, মডেল বা র‍্যাক দিয়ে খুঁজুন..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm" />
            </div>
            <button type="button" onClick={() => setOnlyLowStock((p) => !p)} className={`rounded-xl border px-3 py-2 text-xs font-bold ${onlyLowStock ? 'border-amber-600 bg-amber-600 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>
              শুধু কম স্টক ({lowStockCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="bg-transparent font-semibold text-slate-700 focus:outline-none">
                <option value="recent">সাজান: নতুন আগে</option>
                <option value="alpha">A → Z</option>
                <option value="model">বাইক মডেল অনুযায়ী</option>
                <option value="category">ক্যাটাগরি পরপর</option>
                <option value="low_first">কম স্টক আগে</option>
              </select>
            </div>
            <select value={selectedModelFilter} onChange={(e) => setSelectedModelFilter(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700">
              <option value="ALL">সব বাইক মডেল</option>
              {uniqueBikeModels.filter((m) => m !== 'ALL').map((m) => <option key={m} value={m}>মডেল: {m}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-500">লোড হচ্ছে...</p>
        ) : filteredParts.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">কোনো পার্টস পাওয়া যায়নি।</p>
        ) : (
          <div className="space-y-2.5">
            {filteredParts.map((part) => {
              const isLow = part.displayStock <= part.displayMin;
              const isEditing = editingId === part.id;
              const inWishlist = toOrderList.some((x) => x.partId === part.id);
              return (
                <div key={part.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-bold text-slate-900">{part.displayName}</p>
                        {isLow && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Low Stock</span>}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">{part.displayStatus}</span>
                      </div>
                      <p className="text-xs text-slate-500">কোড: {part.displayCode} | মডেল: {part.displayModel} | ব্র্যান্ড: {part.displayBrand} | র‍্যাক: {part.displayRack}</p>
                      <p className="text-xs text-slate-500">
                        কেনা: ₹{part.displayCost} | Retail: ₹{part.displayRetail} (Min ₹{part.displayMinRetail}) | Mechanic: ₹{part.displayMechanic} (Min ₹{part.displayMinMechanic}) | min: {part.displayMin}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isStrictOwnerRole && (
                        <>
                          <button type="button" onClick={() => (isEditing ? setEditingId(null) : startEditingPart(part))} className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"><Edit3 className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => handleAdjustStock(part, -1)} className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"><Minus className="h-3.5 w-3.5" /></button>
                        </>
                      )}
                      <span className="min-w-[2rem] text-center text-sm font-bold">{part.displayStock}</span>
                      {isStrictOwnerRole && (
                        <button type="button" onClick={() => handleAdjustStock(part, 1)} className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"><Plus className="h-3.5 w-3.5" /></button>
                      )}
                      {canDeleteAsOwner && (
                        <button type="button" onClick={() => handleRequestDeletePart(part)} className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"><Trash2 className="h-3.5 w-3.5" /></button>
                      )}
                    </div>
                  </div>

                  {isStrictOwnerRole && isEditing && (
                    <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <input type="text" placeholder="নাম" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} onBlur={(e) => setEditForm((prev) => ({ ...prev, name: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                        <input type="text" placeholder="বাইক মডেল" value={editForm.bike_model} onChange={(e) => setEditForm({ ...editForm, bike_model: e.target.value })} onBlur={(e) => setEditForm((prev) => ({ ...prev, bike_model: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                        <input type="text" placeholder="ব্র্যান্ড" value={editForm.brand} onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })} onBlur={(e) => setEditForm((prev) => ({ ...prev, brand: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                        <input type="text" placeholder="র‍্যাক লোকেশন" value={editForm.rack_location} onChange={(e) => setEditForm({ ...editForm, rack_location: e.target.value })} onBlur={(e) => setEditForm((prev) => ({ ...prev, rack_location: toTitleCase(e.target.value) }))} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <select value={editForm.restock_status} onChange={(e) => setEditForm({ ...editForm, restock_status: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs">
                          <option value="in_stock">In Stock</option>
                          <option value="low_stock">Low Stock</option>
                          <option value="out_of_stock">Out of Stock</option>
                          <option value="ordered">Ordered</option>
                        </select>
                        <input type="number" step="1" placeholder="কেনা" value={editForm.cost_price} onChange={(e) => setEditForm({ ...editForm, cost_price: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" step="1" placeholder="Retail" value={editForm.retail_price} onChange={(e) => setEditForm({ ...editForm, retail_price: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" step="1" placeholder="Mechanic" value={editForm.mechanic_price} onChange={(e) => setEditForm({ ...editForm, mechanic_price: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" step="1" placeholder="Min Retail" value={editForm.min_retail_price} onChange={(e) => setEditForm({ ...editForm, min_retail_price: e.target.value })} className="rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" step="1" placeholder="Min Mechanic" value={editForm.min_mechanic_price} onChange={(e) => setEditForm({ ...editForm, min_mechanic_price: e.target.value })} className="rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" placeholder="স্টক" value={editForm.stock_qty} onChange={(e) => setEditForm({ ...editForm, stock_qty: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
                        <input type="number" placeholder="Min" value={editForm.min_stock} onChange={(e) => setEditForm({ ...editForm, min_stock: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" />
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => { setCalcTarget('edit'); setCalcOpen(true); }} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700"><Calculator className="h-3.5 w-3.5" /> ক্যালকুলেটর</button>
                        <button type="button" onClick={() => setEditingId(null)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">বাতিল</button>
                        <button type="button" disabled={updatingId === part.id} onClick={() => handleSaveEditPart(part)} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white"><Save className="h-3.5 w-3.5" /> {updatingId === part.id ? 'সেভ হচ্ছে...' : 'আপডেট সেভ করো'}</button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    <button type="button" onClick={() => handleAddToOrderList(part)} disabled={inWishlist} className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${inWishlist ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-slate-50 text-slate-700'}`}>
                      <BookmarkPlus className="h-3.5 w-3.5" /> {inWishlist ? 'অর্ডার লিস্টে আছে' : 'অর্ডার দিতে হবে'}
                    </button>
                    <div className="flex items-center gap-2">
                      <input type="number" min="1" placeholder="অর্ডার পিস" value={orderQtyMap[part.id] ?? ''} onChange={(e) => setOrderQtyMap((prev) => ({ ...prev, [part.id]: e.target.value }))} className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold" />
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-800">খরচ: ₹{Math.round(part.displayCost * Number(orderQtyMap[part.id] || 0))}</span>
                      <button type="button" onClick={() => handlePlaceOrder(part)} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"><ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showBarcodeModal && <BarcodePdfModal parts={normalizedParts} onClose={() => setShowBarcodeModal(false)} />}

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
            <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-900">MRP ডিসকাউন্ট ক্যালকুলেটর</h3>
                </div>
                <button type="button" onClick={() => setCalcOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
              </div>

              <div className="space-y-3 text-sm">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">MRP (গায়ে লেখা দাম ₹)</label>
                  <input type="number" min="0" step="1" autoFocus placeholder="যেমন: 1000" value={calcMrp} onChange={(e) => setCalcMrp(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold focus:border-blue-600 focus:outline-none" />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">কেনা ছাড় (%)</label>
                    <input type="number" min="0" max="100" value={calcBuyPct} onChange={(e) => setCalcBuyPct(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Retail ছাড় (%)</label>
                    <input type="number" min="0" max="100" value={calcRetailPct} onChange={(e) => setCalcRetailPct(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Mechanic ছাড় (%)</label>
                    <input type="number" min="0" max="100" value={calcMechPct} onChange={(e) => setCalcMechPct(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Retail গ্যাপ ছাড় (%)</label>
                    <input type="number" min="0" max="100" value={calcRetailGapPct} onChange={(e) => setCalcRetailGapPct(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Retail সর্বোচ্চ টাকা সীমা (₹)</label>
                    <input type="number" min="0" value={calcRetailMaxCap} onChange={(e) => setCalcRetailMaxCap(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Mechanic লাভ ছাড় (%)</label>
                    <input type="number" min="0" max="100" value={calcMechProfitPct} onChange={(e) => setCalcMechProfitPct(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Mechanic সর্বোচ্চ টাকা সীমা (₹)</label>
                    <input type="number" min="0" value={calcMechMaxCap} onChange={(e) => setCalcMechMaxCap(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">কেনা দাম</p>
                    <p className="text-sm font-extrabold text-slate-900">₹{calcCost}</p>
                    <button type="button" onClick={() => applySingleCalcValue('cost_price', calcCost)} className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100">বসান (Apply)</button>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Retail দাম</p>
                    <p className="text-sm font-extrabold text-blue-700">₹{calcRetail}</p>
                    <button type="button" onClick={() => applySingleCalcValue('retail_price', calcRetail)} className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50">বসান (Apply)</button>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Mechanic দাম</p>
                    <p className="text-sm font-extrabold text-emerald-700">₹{calcMech}</p>
                    <button type="button" onClick={() => applySingleCalcValue('mechanic_price', calcMech)} className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50">বসান (Apply)</button>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      সর্বনিম্ন Retail দাম: ₹{calcMinRetail}{' '}
                      <span className="font-normal text-slate-600">
                        (সর্বনিম্ন লাভ: ₹{calcMinRetailMargin})
                      </span>
                    </span>
                    <button type="button" onClick={() => applySingleCalcValue('min_retail_price', calcMinRetail)} className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100">বসান (Apply)</button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      সর্বনিম্ন Mechanic দাম: ₹{calcMinMech}{' '}
                      <span className="font-normal text-slate-600">
                        (সর্বনিম্ন লাভ: ₹{calcMinMechMargin})
                      </span>
                    </span>
                    <button type="button" onClick={() => applySingleCalcValue('min_mechanic_price', calcMinMech)} className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100">বসান (Apply)</button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={() => setCalcOpen(false)} className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">বন্ধ করুন</button>
                  <button type="button" onClick={applyAllCalcValues} className="flex-1 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-700">সব দাম বসান (Apply All)</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
```[cite: 8]

---

### 3. `src/pages/PosBilling.jsx` (সম্পূর্ণ)

```jsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { startSafeScanner, stopSafeScanner } from '../utils/cameraScanner';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import {
  Camera,
  CheckCircle2,
  Contact,
  FileText,
  Image as ImageIcon,
  MessageCircle,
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
import {
  buildBillTextMessage,
  createBrandedBillImageBlob,
  createBrandedBillPdfBlob,
  openWhatsAppText,
  shareFileOrFallback,
} from '../services/whatsappShareService';

function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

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
  const [sharingType, setSharingType] = useState('');
  const [lastCreatedBill, setLastCreatedBill] = useState(null);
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

  const handlePickFromContacts = async () => {
    setError('');
    setMessage('');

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
            setError(
              `"${item.part.part_name || 'Part'}"-এর স্টক ${maxStock} পিসের বেশি নয়।`
            );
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
          setError(
            `"${item.part.part_name || 'Part'}"-এর স্টক ${maxStock} পিসের বেশি নয়।`
          );
          return {
            ...item,
            qty: maxStock,
            lineTotal: item.unitPrice * maxStock,
          };
        }
        return { ...item, qty: parsed, lineTotal: item.unitPrice * parsed };
      })
    );
  };

  const removeFromCart = (partId) => {
    setCart((prev) => prev.filter((item) => item.part.id !== partId));
  };

  const totalAmount = cart.reduce(
    (sum, item) => sum + Number(item.lineTotal || 0),
    0
  );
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
  const diffAmount = Math.max(
    0,
    Number((totalAmount - effectivePaid).toFixed(2))
  );
  const discountAmount = isDueBill ? 0 : diffAmount;
  const dueAmount = isDueBill ? diffAmount : 0;
  const isBelowMinPrice =
    !isDueBill &&
    cart.length > 0 &&
    paidInput !== '' &&
    effectivePaid < totalMinAllowed;

  const fetchOldDueInfo = async (nameValue, phoneValue) => {
    const cleanName = toTitleCase(nameValue || '');
    const cleanPhone = String(phoneValue || '')
      .replace(/\D/g, '')
      .slice(0, 10);
    if (!cleanPhone && cleanName.length < 2) return null;

    let query = supabase
      .from('bills')
      .select('id, bill_number, customer_name, customer_phone, due_amount')
      .gt('due_amount', 0);

    if (cleanPhone) query = query.eq('customer_phone', cleanPhone);
    else query = query.ilike('customer_name', `%${cleanName}%`);

    const { data, error: dueErr } = await query;
    if (dueErr || !data || data.length === 0) return null;

    const oldDueTotal = data.reduce(
      (sum, b) => sum + Number(b.due_amount || 0),
      0
    );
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
  };

  useEffect(() => {
    if (!isDueBill) {
      setCustomerDueAlert(null);
      setCheckingDue(false);
      return;
    }
    const cleanName = toTitleCase(customerName);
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
        'এই মূল্যে বিক্রি করা সম্ভব নয়! অনুমোদিত সীমার চেয়ে বেশি ছাড় দেওয়া হচ্ছে।'
      );
      return;
    }

    const normalizedCart = cart.map((item) => {
      const qtyNum = Math.max(1, parseInt(item.qty, 10) || 1);
      const maxStock = Number(item.part.current_stock ?? item.part.stock_qty ?? 0);
      const safeQty = maxStock > 0 ? Math.min(qtyNum, maxStock) : qtyNum;
      return {
        ...item,
        qty: safeQty,
        lineTotal: Number(item.unitPrice || 0) * safeQty,
      };
    });

    const finalTotal = normalizedCart.reduce(
      (sum, item) => sum + Number(item.lineTotal || 0),
      0
    );
    const finalPaid =
      paidInput !== ''
        ? Math.max(0, Number(paidInput) || 0)
        : isDueBill
          ? 0
          : finalTotal;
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
        sku:
          item.part.sku ||
          item.part.part_number ||
          item.part.barcode ||
          String(item.part.id),
        qty: item.qty,
        unit_price: item.unitPrice,
        line_total: item.lineTotal,
      }));

      const { error: itemsError } = await supabase
        .from('bill_items')
        .insert(itemsPayload);
      if (itemsError) throw itemsError;

      for (const item of normalizedCart) {
        const { error: stockErr } = await supabase.rpc('deduct_part_stock', {
          p_part_id: item.part.id,
          p_qty: item.qty,
        });
        if (stockErr) throw stockErr;
      }

      const activeMethod = (isDueBill ? 'DUE' : paymentMethod).toUpperCase();
      await logActivity('CREATE_BILL', {
        entityType: 'bills',
        entityId: billRow.id,
        description: `Bill ${billNumber} (${customerType.toUpperCase()}, ${activeMethod}) Total: ₹${finalTotal}, Discount: ₹${finalDiscount}, Due: ₹${finalDue}${
          adminPinApproved ? ' [ADMIN PIN APPROVED]' : ''
        }`,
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
      buildBillTextMessage(lastCreatedBill)
    );
  };

  const handleShareBillPdf = async () => {
    if (!lastCreatedBill) return;
    setSharingType('pdf');
    try {
      const msg = buildBillTextMessage(lastCreatedBill);
      const pdfBlob = createBrandedBillPdfBlob(lastCreatedBill);
      await shareFileOrFallback({
        phone: lastCreatedBill.customerPhone,
        textMessage: msg,
        blob: pdfBlob,
        fileName: `${lastCreatedBill.billNumber || 'bill'}.pdf`,
        mimeType: 'application/pdf',
      });
    } finally {
      setSharingType('');
    }
  };

  const handleShareBillImage = async () => {
    if (!lastCreatedBill) return;
    setSharingType('image');
    try {
      const msg = buildBillTextMessage(lastCreatedBill);
      const imgBlob = await createBrandedBillImageBlob(lastCreatedBill);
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
      });
    } finally {
      setSharingType('');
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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-7">
        {message && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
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
                  {lastCreatedBill.totalAmount} • বাকি: ₹{lastCreatedBill.dueAmount}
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
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">
            পার্টস নির্বাচন ({customerType === 'mechanic' ? 'Mechanic রেট' : 'Retail রেট'})
          </h2>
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
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="পার্টসের নাম, নম্বর বা বারকোড খুঁজুন..."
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

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          {loadingParts ? (
            <p className="py-8 text-center text-sm text-slate-500">
              পার্টস লোড হচ্ছে...
            </p>
          ) : filteredParts.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              কোনো পার্টস পাওয়া যায়নি।
            </p>
          ) : (
            <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
              {filteredParts.map((part) => {
                const rate = getUnitPrice(part, customerType);
                const stock = Number(part.current_stock ?? part.stock_qty ?? 0);
                const outOfStock = stock <= 0;
                return (
                  <div
                    key={part.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-slate-900">
                          {part.part_name}
                        </span>
                        {part.rack_location && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                            {part.rack_location}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Part No: {part.part_number || part.sku || '-'} • Stock: {stock}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-slate-900">
                        ₹{rate}
                      </span>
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
      </div>

      <form
        onSubmit={handleCheckout}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">
              কার্ট ও বিলিং ({cart.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={handlePickFromContacts}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Contact className="h-3.5 w-3.5" />
            কন্টাক্ট থেকে বাছুন
          </button>
        </div>

        {cart.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
            কার্ট খালি। ওপরে পার্টস থেকে যোগ চাপুন।
          </p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {cart.map((item) => (
              <div
                key={item.part.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-900">
                      {item.part.part_name}
                    </span>
                    {item.part.rack_location && (
                      <span className="rounded bg-slate-200/70 px-1 py-0.5 text-[10px] text-slate-700">
                        {item.part.rack_location}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    ₹{item.unitPrice} × {item.qty || 0} ={' '}
                    <strong className="text-slate-900">₹{item.lineTotal}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.part.id, -1)}
                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max={Math.max(
                      1,
                      Number(item.part.current_stock ?? item.part.stock_qty ?? 1)
                    )}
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
                    className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.part.id)}
                    className="ml-1 rounded p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ক্রেতা বা মিস্ত্রির নাম {isDueBill ? '(ডিউ আছে — দিন)' : '(ঐচ্ছিক)'}
            </label>
            <input
              type="text"
              placeholder="যেমন: Raju Garage"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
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
              ফোন নম্বর {isDueBill ? '(ডিউ আছে — ১০ ডিজিট আবশ্যক)' : '(ঐচ্ছিক, ১০ ডিজিট)'}
            </label>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              required={isDueBill}
              placeholder="যেমন: 9830012345"
              value={customerPhone}
              onChange={(e) =>
                setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
              }
              className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                isDueBill
                  ? 'border-amber-500 bg-amber-50/40 focus:border-amber-600'
                  : 'border-slate-300 focus:border-blue-600'
              }`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="due">Due (বাকি)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                জমা দেওয়া টাকা (₹) — খালি রাখলে ₹{totalAmount}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder={`${totalAmount}`}
                value={paidInput}
                onChange={(e) => setPaidInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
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

        {isDueBill && checkingDue && (
          <p className="text-xs text-slate-500">পুরনো ডিউ যাচাই হচ্ছে...</p>
        )}

        {isDueBill && customerDueAlert && (
          <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            <p className="font-semibold">
              সতর্কতা!{' '}
              {customerDueAlert.customers?.length
                ? customerDueAlert.customers
                    .map((c) => (c.phone ? `${c.name} (${c.phone})` : c.name))
                    .join(', ')
                : 'এই কাস্টমারের'}{' '}
              — আগে থেকেই ₹{customerDueAlert.total} ডিউ আছে (
              {customerDueAlert.billsCount}টি বিল) — আবার ডিউ দিচ্ছেন!
            </p>
            {customerDueAlert.customers?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {customerDueAlert.customers.map((c, idx) => (
                  <button
                    key={`${c.name}-${c.phone}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (c.name && c.name !== 'নাম নেই') setCustomerName(toTitleCase(c.name));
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
  );
}
```[cite: 8]

---

### 4. `src/pages/CustomerCatalog.jsx` (সম্পূর্ণ — Amazon/Flipkart-এর মতো অর্ডার কার্টসহ)

```jsx
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../config/supabase';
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

const OWNER_NAME = 'চক্রবর্তী বাইক পার্টস';
const OWNER_PHONE_DISPLAY = '+91 9732773377';
const OWNER_PHONE_TEL = 'tel:+919732773377';
const OWNER_WHATSAPP = 'https://wa.me/919732773377';

export default function CustomerCatalog() {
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

  async function loadCatalog() {
    setLoading(true);
    const { data, error } = await supabase
      .from('public_parts_catalog')
      .select('*')
      .order('name', { ascending: true });

    if (!error && data) {
      setItems(data);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadCatalog();

    const channel = supabase
      .channel('catalog-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'parts' },
        () => loadCatalog()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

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

    setSubmittingOrder(true);
    try {
      const { data, error: insErr } = await supabase
        .from('customer_orders')
        .insert([
          {
            customer_name: cleanName,
            customer_phone: cleanPhone,
            notes: customerNote.trim() || null,
            items: orderCart,
            estimated_total: estimatedTotal,
            status: 'pending',
          },
        ])
        .select()
        .single();

      if (insErr) throw insErr;

      setOrderSuccess(
        `অর্ডার #${String(data.id).slice(0, 8)} জমা হয়েছে! দোকান থেকে কনফার্ম করা হবে।`
      );
      setOrderCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerNote('');
    } catch (err) {
      setOrderError(
        err?.message || 'অর্ডার জমা দেওয়া যায়নি। Supabase-এ customer_orders টেবিল আছে কি না যাচাই করুন।'
      );
    } finally {
      setSubmittingOrder(false);
    }
  }

  const whatsappInquiryUrl = `${OWNER_WHATSAPP}?text=${encodeURIComponent(
    `নমস্কার, আমি ক্যাটালগে এই পার্টসটি খুঁজে পাইনি: ${search || 'বাইক পার্টস'}। স্টকে আছে কি?`
  )}`;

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
                  {OWNER_NAME}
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
            <a
              href={OWNER_PHONE_TEL}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
            >
              <Phone className="h-4 w-4" />
              কল
            </a>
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
                চিন্তা নেই—{OWNER_NAME}-কে সরাসরি ফোন করুন বা WhatsApp-এ মেসেজ দিন, আমরা স্টক বা অর্ডার মিলিয়ে জানিয়ে দেব।
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <a
                  href={OWNER_PHONE_TEL}
                  className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300"
                >
                  <Phone className="h-4 w-4" />
                  কল করুন ({OWNER_PHONE_DISPLAY})
                </a>
                <a
                  href={whatsappInquiryUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp-এ জানুন
                </a>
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
                        <a
                          href={`${OWNER_WHATSAPP}?text=${encodeURIComponent(
                            `নমস্কার, "${item.name}" (${item.bike_model || ''}) কি এখন পাওয়া যাবে?`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-xl bg-white/10 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                        >
                          WhatsApp
                        </a>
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
              {OWNER_NAME} • {OWNER_PHONE_DISPLAY}
            </p>
          </div>
          <div className="flex gap-2">
            <a
              href={OWNER_PHONE_TEL}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950"
            >
              <Phone className="h-4 w-4" /> ফোন করুন
            </a>
            <a
              href={OWNER_WHATSAPP}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950"
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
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
                    placeholder="যেমন: Raju Garage"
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
                    placeholder="যেমন: 9830012345"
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
```[cite: 7]

### Supabase-এ `customer_orders` চালুর ছোট SQL
ক্যাটালগ থেকে অর্ডার সেভ হতে Supabase SQL Editor-এ এটা একবার চালিয়ে নিও (পরের ধাপে `PosBilling.jsx` থেকে এই টেবিলের পেন্ডিং অর্ডার লোড করা যাবে):

```sql
create table if not exists public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_phone text not null,
  notes text,
  items jsonb not null default '[]'::jsonb,
  estimated_total numeric not null default 0,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

alter table public.customer_orders enable row level security;

create policy "allow_public_insert_customer_orders"
  on public.customer_orders for insert to anon, authenticated with check (true);

create policy "allow_authenticated_read_customer_orders"
  on public.customer_orders for select to authenticated using (true);

create policy "allow_authenticated_update_customer_orders"
  on public.customer_orders for update to authenticated using (true);
