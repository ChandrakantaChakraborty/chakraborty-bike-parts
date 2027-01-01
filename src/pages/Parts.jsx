import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../config/supabase';import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import { isStrictlyOwner } from '../utils/ownerDeleteGuard';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import { BarcodePdfModal } from '../components/BarcodePdfModal';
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
  Package,
  PackageCheck,
  PackagePlus,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Star,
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
  unit_type: 'piece',
  bike_model: 'Universal',
  brand: 'Generic',
  rack_location: 'Main Rack',
  category: 'General',
  restock_status: 'in_stock',
  cost_price: '',
  retail_price: '',
  mechanic_price: '',
  min_retail_price: '',
  min_mechanic_price: '',
  stock_qty: '',
  min_stock: '2',
  pack_unit: '',
  pack_size: '',
  pack_price: '',
  is_fast_select: false,
};

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function buildPartsPayload(raw, existingPart = null, shopId = null, features = {}) {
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

  const unitType =
    features.enableWeightBilling && raw.unit_type === 'weight'
      ? 'weight'
      : 'piece';

  const costVal = Math.max(
    0,
    Number(raw.cost_price ?? raw.purchase_price ?? 0) || 0
  );
  const retailVal = Math.max(
    0,
    Number(raw.retail_price ?? raw.retail_mrp ?? 0) || 0
  );
  const mechanicRaw = raw.mechanic_price ?? raw.mechanic_rate;
  const mechanicVal = !features.enableMechanicRate
    ? retailVal
    : mechanicRaw === '' || mechanicRaw === undefined || mechanicRaw === null
      ? retailVal
      : Math.max(0, Number(mechanicRaw) || 0);

  const minRetailRaw = raw.min_retail_price;
  const minRetailVal =
    minRetailRaw === '' || minRetailRaw === undefined || minRetailRaw === null
      ? retailVal
      : Math.max(0, Number(minRetailRaw) || 0);

  const minMechRaw = raw.min_mechanic_price;
  const minMechVal = !features.enableMechanicRate
    ? minRetailVal
    : minMechRaw === '' || minMechRaw === undefined || minMechRaw === null
      ? mechanicVal
      : Math.max(0, Number(minMechRaw) || 0);

  const stockVal = Math.max(0, Number(raw.stock_qty ?? raw.current_stock ?? 0) || 0);
  const minVal = Math.max(0, Number(raw.min_stock ?? raw.min_stock_alert ?? 2) || 0);

  const statusVal =
    raw.restock_status ||
    (stockVal <= 0 ? 'out_of_stock' : stockVal <= minVal ? 'low_stock' : 'in_stock');

  let cleanPackUnit = existingPart?.pack_unit ?? null;
  let cleanPackSize = existingPart?.pack_size ?? null;
  let cleanPackPrice = existingPart?.pack_price ?? null;

  if (features.enablePackBilling) {
    const unitStr = String(raw.pack_unit || '').trim();
    const sizeNum = Number(raw.pack_size);
    const priceNum = Number(raw.pack_price);
    cleanPackUnit = unitStr || null;
    cleanPackSize =
      unitStr && Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : null;
    cleanPackPrice =
      cleanPackSize && Number.isFinite(priceNum) && priceNum > 0
        ? priceNum
        : null;
  }

  return {
    ...(shopId ? { shop_id: shopId } : {}),
    name: partName,
    part_name: partName,
    unit_type: unitType,
    sku: cleanSku,
    part_number: cleanPartNumber,
    barcode: cleanBarcode,
    bike_model: features.enableBikeModel
      ? toTitleCase(raw.bike_model || '') || 'Universal'
      : 'General',
    brand: toTitleCase(raw.brand || '') || 'Generic',
    rack_location: features.enableRackLocation
      ? toTitleCase(raw.rack_location || '') || 'Main Rack'
      : 'Main',
    category: toTitleCase(raw.category || '') || 'General',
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
    pack_unit: cleanPackUnit,
    pack_size: cleanPackSize,
    pack_price: cleanPackPrice,
    is_fast_select: Boolean(raw.is_fast_select),
  };
}

function getVerticalLabels(businessType) {
  switch (businessType) {
    case 'grocery':
      return {
        pageTitle: 'Inventory & Stock',
        heading: 'মুদিখানা পণ্য, স্টক ও অর্ডার',
        addHeading: 'নতুন পণ্য যুক্ত করুন',
        namePlaceholder: 'পণ্যের নাম (যেমন: আলু, পেঁয়াজ, চাল, ডাল, মুড়ি) *',
        codePlaceholder: 'কোড / বারকোড (ঐচ্ছিক)',
        codeSkuPlaceholder: 'কোড / SKU (ঐচ্ছিক)',
        categoryPlaceholder: 'ক্যাটাগরি (চাল, ডাল, তেল, সবজি)',
        brandPlaceholder: 'কোম্পানি / ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
        retailLabel: 'বিক্রয় দর',
        minRetailLabel: 'সর্বনিম্ন দর',
        emptyText: 'কোনো পণ্য পাওয়া যায়নি।',
        demandTitle: 'কাস্টমারের চাহিদা (নেই এমন পণ্য)',
        demandPlaceholder: 'যে পণ্য কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'প্যাক / ভ্যারিয়েন্ট',
        demandMoveBtn: 'Inventory-তে যোগ করো',
      };
    case 'stationery':
      return {
        pageTitle: 'Stationery Inventory',
        heading: 'স্টেশনারি ও বই-খাতা স্টক ও অর্ডার',
        addHeading: 'নতুন আইটেম যুক্ত করুন',
        namePlaceholder: 'আইটেমের নাম (যেমন: খাতা, কলম, ফাইল, খেলনা) *',
        codePlaceholder: 'কোড / বারকোড (ঐচ্ছিক)',
        codeSkuPlaceholder: 'কোড / SKU (ঐচ্ছিক)',
        categoryPlaceholder: 'ক্যাটাগরি (খাতা, কলম, বই, খেলনা)',
        brandPlaceholder: 'কোম্পানি / ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
        retailLabel: 'বিক্রয় দর',
        minRetailLabel: 'সর্বনিম্ন দর',
        emptyText: 'কোনো আইটেম পাওয়া যায়নি।',
        demandTitle: 'কাস্টমারের চাহিদা (নেই এমন আইটেম)',
        demandPlaceholder: 'যে আইটেম কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'সাইজ / মডেল',
        demandMoveBtn: 'Inventory-তে যোগ করো',
      };
    default:
      return {
        pageTitle: 'Parts Inventory',
        heading: 'স্পেয়ার পার্টস, স্টক ও অর্ডার',
        addHeading: 'নতুন পার্টস যুক্ত করুন',
        namePlaceholder: 'পার্টসের নাম *',
        codePlaceholder: 'বারকোড স্ক্যান করুন বা লিখুন',
        codeSkuPlaceholder: 'পার্ট নম্বর / SKU',
        categoryPlaceholder: 'ক্যাটাগরি (যেমন: Brake, Cable)',
        brandPlaceholder: 'ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড, মডেল বা র‍্যাক দিয়ে খুঁজুন...',
        retailLabel: 'Retail দাম',
        minRetailLabel: 'সর্বনিম্ন Retail দাম',
        emptyText: 'কোনো পার্টস পাওয়া যায়নি।',
        demandTitle: 'দোকানে নেই এমন পার্টসের চাহিদা (Customer Demand)',
        demandPlaceholder: 'যে পার্টস কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'বাইক মডেল',
        demandMoveBtn: 'Parts-এ যোগ করো',
      };
  }
}

