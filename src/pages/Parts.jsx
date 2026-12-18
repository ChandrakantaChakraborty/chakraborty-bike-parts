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
  bike_model: 'Universal',
  brand: 'Generic',
  rack_location: 'Main Rack',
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

    const partName = form.name.trim();
    if (!partName) {
      setError('পার্টসের নাম লিখতে হবে।');
      return;
    }

    setSaving(true