export default function Parts() {
  const auth = useAuth();
  const profile = auth?.profile;
  const shop = auth?.shop;
  const shopId = auth?.shopId || profile?.shop_id || shop?.id || null;
  const businessType =
    auth?.businessType || shop?.business_type || 'bike_parts';
  const shopFeatures = useMemo(() => {
    const raw =
      shop?.features && typeof shop.features === 'object' ? shop.features : {};
    const base = auth?.shopFeatures || {};
    const isBike = businessType === 'bike_parts';
    const isGrocery = businessType === 'grocery';
    const isStationery = businessType === 'stationery';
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
  }, [auth?.shopFeatures, businessType, shop?.features]);

  const labels = useMemo(() => getVerticalLabels(businessType), [businessType]);

  const canDeleteAsOwner = isStrictlyOwner(profile);
  const isStrictOwnerRole =
    String(profile?.role || '').trim().toLowerCase() === 'owner';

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
  const [onlyFastSelect, setOnlyFastSelect] = useState(false);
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

  const isWeightForm =
    shopFeatures.enableWeightBilling && form.unit_type === 'weight';
  const isWeightEdit =
    shopFeatures.enableWeightBilling && editForm.unit_type === 'weight';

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

  const loadInitialData = useCallback(async () => {
    if (!shopId) {
      setParts([]);
      setToOrderList([]);
      setPendingOrders([]);
      setDemandRequests([]);
      setDemandLogs([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const [partsRes, ordersRes, demandRes, logsRes] = await Promise.all([
      supabase
        .from('parts')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_orders')
        .select(
          '*, parts(name, part_name, bike_model, brand, unit_type, stock_qty, current_stock, cost_price, purchase_price)'
        )
        .eq('shop_id', shopId)
        .in('status', ['wishlist', 'to_order', 'pending'])
        .order('created_at', { ascending: false }),
      supabase
        .from('customer_part_requests')
        .select('*')
        .eq('shop_id', shopId)
        .order('last_requested_at', { ascending: false }),
      supabase
        .from('customer_part_request_logs')
        .select('id, request_id, requested_at')
        .eq('shop_id', shopId)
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
        const partName = row.parts?.part_name || row.parts?.name || 'Unknown Item';
        const bikeModel = row.parts?.bike_model || 'General';
        const unitType = row.parts?.unit_type === 'weight' ? 'weight' : 'piece';
        const unitCost = Number(
          row.parts?.cost_price ?? row.parts?.purchase_price ?? 0
        );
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
            unitType,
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
            unitType,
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
  }, [shopId]);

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
  }, [loadInitialData, stopScanner]);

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

  const retailGap = shopFeatures.enableMechanicRate ? calcRetail - calcMech : 0;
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
      mechanic_price: shopFeatures.enableMechanicRate
        ? String(calcMech)
        : String(calcRetail),
      min_retail_price: String(calcMinRetail),
      min_mechanic_price: shopFeatures.enableMechanicRate
        ? String(calcMinMech)
        : String(calcMinRetail),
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

    if (!shopId) {
      setError('দোকানের তথ্য (shop_id) পাওয়া যায়নি। আবার লগইন করুন।');
      return;
    }

    const partName = toTitleCase(form.name);
    if (!partName) {
      setError('নাম লিখতে হবে।');
      return;
    }

    setSaving(true);
    const payload = buildPartsPayload(
      { ...form, name: partName },
      null,
      shopId,
      shopFeatures
    );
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
      setMessage('নতুন আইটেম ক্লাউডে সেভ হয়েছে।');
      await logActivity('ADD_PART', `Added item ${partName}`);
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
      unit_type: part.unit_type === 'weight' ? 'weight' : 'piece',
      bike_model: part.bike_model || 'Universal',
      brand: part.brand || 'Generic',
      rack_location: part.rack_location || 'Main Rack',
      category: part.category || 'General',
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
      pack_unit: part.pack_unit || '',
      pack_size: part.pack_size ? String(part.pack_size) : '',
      pack_price: part.pack_price ? String(part.pack_price) : '',
      is_fast_select: Boolean(part.is_fast_select),
    });
  }

  async function handleSaveEditPart(part) {
    if (!isStrictOwnerRole || !shopId) return;
    const partName = toTitleCase(editForm.name);
    if (!partName) {
      setError('নাম ফাঁকা রাখা যাবে না।');
      return;
    }

    setUpdatingId(part.id);
    setError('');
    setMessage('');
    const payload = buildPartsPayload(
      { ...editForm, name: partName },
      part,
      shopId,
      shopFeatures
    );

    const { data, error: updateErr } = await supabase
      .from('parts')
      .update(payload)
      .eq('id', part.id)
      .eq('shop_id', shopId)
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
    setMessage(`${partName}-এর তথ্য আপডেট হয়েছে।`);
    await logActivity('UPDATE_PART', `Updated item details for ${partName}`);
  }

  async function handleToggleFastSelect(part) {
    if (!isStrictOwnerRole || !shopId) return;
    const nextVal = !Boolean(part.is_fast_select);
    const { error: updErr } = await supabase
      .from('parts')
      .update({ is_fast_select: nextVal })
      .eq('id', part.id)
      .eq('shop_id', shopId);

    if (updErr) {
      setError(updErr.message);
      return;
    }

    setParts((prev) =>
      prev.map((p) => (p.id === part.id ? { ...p, is_fast_select: nextVal } : p))
    );
    setMessage(
      `${part.displayName || part.name || 'Item'} ${
        nextVal ? 'Fast Select-এ যোগ হয়েছে ★' : 'Fast Select থেকে সরানো হয়েছে'
      }`
    );
  }

  async function handleAdjustStock(part, delta) {
    if (!isStrictOwnerRole || !shopId) return;
    const currentQty = Number(part.stock_qty ?? part.current_stock ?? 0);
    const nextQty = Math.max(0, Number((currentQty + delta).toFixed(3)));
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
      .eq('id', part.id)
      .eq('shop_id', shopId);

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
    await logActivity(
      'ADJUST_STOCK',
      `${part.name || part.part_name || 'Item'}: ${currentQty} -> ${nextQty}`
    );
  }

  async function handleAddToOrderList(part) {
    if (!shopId) return;
    setError('');
    setMessage('');
    if (toOrderList.some((x) => x.partId === part.id)) {
      setMessage(`"${part.displayName}" আগেই অর্ডার লিস্টে রাখা আছে।`);
      return;
    }

    let res = await supabase
      .from('stock_orders')
      .insert([
        {
          shop_id: shopId,
          part_id: part.id,
          ordered_qty: 0,
          received_qty: 0,
          status: 'wishlist',
          notes: 'wishlist',
        },
      ])
      .select()
      .single();

    if (
      res.error &&
      String(res.error.message).includes('stock_orders_status_check')
    ) {
      res = await supabase
        .from('stock_orders')
        .insert([
          {
            shop_id: shopId,
            part_id: part.id,
            ordered_qty: 0,
            received_qty: 0,
            status: 'pending',
            notes: 'wishlist',
          },
        ])
        .select()
        .single();
    }

    if (res.error) {
      setError(res.error.message);
      return;
    }

    const unitCost = Number(
      part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0
    );
    setToOrderList((prev) => [
      {
        orderId: res.data.id,
        partId: part.id,
        name: part.displayName,
        bikeModel: part.displayModel,
        unitType: part.unitType,
        unitCost,
        createdAt: res.data.created_at,
      },
      ...prev,
    ]);
    setMessage(`"${part.displayName}" অর্ডার দিতে হবে লিস্টে যোগ হয়েছে।`);
  }

  async function handleRemoveFromToOrderList(item) {
    if (!shopId) return;
    const { error: delErr } = await supabase
      .from('stock_orders')
      .delete()
      .eq('id', item.orderId)
      .eq('shop_id', shopId);
    if (delErr) return setError(delErr.message);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
  }

  async function handleMoveWishlistToOrder(item) {
    if (!shopId) return;
    const qty = Number(toOrderQtyMap[item.orderId] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('কত পরিমাণ অর্ডার করবে তার সংখ্যা বসাও।');
      return;
    }
    const { error: updErr } = await supabase
      .from('stock_orders')
      .update({
        ordered_qty: qty,
        received_qty: 0,
        status: 'pending',
        notes: null,
        created_at: new Date().toISOString(),
      })
      .eq('id', item.orderId)
      .eq('shop_id', shopId);
    if (updErr) return setError(updErr.message);

    const unitCost = Number(liveCostByPartId[item.partId] ?? item.unitCost ?? 0);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
    setToOrderQtyMap((prev) => ({ ...prev, [item.orderId]: '' }));
    setPendingOrders((prev) => [
      {
        orderId: item.orderId,
        partId: item.partId,
        name: item.name,
        bikeModel: item.bikeModel,
        unitType: item.unitType,
        unitCost,
        orderedQty: qty,
        receivedQty: 0,
        remainingQty: qty,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [item.orderId]: String(qty) }));
    setMessage(`${item.name} — ${qty} অর্ডার লিস্টে চলে গেছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} of ${item.name}`);
  }

  async function handlePlaceOrder(part) {
    if (!shopId) return;
    const qty = Number(orderQtyMap[part.id] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('অর্ডারের সংখ্যা/পরিমাণ বসাও।');
      return;
    }
    const { data, error: orderErr } = await supabase
      .from('stock_orders')
      .insert([
        {
          shop_id: shopId,
          part_id: part.id,
          ordered_qty: qty,
          received_qty: 0,
          status: 'pending',
        },
      ])
      .select()
      .single();
    if (orderErr) return setError(orderErr.message);

    const partLabel = part.name || part.part_name || 'Item';
    const unitCost = Number(
      part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0
    );
    setPendingOrders((prev) => [
      {
        orderId: data.id,
        partId: part.id,
        name: partLabel,
        bikeModel: part.bike_model || 'General',
        unitType: part.unitType,
        unitCost,
        orderedQty: qty,
        receivedQty: 0,
        remainingQty: qty,
        createdAt: data.created_at,
      },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [data.id]: String(qty) }));
    setOrderQtyMap((prev) => ({ ...prev, [part.id]: '' }));
    setMessage(`${partLabel} — ${qty} অর্ডার ডাটাবেসে সেভ হয়েছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} of ${partLabel}`);
  }

  async function handleConfirmReceived(orderItem) {
    if (!shopId) return;
    const arrivedNow = Number(receiveQtyMap[orderItem.orderId] ?? 0);
    if (!Number.isFinite(arrivedNow) || arrivedNow <= 0) {
      setError('কত পরিমাণ মাল এসেছে তা বসাও।');
      return;
    }
    const currentPart = parts.find((p) => p.id === orderItem.partId);
    if (!currentPart) return setError('আইটেমটি খুঁজে পাওয়া যায়নি।');

    const currentQty = Number(currentPart.stock_qty ?? currentPart.current_stock ?? 0);
    const nextStock = Number((currentQty + arrivedNow).toFixed(3));
    const minVal = Number(currentPart.min_stock ?? currentPart.min_stock_alert ?? 2);
    const nextStatus =
      nextStock <= 0 ? 'out_of_stock' : nextStock <= minVal ? 'low_stock' : 'in_stock';
    const totalReceived = Number(
      (Number(orderItem.receivedQty || 0) + arrivedNow).toFixed(3)
    );
    const remaining = Math.max(
      0,
      Number((Number(orderItem.orderedQty || 0) - totalReceived).toFixed(3))
    );
    const isFullyDone = remaining === 0;

    try {
      const { error: stockErr } = await supabase
        .from('parts')
        .update({
          stock_qty: nextStock,
          current_stock: nextStock,
          restock_status: nextStatus,
        })
        .eq('id', currentPart.id)
        .eq('shop_id', shopId);
      if (stockErr) throw stockErr;

      const { error: orderUpdateErr } = await supabase
        .from('stock_orders')
        .update({
          status: isFullyDone ? 'received' : 'pending',
          received_qty: totalReceived,
          received_at: new Date().toISOString(),
        })
        .eq('id', orderItem.orderId)
        .eq('shop_id', shopId);
      if (orderUpdateErr) throw orderUpdateErr;
    } catch (err) {
      setError(err?.message || 'রিসিভ কনফার্ম করা যায়নি।');
      return;
    }

    const partLabel = currentPart.name || currentPart.part_name || 'Item';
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
    if (isFullyDone) {
      setPendingOrders((prev) =>
        prev.filter((item) => item.orderId !== orderItem.orderId)
      );
      setMessage(
        `${partLabel} — ${arrivedNow} স্টকে যোগ হয়েছে (মোট স্টক: ${nextStock})।`
      );
    } else {
      setPendingOrders((prev) =>
        prev.map((item) =>
          item.orderId === orderItem.orderId
            ? { ...item, receivedQty: totalReceived, remainingQty: remaining }
            : item
        )
      );
      setReceiveQtyMap((prev) => ({
        ...prev,
        [orderItem.orderId]: String(remaining),
      }));
      setMessage(
        `${partLabel} — ${arrivedNow} স্টকে যোগ হয়েছে। এখনো ${remaining} বাকি।`
      );
    }
    await logActivity(
      'RECEIVE_STOCK',
      `Received ${arrivedNow} of ${partLabel} -> stock ${nextStock}`
    );
  }

  async function handleCancelOrderRow(orderItem) {
    if (!shopId) return;
    if (!window.confirm(`"${orderItem.name}"-এর বাকি অর্ডার ক্যানসেল করবেন?`)) return;
    const { error: cancelErr } = await supabase
      .from('stock_orders')
      .update({ status: 'cancelled' })
      .eq('id', orderItem.orderId)
      .eq('shop_id', shopId);
    if (cancelErr) return setError(cancelErr.message);
    setPendingOrders((prev) =>
      prev.filter((item) => item.orderId !== orderItem.orderId)
    );
  }

  async function handleAddDemandRequest(e) {
    e.preventDefault();
    if (!shopId) return;
    const cleanName = toTitleCase(demandName);
    if (!cleanName) return setError('কাস্টমার যে আইটেম চেয়েছে তার নাম লিখো।');
    const existing = demandRequests.find(
      (r) => r.part_name.trim().toLowerCase() === cleanName.toLowerCase()
    );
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
      .insert([
        {
          shop_id: shopId,
          part_name: cleanName,
          bike_model: toTitleCase(demandModel) || 'General',
          notes: demandNote.trim() || null,
          request_count: 1,
          last_requested_at: nowIso,
        },
      ])
      .select()
      .single();
    if (insErr) return setError(insErr.message);
    const { data: logRow } = await supabase
      .from('customer_part_request_logs')
      .insert([{ shop_id: shopId, request_id: data.id, requested_at: nowIso }])
      .select()
      .single();
    setDemandRequests((prev) => [data, ...prev]);
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
    setDemandName('');
    setDemandModel('');
    setDemandNote('');
  }

  async function handleIncrementDemand(reqItem) {
    if (!shopId) return;
    const nowIso = new Date().toISOString();
    const nextCount = Number(reqItem.request_count || 0) + 1;
    const { error: updErr } = await supabase
      .from('customer_part_requests')
      .update({ request_count: nextCount, last_requested_at: nowIso })
      .eq('id', reqItem.id)
      .eq('shop_id', shopId);
    if (updErr) return setError(updErr.message);
    const { data: logRow } = await supabase
      .from('customer_part_request_logs')
      .insert([{ shop_id: shopId, request_id: reqItem.id, requested_at: nowIso }])
      .select()
      .single();
    setDemandRequests((prev) =>
      prev.map((r) =>
        r.id === reqItem.id
          ? { ...r, request_count: nextCount, last_requested_at: nowIso }
          : r
      )
    );
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
  }

  function handleMoveDemandToInventoryForm(reqItem) {
    setForm((prev) => ({
      ...prev,
      name: toTitleCase(reqItem.part_name),
      bike_model: toTitleCase(reqItem.bike_model) || 'General',
    }));
    addFormRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleDeleteDemand(reqItem) {
    if (!shopId) return;
    const { error: delErr } = await supabase
      .from('customer_part_requests')
      .delete()
      .eq('id', reqItem.id)
      .eq('shop_id', shopId);
    if (delErr) return setError(delErr.message);
    setDemandRequests((prev) => prev.filter((r) => r.id !== reqItem.id));
    setDemandLogs((prev) => prev.filter((l) => l.request_id !== reqItem.id));
  }

  function handleRequestDeletePart(part) {
    if (!canDeleteAsOwner)
      return setError('শুধুমাত্র Owner অ্যাকাউন্ট থেকেই ডিলিট করা যাবে।');
    setPartToDelete(part);
  }

  async function handleConfirmDeletePart() {
    if (!partToDelete || !canDeleteAsOwner || !shopId) return;
    const target = partToDelete;
    const { error: deleteErr } = await supabase
      .from('parts')
      .delete()
      .eq('id', target.id)
      .eq('shop_id', shopId);
    if (deleteErr) throw new Error(deleteErr.message);
    setParts((prev) => prev.filter((p) => p.id !== target.id));
    setPendingOrders((prev) => prev.filter((o) => o.partId !== target.id));
    setToOrderList((prev) => prev.filter((o) => o.partId !== target.id));
    if (editingId === target.id) setEditingId(null);
    setPartToDelete(null);
    await logActivity(
      'DELETE_PART_BY_OWNER',
      `Owner deleted item ${target.name || target.part_name || 'Item'}`
    );
  }

  const normalizedParts = useMemo(
    () =>
      parts.map((p) => ({
        ...p,
        unitType: p.unit_type === 'weight' ? 'weight' : 'piece',
        displayName: p.name || p.part_name || 'Unnamed Item',
        displayCode: p.barcode || p.sku || p.part_number || '',
        displayPartNumber: p.part_number || p.sku || '',
        displayModel: p.bike_model || 'General',
        displayBrand: p.brand || 'Generic',
        displayRack: p.rack_location || 'Main',
        displayCategory: p.category || 'General',
        displayStatus: p.restock_status || 'in_stock',
        displayCost: Number(p.cost_price ?? p.purchase_price ?? 0),
        displayRetail: Number(p.retail_price ?? p.retail_mrp ?? 0),
        displayMechanic: Number(
          p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? p.retail_mrp ?? 0
        ),
        displayMinRetail: Number(
          p.min_retail_price ?? p.retail_price ?? p.retail_mrp ?? 0
        ),
        displayMinMechanic: Number(
          p.min_mechanic_price ??
            p.mechanic_price ??
            p.mechanic_rate ??
            p.retail_price ??
            0
        ),
        displayStock: Number(p.stock_qty ?? p.current_stock ?? 0),
        displayMin: Number(p.min_stock ?? p.min_stock_alert ?? 2),
      })),
    [parts]
  );

  const liveStockByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => {
      map[p.id] = p.displayStock;
    });
    return map;
  }, [normalizedParts]);

  const liveCostByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => {
      map[p.id] = p.displayCost;
    });
    return map;
  }, [normalizedParts]);

  const grandTotalRemainingCost = useMemo(
    () =>
      pendingOrders.reduce((sum, orderItem) => {
        const unitCost = Number(
          liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0
        );
        return sum + Math.round(unitCost * Number(orderItem.remainingQty || 0));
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

  const lowStockCount = normalizedParts.filter(
    (p) => p.displayStock <= p.displayMin
  ).length;
  const fastSelectCount = normalizedParts.filter(
    (p) => Boolean(p.is_fast_select)
  ).length;

  const filteredParts = useMemo(() => {
    const list = normalizedParts.filter((p) => {
      const isLow = p.displayStock <= p.displayMin;
      if (onlyLowStock && !isLow) return false;
      if (onlyFastSelect && !p.is_fast_select) return false;
      if (
        shopFeatures.enableBikeModel &&
        selectedModelFilter !== 'ALL' &&
        p.displayModel.toLowerCase() !== selectedModelFilter.toLowerCase()
      ) {
        return false;
      }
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
    if (sortBy === 'alpha')
      sorted.sort((a, b) => a.displayName.localeCompare(b.displayName));
    else if (sortBy === 'model')
      sorted.sort(
        (a, b) =>
          a.displayModel.localeCompare(b.displayModel) ||
          a.displayName.localeCompare(b.displayName)
      );
    else if (sortBy === 'category')
      sorted.sort(
        (a, b) =>
          a.displayCategory.localeCompare(b.displayCategory) ||
          a.displayName.localeCompare(b.displayName)
      );
    else if (sortBy === 'low_first')
      sorted.sort((a, b) => a.displayStock - b.displayStock);
    return sorted;
  }, [
    normalizedParts,
    onlyLowStock,
    onlyFastSelect,
    shopFeatures.enableBikeModel,
    selectedModelFilter,
    search,
    sortBy,
  ]);

  const filteredDemands = useMemo(() => {
    const now = Date.now();
    const rangeMsMap = {
      '7d': 7 * 86400000,
      '1m': 30 * 86400000,
      '1y': 365 * 86400000,
    };
    const cutoff = demandRange === 'all' ? 0 : now - (rangeMsMap[demandRange] || 0);
    const periodCountMap = {};
    if (demandRange !== 'all') {
      demandLogs.forEach((log) => {
        if (new Date(log.requested_at).getTime() >= cutoff) {
          periodCountMap[log.request_id] =
            (periodCountMap[log.request_id] || 0) + 1;
        }
      });
    }
    const enriched = demandRequests
      .map((req) => ({
        ...req,
        displayCount:
          demandRange === 'all'
            ? Number(req.request_count || 1)
            : periodCountMap[req.id] || 0,
      }))
      .filter((req) => (demandRange === 'all' ? true : req.displayCount > 0));
    if (demandSort === 'most')
      enriched.sort(
        (a, b) =>
          b.displayCount - a.displayCount ||
          new Date(b.last_requested_at) - new Date(a.last_requested_at)
      );
    else
      enriched.sort(
        (a, b) => new Date(b.last_requested_at) - new Date(a.last_requested_at)
      );
    return enriched;
  }, [demandRequests, demandLogs, demandRange, demandSort]);

  return (
    <div className="space-y-4">
      <datalist id="pack-unit-options">
        <option value="পেটি" />
        <option value="প্যাকেট" />
        <option value="ট্রে" />
        <option value="বস্তা" />
        <option value="বক্স" />
        <option value="ডজন" />
        <option value="বান্ডিল" />
      </datalist>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">{labels.heading}</h2>
          <p className="text-xs text-slate-500">
            মোট: {normalizedParts.length} | কম স্টক:{' '}
            <strong>{lowStockCount}</strong> | অর্ডার দিতে হবে:{' '}
            <strong>{toOrderList.length}</strong> | পেন্ডিং অর্ডার:{' '}
            <strong>{pendingOrders.length}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setShowToOrderSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showToOrderSection
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-indigo-200 bg-indigo-50 text-indigo-800'
            }`}
          >
            <ClipboardList className="h-4 w-4" /> অর্ডার দিতে হবে ({toOrderList.length})
          </button>
          <button
            type="button"
            onClick={() => setShowPendingSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showPendingSection
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <PackageCheck className="h-4 w-4" /> অর্ডার দেওয়া মাল ({pendingOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setShowDemandSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showDemandSection
                ? 'border-purple-700 bg-purple-700 text-white'
                : 'border-purple-200 bg-purple-50 text-purple-800'
            }`}
          >
            <Flame className="h-4 w-4" /> কাস্টমার ডিমান্ড ({demandRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setShowBarcodeModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
          >
            <FileDown className="h-4 w-4" /> ছোট স্টিকার PDF
          </button>
        </div>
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

      {showToOrderSection && (
        <div className="space-y-2.5 rounded-xl border border-indigo-300 bg-indigo-50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
              <ClipboardList className="h-4 w-4 text-indigo-700" />
              <span>অর্ডার দিতে হবে লিস্ট — লাইভ স্টক ({toOrderList.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowToOrderSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {toOrderList.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              লিস্টে কোনো আইটেম নেই।
            </p>
          ) : (
            toOrderList.map((item) => {
              const liveStock = liveStockByPartId[item.partId] ?? 0;
              const unitCost = Number(
                liveCostByPartId[item.partId] ?? item.unitCost ?? 0
              );
              const unitSuffix = item.unitType === 'weight' ? 'kg' : 'pcs';
              return (
                <div
                  key={item.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-2.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-600">
                      {shopFeatures.enableBikeModel ? `মডেল: ${item.bikeModel} • ` : ''}
                      <strong
                        className={
                          liveStock <= 0 ? 'text-rose-600' : 'text-indigo-700'
                        }
                      >
                        লাইভ স্টক: {formatQty(liveStock)} {unitSuffix}
                      </strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0.001"
                      step={item.unitType === 'weight' ? '0.001' : '1'}
                      placeholder={item.unitType === 'weight' ? 'kg?' : 'কত পিস?'}
                      value={toOrderQtyMap[item.orderId] ?? ''}
                      onChange={(e) =>
                        setToOrderQtyMap((prev) => ({
                          ...prev,
                          [item.orderId]: e.target.value,
                        }))
                      }
                      className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <span className="rounded-md bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-800">
                      মোট: ₹
                      {Math.round(
                        unitCost * Number(toOrderQtyMap[item.orderId] || 0)
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMoveWishlistToOrder(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveFromToOrderList(item)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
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
              <span className="rounded-md bg-amber-200/80 px-2 py-0.5 text-xs font-extrabold text-amber-950">
                সব মিলিয়ে বাকি দাম: ₹{Math.round(grandTotalRemainingCost)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowPendingSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {pendingOrders.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              কোনো পেন্ডিং অর্ডার নেই।
            </p>
          ) : (
            pendingOrders.map((orderItem) => {
              const unitCost = Number(
                liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0
              );
              const remainingCost = Math.round(
                unitCost * Number(orderItem.remainingQty || 0)
              );
              const arrivingNowQty = Math.max(
                0,
                Number(receiveQtyMap[orderItem.orderId] ?? 0)
              );
              const arrivingNowCost = Math.round(unitCost * arrivingNowQty);
              const afterArrivalRemainingCost = Math.max(
                0,
                remainingCost - arrivingNowCost
              );
              const unitSuffix = orderItem.unitType === 'weight' ? 'kg' : 'pcs';
              return (
                <div
                  key={orderItem.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-2.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {orderItem.name}
                    </p>
                    <p className="text-xs text-slate-600">
                      মোট অর্ডার:{' '}
                      <strong>
                        {formatQty(orderItem.orderedQty)} {unitSuffix}
                      </strong>{' '}
                      • আগে এসেছে: <strong>{formatQty(orderItem.receivedQty)}</strong> •{' '}
                      <span className="font-bold text-amber-800">
                        বাকি: {formatQty(orderItem.remainingQty)}
                      </span>{' '}
                      • বাকি দাম: ₹{remainingCost} (এখন আসছে: {arrivingNowQty} = ₹
                      {arrivingNowCost} | এরপর বাকি থাকবে: ₹
                      {afterArrivalRemainingCost})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min="0.001"
                      step={orderItem.unitType === 'weight' ? '0.001' : '1'}
                      value={
                        receiveQtyMap[orderItem.orderId] ?? orderItem.remainingQty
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
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> মাল এসেছে
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelOrderRow(orderItem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel
                    </button>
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
              <span>{labels.demandTitle}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowDemandSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form
            onSubmit={handleAddDemandRequest}
            className="grid grid-cols-1 gap-2 sm:grid-cols-4"
          >
            <input
              type="text"
              placeholder={labels.demandPlaceholder}
              value={demandName}
              onChange={(e) => setDemandName(e.target.value)}
              onBlur={(e) => setDemandName(toTitleCase(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              placeholder={labels.demandModelPlaceholder}
              value={demandModel}
              onChange={(e) => setDemandModel(e.target.value)}
              onBlur={(e) => setDemandModel(toTitleCase(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="নোট (ঐচ্ছিক)"
              value={demandNote}
              onChange={(e) => setDemandNote(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-purple-700 py-2 text-xs font-bold text-white"
            >
              + ডিমান্ড সেভ করো
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-1">
              {[
                { id: '7d', label: '৭ দিন' },
                { id: '1m', label: '১ মাস' },
                { id: '1y', label: '১ বছর' },
                { id: 'all', label: 'All Time' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDemandRange(tab.id)}
                  className={`rounded-lg px-2.5 py-1 font-bold ${
                    demandRange === tab.id
                      ? 'bg-purple-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <select
              value={demandSort}
              onChange={(e) => setDemandSort(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
            >
              <option value="most">সবচেয়ে বেশি চাহিদা আগে</option>
              <option value="newest">তারিখ অনুযায়ী নতুন আগে</option>
            </select>
          </div>
          {filteredDemands.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              কোনো চাহিদা রেকর্ড নেই।
            </p>
          ) : (
            <div className="space-y-2">
              {filteredDemands.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-white p-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {req.part_name}{' '}
                      <span className="ml-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-extrabold text-purple-800">
                        {req.displayCount} বার
                      </span>
                    </p>
                    <p className="text-slate-500">
                      {shopFeatures.enableBikeModel
                        ? `মডেল: ${req.bike_model || 'Universal'}`
                        : req.bike_model || 'General'}
                      {req.notes ? ` • ${req.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleIncrementDemand(req)}
                      className="inline-flex items-center gap-0.5 rounded-lg bg-purple-600 px-2.5 py-1.5 font-bold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> ১ জন
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveDemandToInventoryForm(req)}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-bold text-blue-700"
                    >
                      {labels.demandMoveBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDemand(req)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <form
        ref={addFormRef}
        onSubmit={handleAddPart}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <PackagePlus className="h-4 w-4 text-blue-600" />
            <span>{labels.addHeading}</span>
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

        {(shopFeatures.enableWeightBilling || shopFeatures.fastSelection) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2">
            {shopFeatures.enableWeightBilling && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-amber-950">
                  জিনিসের ধরন:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({ ...prev, unit_type: 'piece' }))
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    form.unit_type !== 'weight'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'border border-amber-300 bg-white text-slate-700'
                  }`}
                >
                  পিস / প্যাকেট (pcs)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({ ...prev, unit_type: 'weight' }))
                  }
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    form.unit_type === 'weight'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'border border-amber-300 bg-white text-amber-950'
                  }`}
                >
                  ওজন (kg / গ্রাম)
                </button>
              </div>
            )}

            {shopFeatures.fastSelection && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_fast_select)}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      is_fast_select: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 accent-amber-500"
                />
                <Star
                  className={`h-3.5 w-3.5 ${
                    form.is_fast_select
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-400'
                  }`}
                />
                Fast Select-এ রাখুন
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            placeholder={labels.namePlaceholder}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({ ...prev, name: toTitleCase(e.target.value) }))
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder={labels.codePlaceholder}
              value={form.barcode}
              onChange={(e) => setForm({ ...form, barcode: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={startingCamera}
              onClick={scanning ? stopScanner : startScanner}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-xs font-semibold text-slate-700"
            >
              {scanning ? (
                <>
                  <X className="h-4 w-4" /> বন্ধ
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4 text-blue-600" />{' '}
                  {startingCamera ? 'খুলছে...' : 'স্ক্যান'}
                </>
              )}
            </button>
          </div>
        </div>

        {scanning && (
          <div className="overflow-hidden rounded-lg border border-blue-200 bg-slate-950 p-2">
            {startingCamera && (
              <p className="py-2 text-center text-xs text-slate-300">
                বারকোড ক্যামেরা চালু হচ্ছে...
              </p>
            )}
            <div id={scannerContainerId} className="min-h-[200px] w-full" />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input
            type="text"
            placeholder={labels.categoryPlaceholder}
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({
                ...prev,
                category: toTitleCase(e.target.value) || 'General',
              }))
            }
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="text"
            placeholder={labels.codeSkuPlaceholder}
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
          {shopFeatures.enableBikeModel && (
            <input
              type="text"
              placeholder="বাইক মডেল"
              value={form.bike_model}
              onChange={(e) => setForm({ ...form, bike_model: e.target.value })}
              onBlur={(e) =>
                setForm((prev) => ({
                  ...prev,
                  bike_model: toTitleCase(e.target.value),
                }))
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          )}
          <input
            type="text"
            placeholder={labels.brandPlaceholder}
            value={form.brand}
            onChange={(e) => setForm({ ...form, brand: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({ ...prev, brand: toTitleCase(e.target.value) }))
            }
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableRackLocation && (
            <input
              type="text"
              placeholder="র‍্যাক লোকেশন"
              value={form.rack_location}
              onChange={(e) =>
                setForm({ ...form, rack_location: e.target.value })
              }
              onBlur={(e) =>
                setForm((prev) => ({
                  ...prev,
                  rack_location: toTitleCase(e.target.value),
                }))
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
            placeholder={isWeightForm ? 'কেনা দাম (প্রতি kg)' : 'কেনা দাম (প্রতি পিস)'}
            value={form.cost_price}
            onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="number"
            step="0.01"
            placeholder={
              isWeightForm
                ? `${labels.retailLabel} (প্রতি kg)`
                : labels.retailLabel
            }
            value={form.retail_price}
            onChange={(e) => setForm({ ...form, retail_price: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableMechanicRate && (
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
          )}
          <input
            type="number"
            step="0.01"
            placeholder={
              isWeightForm
                ? `${labels.minRetailLabel} (প্রতি kg)`
                : labels.minRetailLabel
            }
            value={form.min_retail_price}
            onChange={(e) =>
              setForm({ ...form, min_retail_price: e.target.value })
            }
            className="rounded-lg border border-blue-300 bg-blue-50/40 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableMechanicRate && (
            <input
              type="number"
              step="0.01"
              placeholder="সর্বনিম্ন Mechanic দাম"
              value={form.min_mechanic_price}
              onChange={(e) =>
                setForm({ ...form, min_mechanic_price: e.target.value })
              }
              className="rounded-lg border border-emerald-300 bg-emerald-50/40 px-2.5 py-2 text-sm"
            />
          )}
          <input
            type="number"
            step={isWeightForm ? '0.001' : '1'}
            placeholder={isWeightForm ? 'স্টক (kg)' : 'স্টক সংখ্যা (পিস)'}
            value={form.stock_qty}
            onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="number"
            step={isWeightForm ? '0.01' : '1'}
            placeholder={isWeightForm ? 'কম স্টক সীমা (kg)' : 'কম স্টক সীমা (min)'}
            value={form.min_stock}
            onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
        </div>

        {shopFeatures.enablePackBilling && (
          <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
              <Package className="h-4 w-4 text-indigo-700" />
              <span>বড় প্যাক / পেটি / বস্তা / ট্রে (ঐচ্ছিক)</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                list="pack-unit-options"
                placeholder="প্যাকের নাম (যেমন: ট্রে, পেটি, বস্তা)"
                value={form.pack_unit}
                onChange={(e) => setForm({ ...form, pack_unit: e.target.value })}
                className="rounded-lg border border-indigo-200 bg-white px-2.5 py-2 text-sm"
              />
              <input
                type="number"
                min="0"
                step={isWeightForm ? '0.001' : '1'}
                placeholder={
                  isWeightForm
                    ? '১ প্যাকে কত kg? (যেমন: 25)'
                    : '১ প্যাকে কত পিস? (যেমন: 30)'
                }
                value={form.pack_size}
                onChange={(e) => setForm({ ...form, pack_size: e.target.value })}
                className="rounded-lg border border-indigo-200 bg-white px-2.5 py-2 text-sm"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="১ প্যাকের দাম ₹ (ঐচ্ছিক)"
                value={form.pack_price}
                onChange={(e) => setForm({ ...form, pack_price: e.target.value })}
                className="rounded-lg border border-indigo-200 bg-white px-2.5 py-2 text-sm"
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={saving || !shopId}
          className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'সেভ হচ্ছে...' : 'সেভ করো'}
        </button>
      </form>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={labels.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm"
            />
          </div>
          {shopFeatures.fastSelection && (
            <button
              type="button"
              onClick={() => setOnlyFastSelect((p) => !p)}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                onlyFastSelect
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  onlyFastSelect ? 'fill-white' : 'fill-amber-400 text-amber-500'
                }`}
              />
              Fast Select ({fastSelectCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => setOnlyLowStock((p) => !p)}
            className={`rounded-xl border px-3 py-2 text-xs font-bold ${
              onlyLowStock
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            শুধু কম স্টক ({lowStockCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-transparent font-semibold text-slate-700 focus:outline-none"
            >
              <option value="recent">সাজান: নতুন আগে</option>
              <option value="alpha">A → Z</option>
              {shopFeatures.enableBikeModel && (
                <option value="model">বাইক মডেল অনুযায়ী</option>
              )}
              <option value="category">ক্যাটাগরি পরপর</option>
              <option value="low_first">কম স্টক আগে</option>
            </select>
          </div>
          {shopFeatures.enableBikeModel && (
            <select
              value={selectedModelFilter}
              onChange={(e) => setSelectedModelFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">সব বাইক মডেল</option>
              {uniqueBikeModels
                .filter((m) => m !== 'ALL')
                .map((m) => (
                  <option key={m} value={m}>
                    মডেল: {m}
                  </option>
                ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">লোড হচ্ছে...</p>
      ) : filteredParts.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {labels.emptyText}
        </p>
      ) : (
        <div className="space-y-2.5">
          {filteredParts.map((part) => {
            const isLow = part.displayStock <= part.displayMin;
            const isEditing = editingId === part.id;
            const inWishlist = toOrderList.some((x) => x.partId === part.id);
            const isWeight = part.unitType === 'weight';
            const stepDelta = isWeight ? 0.5 : 1;
            const hasPack =
              Boolean(part.pack_unit) && Number(part.pack_size || 0) > 0;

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
                      {part.is_fast_select && shopFeatures.fastSelection && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-600" />
                          Fast
                        </span>
                      )}
                      {isWeight && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          kg
                        </span>
                      )}
                      {hasPack && (
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                          1 {part.pack_unit} = {formatQty(part.pack_size)}{' '}
                          {isWeight ? 'kg' : 'pcs'}
                          {Number(part.pack_price || 0) > 0
                            ? ` • ₹${part.pack_price}`
                            : ''}
                        </span>
                      )}
                      {isLow && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          Low Stock
                        </span>
                      )}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {part.displayCategory}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {part.displayStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      কোড: {part.displayCode}
                      {shopFeatures.enableBikeModel
                        ? ` | মডেল: ${part.displayModel}`
                        : ''}
                      {` | ব্র্যান্ড: ${part.displayBrand}`}
                      {shopFeatures.enableRackLocation
                        ? ` | র‍্যাক: ${part.displayRack}`
                        : ''}
                    </p>
                    <p className="text-xs text-slate-500">
                      কেনা: ₹{part.displayCost} | {labels.retailLabel}: ₹
                      {part.displayRetail}
                      {isWeight ? '/kg' : ''} (Min ₹{part.displayMinRetail})
                      {shopFeatures.enableMechanicRate
                        ? ` | Mechanic: ₹${part.displayMechanic} (Min ₹${part.displayMinMechanic})`
                        : ''}{' '}
                      | min: {formatQty(part.displayMin)}
                      {isWeight ? 'kg' : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isStrictOwnerRole && shopFeatures.fastSelection && (
                      <button
                        type="button"
                        title={
                          part.is_fast_select
                            ? 'Fast Select থেকে সরান'
                            : 'Fast Select-এ রাখুন'
                        }
                        onClick={() => handleToggleFastSelect(part)}
                        className={`rounded-lg border p-1.5 transition ${
                          part.is_fast_select
                            ? 'border-amber-300 bg-amber-50 text-amber-600'
                            : 'border-slate-300 text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            part.is_fast_select ? 'fill-amber-400' : ''
                          }`}
                        />
                      </button>
                    )}
                    {isStrictOwnerRole && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingId(null) : startEditingPart(part)
                          }
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustStock(part, -stepDelta)}
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <span className="min-w-[2.5rem] text-center text-sm font-bold">
                      {formatQty(part.displayStock)}
                      {isWeight ? 'kg' : ''}
                    </span>
                    {isStrictOwnerRole && (
                      <button
                        type="button"
                        onClick={() => handleAdjustStock(part, stepDelta)}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canDeleteAsOwner && (
                      <button
                        type="button"
                        onClick={() => handleRequestDeletePart(part)}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isStrictOwnerRole && isEditing && (
                  <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="নাম"
                        value={editForm.name}
                        onChange={(e) =>
                          setEditForm({ ...editForm, name: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            name: toTitleCase(e.target.value),
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="ক্যাটাগরি"
                        value={editForm.category}
                        onChange={(e) =>
                          setEditForm({ ...editForm, category: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            category: toTitleCase(e.target.value) || 'General',
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {shopFeatures.enableBikeModel && (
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
                          onBlur={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              bike_model: toTitleCase(e.target.value),
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="text"
                        placeholder="ব্র্যান্ড"
                        value={editForm.brand}
                        onChange={(e) =>
                          setEditForm({ ...editForm, brand: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            brand: toTitleCase(e.target.value),
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {shopFeatures.enableRackLocation && (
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
                          onBlur={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              rack_location: toTitleCase(e.target.value),
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      )}
                      {shopFeatures.enableWeightBilling && (
                        <select
                          value={editForm.unit_type}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              unit_type: e.target.value,
                            })
                          }
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-bold text-amber-950"
                        >
                          <option value="piece">পিস (pcs)</option>
                          <option value="weight">ওজন (kg)</option>
                        </select>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                        placeholder={isWeightEdit ? 'কেনা/kg' : 'কেনা'}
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
                        placeholder={
                          isWeightEdit
                            ? `${labels.retailLabel}/kg`
                            : labels.retailLabel
                        }
                        value={editForm.retail_price}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            retail_price: e.target.value,
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                      {shopFeatures.enableMechanicRate && (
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
                      )}
                      <input
                        type="number"
                        step="0.01"
                        placeholder={isWeightEdit ? 'Min/kg' : 'Min Retail'}
                        value={editForm.min_retail_price}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            min_retail_price: e.target.value,
                          })
                        }
                        className="rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-xs"
                      />
                      {shopFeatures.enableMechanicRate && (
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Min Mechanic"
                          value={editForm.min_mechanic_price}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              min_mechanic_price: e.target.value,
                            })
                          }
                          className="rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="number"
                        step={isWeightEdit ? '0.001' : '1'}
                        placeholder={isWeightEdit ? 'স্টক (kg)' : 'স্টক'}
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
                        step="0.01"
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

                    {shopFeatures.enablePackBilling && (
                      <div className="grid grid-cols-1 gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2 sm:grid-cols-3">
                        <input
                          type="text"
                          list="pack-unit-options"
                          placeholder="প্যাক (ট্রে/পেটি/বস্তা)"
                          value={editForm.pack_unit}
                          onChange={(e) =>
                            setEditForm({ ...editForm, pack_unit: e.target.value })
                          }
                          className="rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          min="0"
                          step={isWeightEdit ? '0.001' : '1'}
                          placeholder={
                            isWeightEdit ? '১ প্যাকে kg' : '১ প্যাকে পিস'
                          }
                          value={editForm.pack_size}
                          onChange={(e) =>
                            setEditForm({ ...editForm, pack_size: e.target.value })
                          }
                          className="rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="১ প্যাকের দাম ₹"
                          value={editForm.pack_price}
                          onChange={(e) =>
                            setEditForm({ ...editForm, pack_price: e.target.value })
                          }
                          className="rounded-lg border border-indigo-200 bg-white px-2 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {shopFeatures.fastSelection ? (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={Boolean(editForm.is_fast_select)}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                is_fast_select: e.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 accent-amber-500"
                          />
                          Fast Select
                        </label>
                      ) : (
                        <span />
                      )}
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCalcTarget('edit');
                            setCalcOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700"
                        >
                          <Calculator className="h-3.5 w-3.5" /> ক্যালকুলেটর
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
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          <Save className="h-3.5 w-3.5" />{' '}
                          {updatingId === part.id ? 'সেভ হচ্ছে...' : 'আপডেট সেভ করো'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    onClick={() => handleAddToOrderList(part)}
                    disabled={inWishlist}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                      inWishlist
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />{' '}
                    {inWishlist ? 'অর্ডার লিস্টে আছে' : 'অর্ডার দিতে হবে'}
                  </button>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0.001"
                      step={isWeight ? '0.001' : '1'}
                      placeholder={isWeight ? 'kg' : 'অর্ডার পিস'}
                      value={orderQtyMap[part.id] ?? ''}
                      onChange={(e) =>
                        setOrderQtyMap((prev) => ({
                          ...prev,
                          [part.id]: e.target.value,
                        }))
                      }
                      className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-800">
                      খরচ: ₹
                      {Math.round(
                        part.displayCost * Number(orderQtyMap[part.id] || 0)
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePlaceOrder(part)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও
                    </button>
                  </div>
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
          description={`"${partToDelete.name || partToDelete.part_name}" আইটেমটি ডিলিট করতে চাইলে তোমার Owner পাসওয়ার্ড লিখো।`}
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
                <h3 className="text-base font-bold text-slate-900">
                  MRP ডিসকাউন্ট ক্যালকুলেটর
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
                  step="1"
                  autoFocus
                  placeholder="যেমন: 1000"
                  value={calcMrp}
                  onChange={(e) => setCalcMrp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div
                className={`grid gap-2 ${
                  shopFeatures.enableMechanicRate ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    কেনা ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcBuyPct}
                    onChange={(e) => setCalcBuyPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {labels.retailLabel} ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcRetailPct}
                    onChange={(e) => setCalcRetailPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Mechanic ছাড় (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={calcMechPct}
                      onChange={(e) => setCalcMechPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {labels.retailLabel} গ্যাপ ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcRetailGapPct}
                    onChange={(e) => setCalcRetailGapPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    সর্বোচ্চ ছাড় সীমা (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={calcRetailMaxCap}
                    onChange={(e) => setCalcRetailMaxCap(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                {shopFeatures.enableMechanicRate && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Mechanic লাভ ছাড় (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={calcMechProfitPct}
                        onChange={(e) => setCalcMechProfitPct(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Mechanic সর্বোচ্চ টাকা সীমা (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={calcMechMaxCap}
                        onChange={(e) => setCalcMechMaxCap(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}
              </div>

              <div
                className={`grid gap-2 rounded-xl bg-slate-50 p-2.5 text-center ${
                  shopFeatures.enableMechanicRate ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500">কেনা দাম</p>
                  <p className="text-sm font-extrabold text-slate-900">
                    ₹{calcCost}
                  </p>
                  <button
                    type="button"
                    onClick={() => applySingleCalcValue('cost_price', calcCost)}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    বসান (Apply)
                  </button>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500">{labels.retailLabel}</p>
                  <p className="text-sm font-extrabold text-blue-700">
                    ₹{calcRetail}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      applySingleCalcValue('retail_price', calcRetail)
                    }
                    className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50"
                  >
                    বসান (Apply)
                  </button>
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Mechanic দাম</p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      ₹{calcMech}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        applySingleCalcValue('mechanic_price', calcMech)
                      }
                      className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
                    >
                      বসান (Apply)
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    {labels.minRetailLabel}: ₹{calcMinRetail}{' '}
                    <span className="font-normal text-slate-600">
                      (সর্বনিম্ন লাভ: ₹{calcMinRetailMargin})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      applySingleCalcValue('min_retail_price', calcMinRetail)
                    }
                    className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100"
                  >
                    বসান (Apply)
                  </button>
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      সর্বনিম্ন Mechanic দাম: ₹{calcMinMech}{' '}
                      <span className="font-normal text-slate-600">
                        (সর্বনিম্ন লাভ: ₹{calcMinMechMargin})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        applySingleCalcValue('min_mechanic_price', calcMinMech)
                      }
                      className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      বসান (Apply)
                    </button>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCalcOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="button"
                  onClick={applyAllCalcValues}
                  className="flex-1 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  সব দাম বসান (Apply All)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
import { useAuth } from '../context/AuthContext';
import { isStrictlyOwner } from '../utils/ownerDeleteGuard';
import { toTitleCase } from '../utils/textFormat';
import { OwnerPasswordModal } from '../components/OwnerPasswordModal';
import { BarcodePdfModal } from '../components/BarcodePdfModal';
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
  unit_type: 'piece',
  bike_model: 'Universal',
  brand: 'Generic',
  rack_location: 'Main Rack',
  category: 'General',
  restock_status: 'in_stock',
  cost_price: '',
  retail_price: '',
  mechanic_price: '',
  min_retail_price: '',
  min_mechanic_price: '',
  stock_qty: '',
  min_stock: '2',
};

function buildPartsPayload(raw, existingPart = null, shopId = null, features = {}) {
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

  const unitType =
    features.enableWeightBilling && raw.unit_type === 'weight'
      ? 'weight'
      : 'piece';

  const costVal = Math.max(
    0,
    Number(raw.cost_price ?? raw.purchase_price ?? 0) || 0
  );
  const retailVal = Math.max(
    0,
    Number(raw.retail_price ?? raw.retail_mrp ?? 0) || 0
  );
  const mechanicRaw = raw.mechanic_price ?? raw.mechanic_rate;
  const mechanicVal = !features.enableMechanicRate
    ? retailVal
    : mechanicRaw === '' || mechanicRaw === undefined || mechanicRaw === null
      ? retailVal
      : Math.max(0, Number(mechanicRaw) || 0);

  const minRetailRaw = raw.min_retail_price;
  const minRetailVal =
    minRetailRaw === '' || minRetailRaw === undefined || minRetailRaw === null
      ? retailVal
      : Math.max(0, Number(minRetailRaw) || 0);

  const minMechRaw = raw.min_mechanic_price;
  const minMechVal = !features.enableMechanicRate
    ? minRetailVal
    : minMechRaw === '' || minMechRaw === undefined || minMechRaw === null
      ? mechanicVal
      : Math.max(0, Number(minMechRaw) || 0);

  const stockVal = Math.max(0, Number(raw.stock_qty ?? raw.current_stock ?? 0) || 0);
  const minVal = Math.max(0, Number(raw.min_stock ?? raw.min_stock_alert ?? 2) || 0);

  const statusVal =
    raw.restock_status ||
    (stockVal <= 0 ? 'out_of_stock' : stockVal <= minVal ? 'low_stock' : 'in_stock');

  return {
    ...(shopId ? { shop_id: shopId } : {}),
    name: partName,
    part_name: partName,
    unit_type: unitType,
    sku: cleanSku,
    part_number: cleanPartNumber,
    barcode: cleanBarcode,
    bike_model: features.enableBikeModel
      ? toTitleCase(raw.bike_model || '') || 'Universal'
      : 'General',
    brand: toTitleCase(raw.brand || '') || 'Generic',
    rack_location: features.enableRackLocation
      ? toTitleCase(raw.rack_location || '') || 'Main Rack'
      : 'Main',
    category: toTitleCase(raw.category || '') || 'General',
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

function getVerticalLabels(businessType) {
  switch (businessType) {
    case 'grocery':
      return {
        pageTitle: 'Inventory & Stock',
        heading: 'মুদিখানা পণ্য, স্টক ও অর্ডার',
        addHeading: 'নতুন পণ্য যুক্ত করুন',
        namePlaceholder: 'পণ্যের নাম (যেমন: আলু, পেঁয়াজ, চাল, ডাল, মুড়ি) *',
        codePlaceholder: 'কোড / বারকোড (ঐচ্ছিক)',
        codeSkuPlaceholder: 'কোড / SKU (ঐচ্ছিক)',
        categoryPlaceholder: 'ক্যাটাগরি (চাল, ডাল, তেল, সবজি)',
        brandPlaceholder: 'কোম্পানি / ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
        retailLabel: 'বিক্রয় দর',
        minRetailLabel: 'সর্বনিম্ন দর',
        emptyText: 'কোনো পণ্য পাওয়া যায়নি।',
        demandTitle: 'কাস্টমারের চাহিদা (নেই এমন পণ্য)',
        demandPlaceholder: 'যে পণ্য কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'প্যাক / ভ্যারিয়েন্ট',
        demandMoveBtn: 'Inventory-তে যোগ করো',
      };
    case 'stationery':
      return {
        pageTitle: 'Stationery Inventory',
        heading: 'স্টেশনারি ও বই-খাতা স্টক ও অর্ডার',
        addHeading: 'নতুন আইটেম যুক্ত করুন',
        namePlaceholder: 'আইটেমের নাম (যেমন: খাতা, কলম, ফাইল, খেলনা) *',
        codePlaceholder: 'কোড / বারকোড (ঐচ্ছিক)',
        codeSkuPlaceholder: 'কোড / SKU (ঐচ্ছিক)',
        categoryPlaceholder: 'ক্যাটাগরি (খাতা, কলম, বই, খেলনা)',
        brandPlaceholder: 'কোম্পানি / ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড বা ক্যাটাগরি দিয়ে খুঁজুন...',
        retailLabel: 'বিক্রয় দর',
        minRetailLabel: 'সর্বনিম্ন দর',
        emptyText: 'কোনো আইটেম পাওয়া যায়নি।',
        demandTitle: 'কাস্টমারের চাহিদা (নেই এমন আইটেম)',
        demandPlaceholder: 'যে আইটেম কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'সাইজ / মডেল',
        demandMoveBtn: 'Inventory-তে যোগ করো',
      };
    default:
      return {
        pageTitle: 'Parts Inventory',
        heading: 'স্পেয়ার পার্টস, স্টক ও অর্ডার',
        addHeading: 'নতুন পার্টস যুক্ত করুন',
        namePlaceholder: 'পার্টসের নাম *',
        codePlaceholder: 'বারকোড স্ক্যান করুন বা লিখুন',
        codeSkuPlaceholder: 'পার্ট নম্বর / SKU',
        categoryPlaceholder: 'ক্যাটাগরি (যেমন: Brake, Cable)',
        brandPlaceholder: 'ব্র্যান্ড',
        searchPlaceholder: 'নাম, কোড, ব্র্যান্ড, মডেল বা র‍্যাক দিয়ে খুঁজুন...',
        retailLabel: 'Retail দাম',
        minRetailLabel: 'সর্বনিম্ন Retail দাম',
        emptyText: 'কোনো পার্টস পাওয়া যায়নি।',
        demandTitle: 'দোকানে নেই এমন পার্টসের চাহিদা (Customer Demand)',
        demandPlaceholder: 'যে পার্টস কাস্টমার চেয়েছে *',
        demandModelPlaceholder: 'বাইক মডেল',
        demandMoveBtn: 'Parts-এ যোগ করো',
      };
  }
}

export default function Parts() {
  const auth = useAuth();
  const profile = auth?.profile;
  const shopId = auth?.shopId || profile?.shop_id || auth?.shop?.id || null;
  const businessType =
    auth?.businessType || auth?.shop?.business_type || 'bike_parts';
  const shopFeatures = useMemo(() => {
    if (auth?.shopFeatures) return auth.shopFeatures;
    const isBike = businessType === 'bike_parts';
    const isGrocery = businessType === 'grocery';
    const isStationery = businessType === 'stationery';
    return {
      businessType,
      fastSelection: isGrocery || isStationery,
      enableWeightBilling: isGrocery,
      enableMechanicRate: isBike,
      enableBikeModel: isBike,
      enableRackLocation: isBike || isStationery,
    };
  }, [auth?.shopFeatures, businessType]);

  const labels = useMemo(() => getVerticalLabels(businessType), [businessType]);

  const canDeleteAsOwner = isStrictlyOwner(profile);
  const isStrictOwnerRole =
    String(profile?.role || '').trim().toLowerCase() === 'owner';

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

  const isWeightForm =
    shopFeatures.enableWeightBilling && form.unit_type === 'weight';
  const isWeightEdit =
    shopFeatures.enableWeightBilling && editForm.unit_type === 'weight';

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

  const loadInitialData = useCallback(async () => {
    if (!shopId) {
      setParts([]);
      setToOrderList([]);
      setPendingOrders([]);
      setDemandRequests([]);
      setDemandLogs([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const [partsRes, ordersRes, demandRes, logsRes] = await Promise.all([
      supabase
        .from('parts')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_orders')
        .select(
          '*, parts(name, part_name, bike_model, brand, unit_type, stock_qty, current_stock, cost_price, purchase_price)'
        )
        .eq('shop_id', shopId)
        .in('status', ['wishlist', 'to_order', 'pending'])
        .order('created_at', { ascending: false }),
      supabase
        .from('customer_part_requests')
        .select('*')
        .eq('shop_id', shopId)
        .order('last_requested_at', { ascending: false }),
      supabase
        .from('customer_part_request_logs')
        .select('id, request_id, requested_at')
        .eq('shop_id', shopId)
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
        const partName = row.parts?.part_name || row.parts?.name || 'Unknown Item';
        const bikeModel = row.parts?.bike_model || 'General';
        const unitType = row.parts?.unit_type === 'weight' ? 'weight' : 'piece';
        const unitCost = Number(
          row.parts?.cost_price ?? row.parts?.purchase_price ?? 0
        );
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
            unitType,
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
            unitType,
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
  }, [shopId]);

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
  }, [loadInitialData, stopScanner]);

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

  const retailGap = shopFeatures.enableMechanicRate ? calcRetail - calcMech : 0;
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
      mechanic_price: shopFeatures.enableMechanicRate
        ? String(calcMech)
        : String(calcRetail),
      min_retail_price: String(calcMinRetail),
      min_mechanic_price: shopFeatures.enableMechanicRate
        ? String(calcMinMech)
        : String(calcMinRetail),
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

    if (!shopId) {
      setError('দোকানের তথ্য (shop_id) পাওয়া যায়নি। আবার লগইন করুন।');
      return;
    }

    const partName = toTitleCase(form.name);
    if (!partName) {
      setError('নাম লিখতে হবে।');
      return;
    }

    setSaving(true);
    const payload = buildPartsPayload(
      { ...form, name: partName },
      null,
      shopId,
      shopFeatures
    );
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
      setMessage('নতুন আইটেম ক্লাউডে সেভ হয়েছে।');
      await logActivity('ADD_PART', `Added item ${partName}`);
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
      unit_type: part.unit_type === 'weight' ? 'weight' : 'piece',
      bike_model: part.bike_model || 'Universal',
      brand: part.brand || 'Generic',
      rack_location: part.rack_location || 'Main Rack',
      category: part.category || 'General',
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
    if (!isStrictOwnerRole || !shopId) return;
    const partName = toTitleCase(editForm.name);
    if (!partName) {
      setError('নাম ফাঁকা রাখা যাবে না।');
      return;
    }

    setUpdatingId(part.id);
    setError('');
    setMessage('');
    const payload = buildPartsPayload(
      { ...editForm, name: partName },
      part,
      shopId,
      shopFeatures
    );

    const { data, error: updateErr } = await supabase
      .from('parts')
      .update(payload)
      .eq('id', part.id)
      .eq('shop_id', shopId)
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
    setMessage(`${partName}-এর তথ্য আপডেট হয়েছে।`);
    await logActivity('UPDATE_PART', `Updated item details for ${partName}`);
  }

  async function handleAdjustStock(part, delta) {
    if (!isStrictOwnerRole || !shopId) return;
    const currentQty = Number(part.stock_qty ?? part.current_stock ?? 0);
    const nextQty = Math.max(0, Number((currentQty + delta).toFixed(3)));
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
      .eq('id', part.id)
      .eq('shop_id', shopId);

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
    await logActivity(
      'ADJUST_STOCK',
      `${part.name || part.part_name || 'Item'}: ${currentQty} -> ${nextQty}`
    );
  }

  async function handleAddToOrderList(part) {
    if (!shopId) return;
    setError('');
    setMessage('');
    if (toOrderList.some((x) => x.partId === part.id)) {
      setMessage(`"${part.displayName}" আগেই অর্ডার লিস্টে রাখা আছে।`);
      return;
    }

    let res = await supabase
      .from('stock_orders')
      .insert([
        {
          shop_id: shopId,
          part_id: part.id,
          ordered_qty: 0,
          received_qty: 0,
          status: 'wishlist',
          notes: 'wishlist',
        },
      ])
      .select()
      .single();

    if (
      res.error &&
      String(res.error.message).includes('stock_orders_status_check')
    ) {
      res = await supabase
        .from('stock_orders')
        .insert([
          {
            shop_id: shopId,
            part_id: part.id,
            ordered_qty: 0,
            received_qty: 0,
            status: 'pending',
            notes: 'wishlist',
          },
        ])
        .select()
        .single();
    }

    if (res.error) {
      setError(res.error.message);
      return;
    }

    const unitCost = Number(
      part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0
    );
    setToOrderList((prev) => [
      {
        orderId: res.data.id,
        partId: part.id,
        name: part.displayName,
        bikeModel: part.displayModel,
        unitType: part.unitType,
        unitCost,
        createdAt: res.data.created_at,
      },
      ...prev,
    ]);
    setMessage(`"${part.displayName}" অর্ডার দিতে হবে লিস্টে যোগ হয়েছে।`);
  }

  async function handleRemoveFromToOrderList(item) {
    if (!shopId) return;
    const { error: delErr } = await supabase
      .from('stock_orders')
      .delete()
      .eq('id', item.orderId)
      .eq('shop_id', shopId);
    if (delErr) return setError(delErr.message);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
  }

  async function handleMoveWishlistToOrder(item) {
    if (!shopId) return;
    const qty = Number(toOrderQtyMap[item.orderId] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('কত পরিমাণ অর্ডার করবে তার সংখ্যা বসাও।');
      return;
    }
    const { error: updErr } = await supabase
      .from('stock_orders')
      .update({
        ordered_qty: qty,
        received_qty: 0,
        status: 'pending',
        notes: null,
        created_at: new Date().toISOString(),
      })
      .eq('id', item.orderId)
      .eq('shop_id', shopId);
    if (updErr) return setError(updErr.message);

    const unitCost = Number(liveCostByPartId[item.partId] ?? item.unitCost ?? 0);
    setToOrderList((prev) => prev.filter((x) => x.orderId !== item.orderId));
    setToOrderQtyMap((prev) => ({ ...prev, [item.orderId]: '' }));
    setPendingOrders((prev) => [
      {
        orderId: item.orderId,
        partId: item.partId,
        name: item.name,
        bikeModel: item.bikeModel,
        unitType: item.unitType,
        unitCost,
        orderedQty: qty,
        receivedQty: 0,
        remainingQty: qty,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [item.orderId]: String(qty) }));
    setMessage(`${item.name} — ${qty} অর্ডার লিস্টে চলে গেছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} of ${item.name}`);
  }

  async function handlePlaceOrder(part) {
    if (!shopId) return;
    const qty = Number(orderQtyMap[part.id] || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('অর্ডারের সংখ্যা/পরিমাণ বসাও।');
      return;
    }
    const { data, error: orderErr } = await supabase
      .from('stock_orders')
      .insert([
        {
          shop_id: shopId,
          part_id: part.id,
          ordered_qty: qty,
          received_qty: 0,
          status: 'pending',
        },
      ])
      .select()
      .single();
    if (orderErr) return setError(orderErr.message);

    const partLabel = part.name || part.part_name || 'Item';
    const unitCost = Number(
      part.displayCost ?? part.cost_price ?? part.purchase_price ?? 0
    );
    setPendingOrders((prev) => [
      {
        orderId: data.id,
        partId: part.id,
        name: partLabel,
        bikeModel: part.bike_model || 'General',
        unitType: part.unitType,
        unitCost,
        orderedQty: qty,
        receivedQty: 0,
        remainingQty: qty,
        createdAt: data.created_at,
      },
      ...prev,
    ]);
    setReceiveQtyMap((prev) => ({ ...prev, [data.id]: String(qty) }));
    setOrderQtyMap((prev) => ({ ...prev, [part.id]: '' }));
    setMessage(`${partLabel} — ${qty} অর্ডার ডাটাবেসে সেভ হয়েছে।`);
    await logActivity('PLACE_ORDER', `Ordered ${qty} of ${partLabel}`);
  }

  async function handleConfirmReceived(orderItem) {
    if (!shopId) return;
    const arrivedNow = Number(receiveQtyMap[orderItem.orderId] ?? 0);
    if (!Number.isFinite(arrivedNow) || arrivedNow <= 0) {
      setError('কত পরিমাণ মাল এসেছে তা বসাও।');
      return;
    }
    const currentPart = parts.find((p) => p.id === orderItem.partId);
    if (!currentPart) return setError('আইটেমটি খুঁজে পাওয়া যায়নি।');

    const currentQty = Number(currentPart.stock_qty ?? currentPart.current_stock ?? 0);
    const nextStock = Number((currentQty + arrivedNow).toFixed(3));
    const minVal = Number(currentPart.min_stock ?? currentPart.min_stock_alert ?? 2);
    const nextStatus =
      nextStock <= 0 ? 'out_of_stock' : nextStock <= minVal ? 'low_stock' : 'in_stock';
    const totalReceived = Number(
      (Number(orderItem.receivedQty || 0) + arrivedNow).toFixed(3)
    );
    const remaining = Math.max(
      0,
      Number((Number(orderItem.orderedQty || 0) - totalReceived).toFixed(3))
    );
    const isFullyDone = remaining === 0;

    try {
      const { error: stockErr } = await supabase
        .from('parts')
        .update({
          stock_qty: nextStock,
          current_stock: nextStock,
          restock_status: nextStatus,
        })
        .eq('id', currentPart.id)
        .eq('shop_id', shopId);
      if (stockErr) throw stockErr;

      const { error: orderUpdateErr } = await supabase
        .from('stock_orders')
        .update({
          status: isFullyDone ? 'received' : 'pending',
          received_qty: totalReceived,
          received_at: new Date().toISOString(),
        })
        .eq('id', orderItem.orderId)
        .eq('shop_id', shopId);
      if (orderUpdateErr) throw orderUpdateErr;
    } catch (err) {
      setError(err?.message || 'রিসিভ কনফার্ম করা যায়নি।');
      return;
    }

    const partLabel = currentPart.name || currentPart.part_name || 'Item';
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
    if (isFullyDone) {
      setPendingOrders((prev) =>
        prev.filter((item) => item.orderId !== orderItem.orderId)
      );
      setMessage(
        `${partLabel} — ${arrivedNow} স্টকে যোগ হয়েছে (মোট স্টক: ${nextStock})।`
      );
    } else {
      setPendingOrders((prev) =>
        prev.map((item) =>
          item.orderId === orderItem.orderId
            ? { ...item, receivedQty: totalReceived, remainingQty: remaining }
            : item
        )
      );
      setReceiveQtyMap((prev) => ({
        ...prev,
        [orderItem.orderId]: String(remaining),
      }));
      setMessage(
        `${partLabel} — ${arrivedNow} স্টকে যোগ হয়েছে। এখনো ${remaining} বাকি।`
      );
    }
    await logActivity(
      'RECEIVE_STOCK',
      `Received ${arrivedNow} of ${partLabel} -> stock ${nextStock}`
    );
  }

  async function handleCancelOrderRow(orderItem) {
    if (!shopId) return;
    if (!window.confirm(`"${orderItem.name}"-এর বাকি অর্ডার ক্যানসেল করবেন?`)) return;
    const { error: cancelErr } = await supabase
      .from('stock_orders')
      .update({ status: 'cancelled' })
      .eq('id', orderItem.orderId)
      .eq('shop_id', shopId);
    if (cancelErr) return setError(cancelErr.message);
    setPendingOrders((prev) =>
      prev.filter((item) => item.orderId !== orderItem.orderId)
    );
  }

  async function handleAddDemandRequest(e) {
    e.preventDefault();
    if (!shopId) return;
    const cleanName = toTitleCase(demandName);
    if (!cleanName) return setError('কাস্টমার যে আইটেম চেয়েছে তার নাম লিখো।');
    const existing = demandRequests.find(
      (r) => r.part_name.trim().toLowerCase() === cleanName.toLowerCase()
    );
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
      .insert([
        {
          shop_id: shopId,
          part_name: cleanName,
          bike_model: toTitleCase(demandModel) || 'General',
          notes: demandNote.trim() || null,
          request_count: 1,
          last_requested_at: nowIso,
        },
      ])
      .select()
      .single();
    if (insErr) return setError(insErr.message);
    const { data: logRow } = await supabase
      .from('customer_part_request_logs')
      .insert([{ shop_id: shopId, request_id: data.id, requested_at: nowIso }])
      .select()
      .single();
    setDemandRequests((prev) => [data, ...prev]);
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
    setDemandName('');
    setDemandModel('');
    setDemandNote('');
  }

  async function handleIncrementDemand(reqItem) {
    if (!shopId) return;
    const nowIso = new Date().toISOString();
    const nextCount = Number(reqItem.request_count || 0) + 1;
    const { error: updErr } = await supabase
      .from('customer_part_requests')
      .update({ request_count: nextCount, last_requested_at: nowIso })
      .eq('id', reqItem.id)
      .eq('shop_id', shopId);
    if (updErr) return setError(updErr.message);
    const { data: logRow } = await supabase
      .from('customer_part_request_logs')
      .insert([{ shop_id: shopId, request_id: reqItem.id, requested_at: nowIso }])
      .select()
      .single();
    setDemandRequests((prev) =>
      prev.map((r) =>
        r.id === reqItem.id
          ? { ...r, request_count: nextCount, last_requested_at: nowIso }
          : r
      )
    );
    if (logRow) setDemandLogs((prev) => [logRow, ...prev]);
  }

  function handleMoveDemandToInventoryForm(reqItem) {
    setForm((prev) => ({
      ...prev,
      name: toTitleCase(reqItem.part_name),
      bike_model: toTitleCase(reqItem.bike_model) || 'General',
    }));
    addFormRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleDeleteDemand(reqItem) {
    if (!shopId) return;
    const { error: delErr } = await supabase
      .from('customer_part_requests')
      .delete()
      .eq('id', reqItem.id)
      .eq('shop_id', shopId);
    if (delErr) return setError(delErr.message);
    setDemandRequests((prev) => prev.filter((r) => r.id !== reqItem.id));
    setDemandLogs((prev) => prev.filter((l) => l.request_id !== reqItem.id));
  }

  function handleRequestDeletePart(part) {
    if (!canDeleteAsOwner)
      return setError('শুধুমাত্র Owner অ্যাকাউন্ট থেকেই ডিলিট করা যাবে।');
    setPartToDelete(part);
  }

  async function handleConfirmDeletePart() {
    if (!partToDelete || !canDeleteAsOwner || !shopId) return;
    const target = partToDelete;
    const { error: deleteErr } = await supabase
      .from('parts')
      .delete()
      .eq('id', target.id)
      .eq('shop_id', shopId);
    if (deleteErr) throw new Error(deleteErr.message);
    setParts((prev) => prev.filter((p) => p.id !== target.id));
    setPendingOrders((prev) => prev.filter((o) => o.partId !== target.id));
    setToOrderList((prev) => prev.filter((o) => o.partId !== target.id));
    if (editingId === target.id) setEditingId(null);
    setPartToDelete(null);
    await logActivity(
      'DELETE_PART_BY_OWNER',
      `Owner deleted item ${target.name || target.part_name || 'Item'}`
    );
  }

  const normalizedParts = useMemo(
    () =>
      parts.map((p) => ({
        ...p,
        unitType: p.unit_type === 'weight' ? 'weight' : 'piece',
        displayName: p.name || p.part_name || 'Unnamed Item',
        displayCode: p.barcode || p.sku || p.part_number || '',
        displayPartNumber: p.part_number || p.sku || '',
        displayModel: p.bike_model || 'General',
        displayBrand: p.brand || 'Generic',
        displayRack: p.rack_location || 'Main',
        displayCategory: p.category || 'General',
        displayStatus: p.restock_status || 'in_stock',
        displayCost: Number(p.cost_price ?? p.purchase_price ?? 0),
        displayRetail: Number(p.retail_price ?? p.retail_mrp ?? 0),
        displayMechanic: Number(
          p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? p.retail_mrp ?? 0
        ),
        displayMinRetail: Number(
          p.min_retail_price ?? p.retail_price ?? p.retail_mrp ?? 0
        ),
        displayMinMechanic: Number(
          p.min_mechanic_price ??
            p.mechanic_price ??
            p.mechanic_rate ??
            p.retail_price ??
            0
        ),
        displayStock: Number(p.stock_qty ?? p.current_stock ?? 0),
        displayMin: Number(p.min_stock ?? p.min_stock_alert ?? 2),
      })),
    [parts]
  );

  const liveStockByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => {
      map[p.id] = p.displayStock;
    });
    return map;
  }, [normalizedParts]);

  const liveCostByPartId = useMemo(() => {
    const map = {};
    normalizedParts.forEach((p) => {
      map[p.id] = p.displayCost;
    });
    return map;
  }, [normalizedParts]);

  const grandTotalRemainingCost = useMemo(
    () =>
      pendingOrders.reduce((sum, orderItem) => {
        const unitCost = Number(
          liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0
        );
        return sum + Math.round(unitCost * Number(orderItem.remainingQty || 0));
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

  const lowStockCount = normalizedParts.filter(
    (p) => p.displayStock <= p.displayMin
  ).length;

  const filteredParts = useMemo(() => {
    const list = normalizedParts.filter((p) => {
      const isLow = p.displayStock <= p.displayMin;
      if (onlyLowStock && !isLow) return false;
      if (
        shopFeatures.enableBikeModel &&
        selectedModelFilter !== 'ALL' &&
        p.displayModel.toLowerCase() !== selectedModelFilter.toLowerCase()
      ) {
        return false;
      }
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
    if (sortBy === 'alpha')
      sorted.sort((a, b) => a.displayName.localeCompare(b.displayName));
    else if (sortBy === 'model')
      sorted.sort(
        (a, b) =>
          a.displayModel.localeCompare(b.displayModel) ||
          a.displayName.localeCompare(b.displayName)
      );
    else if (sortBy === 'category')
      sorted.sort(
        (a, b) =>
          a.displayCategory.localeCompare(b.displayCategory) ||
          a.displayName.localeCompare(b.displayName)
      );
    else if (sortBy === 'low_first')
      sorted.sort((a, b) => a.displayStock - b.displayStock);
    return sorted;
  }, [
    normalizedParts,
    onlyLowStock,
    shopFeatures.enableBikeModel,
    selectedModelFilter,
    search,
    sortBy,
  ]);

  const filteredDemands = useMemo(() => {
    const now = Date.now();
    const rangeMsMap = {
      '7d': 7 * 86400000,
      '1m': 30 * 86400000,
      '1y': 365 * 86400000,
    };
    const cutoff = demandRange === 'all' ? 0 : now - (rangeMsMap[demandRange] || 0);
    const periodCountMap = {};
    if (demandRange !== 'all') {
      demandLogs.forEach((log) => {
        if (new Date(log.requested_at).getTime() >= cutoff) {
          periodCountMap[log.request_id] =
            (periodCountMap[log.request_id] || 0) + 1;
        }
      });
    }
    const enriched = demandRequests
      .map((req) => ({
        ...req,
        displayCount:
          demandRange === 'all'
            ? Number(req.request_count || 1)
            : periodCountMap[req.id] || 0,
      }))
      .filter((req) => (demandRange === 'all' ? true : req.displayCount > 0));
    if (demandSort === 'most')
      enriched.sort(
        (a, b) =>
          b.displayCount - a.displayCount ||
          new Date(b.last_requested_at) - new Date(a.last_requested_at)
      );
    else
      enriched.sort(
        (a, b) => new Date(b.last_requested_at) - new Date(a.last_requested_at)
      );
    return enriched;
  }, [demandRequests, demandLogs, demandRange, demandSort]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">{labels.heading}</h2>
          <p className="text-xs text-slate-500">
            মোট: {normalizedParts.length} | কম স্টক:{' '}
            <strong>{lowStockCount}</strong> | অর্ডার দিতে হবে:{' '}
            <strong>{toOrderList.length}</strong> | পেন্ডিং অর্ডার:{' '}
            <strong>{pendingOrders.length}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setShowToOrderSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showToOrderSection
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-indigo-200 bg-indigo-50 text-indigo-800'
            }`}
          >
            <ClipboardList className="h-4 w-4" /> অর্ডার দিতে হবে ({toOrderList.length})
          </button>
          <button
            type="button"
            onClick={() => setShowPendingSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showPendingSection
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <PackageCheck className="h-4 w-4" /> অর্ডার দেওয়া মাল ({pendingOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setShowDemandSection((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              showDemandSection
                ? 'border-purple-700 bg-purple-700 text-white'
                : 'border-purple-200 bg-purple-50 text-purple-800'
            }`}
          >
            <Flame className="h-4 w-4" /> কাস্টমার ডিমান্ড ({demandRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setShowBarcodeModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
          >
            <FileDown className="h-4 w-4" /> ছোট স্টিকার PDF
          </button>
        </div>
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

      {showToOrderSection && (
        <div className="space-y-2.5 rounded-xl border border-indigo-300 bg-indigo-50/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
              <ClipboardList className="h-4 w-4 text-indigo-700" />
              <span>অর্ডার দিতে হবে লিস্ট — লাইভ স্টক ({toOrderList.length})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowToOrderSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {toOrderList.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              লিস্টে কোনো আইটেম নেই।
            </p>
          ) : (
            toOrderList.map((item) => {
              const liveStock = liveStockByPartId[item.partId] ?? 0;
              const unitCost = Number(
                liveCostByPartId[item.partId] ?? item.unitCost ?? 0
              );
              const unitSuffix = item.unitType === 'weight' ? 'kg' : 'pcs';
              return (
                <div
                  key={item.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-white p-2.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-600">
                      {shopFeatures.enableBikeModel ? `মডেল: ${item.bikeModel} • ` : ''}
                      <strong
                        className={
                          liveStock <= 0 ? 'text-rose-600' : 'text-indigo-700'
                        }
                      >
                        লাইভ স্টক: {liveStock} {unitSuffix}
                      </strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0.001"
                      step={item.unitType === 'weight' ? '0.001' : '1'}
                      placeholder={item.unitType === 'weight' ? 'kg?' : 'কত পিস?'}
                      value={toOrderQtyMap[item.orderId] ?? ''}
                      onChange={(e) =>
                        setToOrderQtyMap((prev) => ({
                          ...prev,
                          [item.orderId]: e.target.value,
                        }))
                      }
                      className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <span className="rounded-md bg-indigo-50 px-2 py-1 text-xs font-bold text-indigo-800">
                      মোট: ₹
                      {Math.round(
                        unitCost * Number(toOrderQtyMap[item.orderId] || 0)
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMoveWishlistToOrder(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveFromToOrderList(item)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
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
              <span className="rounded-md bg-amber-200/80 px-2 py-0.5 text-xs font-extrabold text-amber-950">
                সব মিলিয়ে বাকি দাম: ₹{Math.round(grandTotalRemainingCost)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowPendingSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {pendingOrders.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              কোনো পেন্ডিং অর্ডার নেই।
            </p>
          ) : (
            pendingOrders.map((orderItem) => {
              const unitCost = Number(
                liveCostByPartId[orderItem.partId] ?? orderItem.unitCost ?? 0
              );
              const remainingCost = Math.round(
                unitCost * Number(orderItem.remainingQty || 0)
              );
              const arrivingNowQty = Math.max(
                0,
                Number(receiveQtyMap[orderItem.orderId] ?? 0)
              );
              const arrivingNowCost = Math.round(unitCost * arrivingNowQty);
              const afterArrivalRemainingCost = Math.max(
                0,
                remainingCost - arrivingNowCost
              );
              const unitSuffix = orderItem.unitType === 'weight' ? 'kg' : 'pcs';
              return (
                <div
                  key={orderItem.orderId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-2.5"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {orderItem.name}
                    </p>
                    <p className="text-xs text-slate-600">
                      মোট অর্ডার:{' '}
                      <strong>
                        {orderItem.orderedQty} {unitSuffix}
                      </strong>{' '}
                      • আগে এসেছে: <strong>{orderItem.receivedQty}</strong> •{' '}
                      <span className="font-bold text-amber-800">
                        বাকি: {orderItem.remainingQty}
                      </span>{' '}
                      • বাকি দাম: ₹{remainingCost} (এখন আসছে: {arrivingNowQty} = ₹
                      {arrivingNowCost} | এরপর বাকি থাকবে: ₹
                      {afterArrivalRemainingCost})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      min="0.001"
                      step={orderItem.unitType === 'weight' ? '0.001' : '1'}
                      value={
                        receiveQtyMap[orderItem.orderId] ?? orderItem.remainingQty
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
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> মাল এসেছে
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCancelOrderRow(orderItem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel
                    </button>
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
              <span>{labels.demandTitle}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowDemandSection(false)}
              className="rounded-lg p-1 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form
            onSubmit={handleAddDemandRequest}
            className="grid grid-cols-1 gap-2 sm:grid-cols-4"
          >
            <input
              type="text"
              placeholder={labels.demandPlaceholder}
              value={demandName}
              onChange={(e) => setDemandName(e.target.value)}
              onBlur={(e) => setDemandName(toTitleCase(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              placeholder={labels.demandModelPlaceholder}
              value={demandModel}
              onChange={(e) => setDemandModel(e.target.value)}
              onBlur={(e) => setDemandModel(toTitleCase(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="নোট (ঐচ্ছিক)"
              value={demandNote}
              onChange={(e) => setDemandNote(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-purple-700 py-2 text-xs font-bold text-white"
            >
              + ডিমান্ড সেভ করো
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-1">
              {[
                { id: '7d', label: '৭ দিন' },
                { id: '1m', label: '১ মাস' },
                { id: '1y', label: '১ বছর' },
                { id: 'all', label: 'All Time' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDemandRange(tab.id)}
                  className={`rounded-lg px-2.5 py-1 font-bold ${
                    demandRange === tab.id
                      ? 'bg-purple-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <select
              value={demandSort}
              onChange={(e) => setDemandSort(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
            >
              <option value="most">সবচেয়ে বেশি চাহিদা আগে</option>
              <option value="newest">তারিখ অনুযায়ী নতুন আগে</option>
            </select>
          </div>
          {filteredDemands.length === 0 ? (
            <p className="rounded-lg bg-white p-3 text-center text-xs text-slate-500">
              কোনো চাহিদা রেকর্ড নেই।
            </p>
          ) : (
            <div className="space-y-2">
              {filteredDemands.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-white p-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {req.part_name}{' '}
                      <span className="ml-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-extrabold text-purple-800">
                        {req.displayCount} বার
                      </span>
                    </p>
                    <p className="text-slate-500">
                      {shopFeatures.enableBikeModel
                        ? `মডেল: ${req.bike_model || 'Universal'}`
                        : req.bike_model || 'General'}
                      {req.notes ? ` • ${req.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleIncrementDemand(req)}
                      className="inline-flex items-center gap-0.5 rounded-lg bg-purple-600 px-2.5 py-1.5 font-bold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> ১ জন
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveDemandToInventoryForm(req)}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-bold text-blue-700"
                    >
                      {labels.demandMoveBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDemand(req)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <form
        ref={addFormRef}
        onSubmit={handleAddPart}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <PackagePlus className="h-4 w-4 text-blue-600" />
            <span>{labels.addHeading}</span>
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

        {shopFeatures.enableWeightBilling && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2">
            <span className="text-xs font-bold text-amber-950">
              জিনিসের ধরন:
            </span>
            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, unit_type: 'piece' }))}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                form.unit_type !== 'weight'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'border border-amber-300 bg-white text-slate-700'
              }`}
            >
              পিস / প্যাকেট (pcs)
            </button>
            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, unit_type: 'weight' }))}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                form.unit_type === 'weight'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'border border-amber-300 bg-white text-amber-950'
              }`}
            >
              ওজন (kg / গ্রাম)
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            placeholder={labels.namePlaceholder}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({ ...prev, name: toTitleCase(e.target.value) }))
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder={labels.codePlaceholder}
              value={form.barcode}
              onChange={(e) => setForm({ ...form, barcode: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={startingCamera}
              onClick={scanning ? stopScanner : startScanner}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 text-xs font-semibold text-slate-700"
            >
              {scanning ? (
                <>
                  <X className="h-4 w-4" /> বন্ধ
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4 text-blue-600" />{' '}
                  {startingCamera ? 'খুলছে...' : 'স্ক্যান'}
                </>
              )}
            </button>
          </div>
        </div>

        {scanning && (
          <div className="overflow-hidden rounded-lg border border-blue-200 bg-slate-950 p-2">
            {startingCamera && (
              <p className="py-2 text-center text-xs text-slate-300">
                বারকোড ক্যামেরা চালু হচ্ছে...
              </p>
            )}
            <div id={scannerContainerId} className="min-h-[200px] w-full" />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input
            type="text"
            placeholder={labels.categoryPlaceholder}
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({
                ...prev,
                category: toTitleCase(e.target.value) || 'General',
              }))
            }
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="text"
            placeholder={labels.codeSkuPlaceholder}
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
          {shopFeatures.enableBikeModel && (
            <input
              type="text"
              placeholder="বাইক মডেল"
              value={form.bike_model}
              onChange={(e) => setForm({ ...form, bike_model: e.target.value })}
              onBlur={(e) =>
                setForm((prev) => ({
                  ...prev,
                  bike_model: toTitleCase(e.target.value),
                }))
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          )}
          <input
            type="text"
            placeholder={labels.brandPlaceholder}
            value={form.brand}
            onChange={(e) => setForm({ ...form, brand: e.target.value })}
            onBlur={(e) =>
              setForm((prev) => ({ ...prev, brand: toTitleCase(e.target.value) }))
            }
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableRackLocation && (
            <input
              type="text"
              placeholder="র‍্যাক লোকেশন"
              value={form.rack_location}
              onChange={(e) =>
                setForm({ ...form, rack_location: e.target.value })
              }
              onBlur={(e) =>
                setForm((prev) => ({
                  ...prev,
                  rack_location: toTitleCase(e.target.value),
                }))
              }
              className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
            placeholder={isWeightForm ? 'কেনা দাম (প্রতি kg)' : 'কেনা দাম (প্রতি পিস)'}
            value={form.cost_price}
            onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="number"
            step="0.01"
            placeholder={
              isWeightForm
                ? `${labels.retailLabel} (প্রতি kg)`
                : labels.retailLabel
            }
            value={form.retail_price}
            onChange={(e) => setForm({ ...form, retail_price: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableMechanicRate && (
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
          )}
          <input
            type="number"
            step="0.01"
            placeholder={
              isWeightForm
                ? `${labels.minRetailLabel} (প্রতি kg)`
                : labels.minRetailLabel
            }
            value={form.min_retail_price}
            onChange={(e) =>
              setForm({ ...form, min_retail_price: e.target.value })
            }
            className="rounded-lg border border-blue-300 bg-blue-50/40 px-2.5 py-2 text-sm"
          />
          {shopFeatures.enableMechanicRate && (
            <input
              type="number"
              step="0.01"
              placeholder="সর্বনিম্ন Mechanic দাম"
              value={form.min_mechanic_price}
              onChange={(e) =>
                setForm({ ...form, min_mechanic_price: e.target.value })
              }
              className="rounded-lg border border-emerald-300 bg-emerald-50/40 px-2.5 py-2 text-sm"
            />
          )}
          <input
            type="number"
            step={isWeightForm ? '0.001' : '1'}
            placeholder={isWeightForm ? 'স্টক (kg)' : 'স্টক সংখ্যা (পিস)'}
            value={form.stock_qty}
            onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
          <input
            type="number"
            step={isWeightForm ? '0.01' : '1'}
            placeholder={isWeightForm ? 'কম স্টক সীমা (kg)' : 'কম স্টক সীমা (min)'}
            value={form.min_stock}
            onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
            className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving || !shopId}
          className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'সেভ হচ্ছে...' : 'সেভ করো'}
        </button>
      </form>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={labels.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyLowStock((p) => !p)}
            className={`rounded-xl border px-3 py-2 text-xs font-bold ${
              onlyLowStock
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-slate-300 bg-white text-slate-700'
            }`}
          >
            শুধু কম স্টক ({lowStockCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-transparent font-semibold text-slate-700 focus:outline-none"
            >
              <option value="recent">সাজান: নতুন আগে</option>
              <option value="alpha">A → Z</option>
              {shopFeatures.enableBikeModel && (
                <option value="model">বাইক মডেল অনুযায়ী</option>
              )}
              <option value="category">ক্যাটাগরি পরপর</option>
              <option value="low_first">কম স্টক আগে</option>
            </select>
          </div>
          {shopFeatures.enableBikeModel && (
            <select
              value={selectedModelFilter}
              onChange={(e) => setSelectedModelFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">সব বাইক মডেল</option>
              {uniqueBikeModels
                .filter((m) => m !== 'ALL')
                .map((m) => (
                  <option key={m} value={m}>
                    মডেল: {m}
                  </option>
                ))}
            </select>
          )}
        </div>
      </div>

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">লোড হচ্ছে...</p>
      ) : filteredParts.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {labels.emptyText}
        </p>
      ) : (
        <div className="space-y-2.5">
          {filteredParts.map((part) => {
            const isLow = part.displayStock <= part.displayMin;
            const isEditing = editingId === part.id;
            const inWishlist = toOrderList.some((x) => x.partId === part.id);
            const isWeight = part.unitType === 'weight';
            const stepDelta = isWeight ? 0.5 : 1;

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
                      {isWeight && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          kg
                        </span>
                      )}
                      {isLow && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          Low Stock
                        </span>
                      )}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {part.displayCategory}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {part.displayStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      কোড: {part.displayCode}
                      {shopFeatures.enableBikeModel
                        ? ` | মডেল: ${part.displayModel}`
                        : ''}
                      {` | ব্র্যান্ড: ${part.displayBrand}`}
                      {shopFeatures.enableRackLocation
                        ? ` | র‍্যাক: ${part.displayRack}`
                        : ''}
                    </p>
                    <p className="text-xs text-slate-500">
                      কেনা: ₹{part.displayCost} | {labels.retailLabel}: ₹
                      {part.displayRetail}
                      {isWeight ? '/kg' : ''} (Min ₹{part.displayMinRetail})
                      {shopFeatures.enableMechanicRate
                        ? ` | Mechanic: ₹${part.displayMechanic} (Min ₹${part.displayMinMechanic})`
                        : ''}{' '}
                      | min: {part.displayMin}
                      {isWeight ? 'kg' : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isStrictOwnerRole && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingId(null) : startEditingPart(part)
                          }
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustStock(part, -stepDelta)}
                          className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <span className="min-w-[2.5rem] text-center text-sm font-bold">
                      {part.displayStock}
                      {isWeight ? 'kg' : ''}
                    </span>
                    {isStrictOwnerRole && (
                      <button
                        type="button"
                        onClick={() => handleAdjustStock(part, stepDelta)}
                        className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canDeleteAsOwner && (
                      <button
                        type="button"
                        onClick={() => handleRequestDeletePart(part)}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isStrictOwnerRole && isEditing && (
                  <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50/50 p-2.5">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="নাম"
                        value={editForm.name}
                        onChange={(e) =>
                          setEditForm({ ...editForm, name: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            name: toTitleCase(e.target.value),
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="ক্যাটাগরি"
                        value={editForm.category}
                        onChange={(e) =>
                          setEditForm({ ...editForm, category: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            category: toTitleCase(e.target.value) || 'General',
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {shopFeatures.enableBikeModel && (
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
                          onBlur={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              bike_model: toTitleCase(e.target.value),
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="text"
                        placeholder="ব্র্যান্ড"
                        value={editForm.brand}
                        onChange={(e) =>
                          setEditForm({ ...editForm, brand: e.target.value })
                        }
                        onBlur={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            brand: toTitleCase(e.target.value),
                          }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      {shopFeatures.enableRackLocation && (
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
                          onBlur={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              rack_location: toTitleCase(e.target.value),
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      )}
                      {shopFeatures.enableWeightBilling && (
                        <select
                          value={editForm.unit_type}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              unit_type: e.target.value,
                            })
                          }
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-bold text-amber-950"
                        >
                          <option value="piece">পিস (pcs)</option>
                          <option value="weight">ওজন (kg)</option>
                        </select>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                        placeholder={isWeightEdit ? 'কেনা/kg' : 'কেনা'}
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
                        placeholder={
                          isWeightEdit
                            ? `${labels.retailLabel}/kg`
                            : labels.retailLabel
                        }
                        value={editForm.retail_price}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            retail_price: e.target.value,
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      />
                      {shopFeatures.enableMechanicRate && (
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
                      )}
                      <input
                        type="number"
                        step="0.01"
                        placeholder={isWeightEdit ? 'Min/kg' : 'Min Retail'}
                        value={editForm.min_retail_price}
                        onChange={(e) =>
                          setEditForm({
                            ...editForm,
                            min_retail_price: e.target.value,
                          })
                        }
                        className="rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-xs"
                      />
                      {shopFeatures.enableMechanicRate && (
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Min Mechanic"
                          value={editForm.min_mechanic_price}
                          onChange={(e) =>
                            setEditForm({
                              ...editForm,
                              min_mechanic_price: e.target.value,
                            })
                          }
                          className="rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs"
                        />
                      )}
                      <input
                        type="number"
                        step={isWeightEdit ? '0.001' : '1'}
                        placeholder={isWeightEdit ? 'স্টক (kg)' : 'স্টক'}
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
                        step="0.01"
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
                        onClick={() => {
                          setCalcTarget('edit');
                          setCalcOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-blue-700"
                      >
                        <Calculator className="h-3.5 w-3.5" /> ক্যালকুলেটর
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
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <Save className="h-3.5 w-3.5" />{' '}
                        {updatingId === part.id ? 'সেভ হচ্ছে...' : 'আপডেট সেভ করো'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    onClick={() => handleAddToOrderList(part)}
                    disabled={inWishlist}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                      inWishlist
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />{' '}
                    {inWishlist ? 'অর্ডার লিস্টে আছে' : 'অর্ডার দিতে হবে'}
                  </button>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0.001"
                      step={isWeight ? '0.001' : '1'}
                      placeholder={isWeight ? 'kg' : 'অর্ডার পিস'}
                      value={orderQtyMap[part.id] ?? ''}
                      onChange={(e) =>
                        setOrderQtyMap((prev) => ({
                          ...prev,
                          [part.id]: e.target.value,
                        }))
                      }
                      className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs font-bold"
                    />
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-bold text-slate-800">
                      খরচ: ₹
                      {Math.round(
                        part.displayCost * Number(orderQtyMap[part.id] || 0)
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePlaceOrder(part)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" /> অর্ডার দাও
                    </button>
                  </div>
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
          description={`"${partToDelete.name || partToDelete.part_name}" আইটেমটি ডিলিট করতে চাইলে তোমার Owner পাসওয়ার্ড লিখো।`}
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
                <h3 className="text-base font-bold text-slate-900">
                  MRP ডিসকাউন্ট ক্যালকুলেটর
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
                  step="1"
                  autoFocus
                  placeholder="যেমন: 1000"
                  value={calcMrp}
                  onChange={(e) => setCalcMrp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div
                className={`grid gap-2 ${
                  shopFeatures.enableMechanicRate ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    কেনা ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcBuyPct}
                    onChange={(e) => setCalcBuyPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {labels.retailLabel} ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcRetailPct}
                    onChange={(e) => setCalcRetailPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Mechanic ছাড় (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={calcMechPct}
                      onChange={(e) => setCalcMechPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {labels.retailLabel} গ্যাপ ছাড় (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={calcRetailGapPct}
                    onChange={(e) => setCalcRetailGapPct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    সর্বোচ্চ ছাড় সীমা (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={calcRetailMaxCap}
                    onChange={(e) => setCalcRetailMaxCap(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
                {shopFeatures.enableMechanicRate && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Mechanic লাভ ছাড় (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={calcMechProfitPct}
                        onChange={(e) => setCalcMechProfitPct(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Mechanic সর্বোচ্চ টাকা সীমা (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={calcMechMaxCap}
                        onChange={(e) => setCalcMechMaxCap(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </>
                )}
              </div>

              <div
                className={`grid gap-2 rounded-xl bg-slate-50 p-2.5 text-center ${
                  shopFeatures.enableMechanicRate ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500">কেনা দাম</p>
                  <p className="text-sm font-extrabold text-slate-900">
                    ₹{calcCost}
                  </p>
                  <button
                    type="button"
                    onClick={() => applySingleCalcValue('cost_price', calcCost)}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    বসান (Apply)
                  </button>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-slate-500">{labels.retailLabel}</p>
                  <p className="text-sm font-extrabold text-blue-700">
                    ₹{calcRetail}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      applySingleCalcValue('retail_price', calcRetail)
                    }
                    className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-50"
                  >
                    বসান (Apply)
                  </button>
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-500">Mechanic দাম</p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      ₹{calcMech}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        applySingleCalcValue('mechanic_price', calcMech)
                      }
                      className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
                    >
                      বসান (Apply)
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5 rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    {labels.minRetailLabel}: ₹{calcMinRetail}{' '}
                    <span className="font-normal text-slate-600">
                      (সর্বনিম্ন লাভ: ₹{calcMinRetailMargin})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      applySingleCalcValue('min_retail_price', calcMinRetail)
                    }
                    className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100"
                  >
                    বসান (Apply)
                  </button>
                </div>
                {shopFeatures.enableMechanicRate && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      সর্বনিম্ন Mechanic দাম: ₹{calcMinMech}{' '}
                      <span className="font-normal text-slate-600">
                        (সর্বনিম্ন লাভ: ₹{calcMinMechMargin})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        applySingleCalcValue('min_mechanic_price', calcMinMech)
                      }
                      className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      বসান (Apply)
                    </button>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCalcOpen(false)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="button"
                  onClick={applyAllCalcValues}
                  className="flex-1 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  সব দাম বসান (Apply All)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
