import React, { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Store,
  Globe,
  IndianRupee,
  Printer,
  ScanBarcode,
} from 'lucide-react';
import { supabase } from '../config/supabase';

const PRESETS = {
  bike_parts: {
    label: 'Bike Spare Parts',
    features: {
      fast_selection: false,
      enable_weight_billing: false,
      enable_pack_billing: false,
      enable_mechanic_rate: true,
      enable_bike_model: true,
      enable_rack_location: true,
    },
  },
  grocery: {
    label: 'Grocery / Kirana',
    features: {
      fast_selection: true,
      enable_weight_billing: true,
      enable_pack_billing: true,
      enable_mechanic_rate: false,
      enable_bike_model: false,
      enable_rack_location: false,
    },
  },
  stationery: {
    label: 'Stationery / Book Shop',
    features: {
      fast_selection: true,
      enable_weight_billing: true,
      enable_pack_billing: true,
      enable_mechanic_rate: false,
      enable_bike_model: false,
      enable_rack_location: true,
    },
  },
};

const FEATURE_OPTIONS = [
  {
    key: 'enable_weight_billing',
    label: 'ওজনভিত্তিক বিলিং (kg / গ্রাম)',
    desc: 'আলু, পেঁয়াজ, চাল, ডাল বা ওজনের খাতা বিক্রির জন্য',
  },
  {
    key: 'enable_pack_billing',
    label: 'পেটি / প্যাকেট / ট্রে / বস্তা বিক্রি',
    desc: 'যেমন: ১ ট্রে ডিম = ৩০ পিস, ১ বস্তা চাল = ২৫ kg',
  },
  {
    key: 'fast_selection',
    label: 'ফাস্ট সিলেক্ট (বড় বাটনে ১-ক্লিক)',
    desc: 'POS স্ক্রিনে স্টার দেওয়া আইটেমগুলো বড় কার্ডে দেখাবে',
  },
  {
    key: 'enable_rack_location',
    label: 'র‍্যাক / তাক লোকেশন',
    desc: 'কোন মাল কোন তাকে আছে লিখে রাখার জন্য',
  },
  {
    key: 'enable_mechanic_rate',
    label: 'মেকানিক / পাইকারি আলাদা রেট',
    desc: 'সাধারণ ও মেকানিক কাস্টমারের আলাদা দাম রাখতে',
  },
  {
    key: 'enable_bike_model',
    label: 'বাইক মডেল ফিল্ড',
    desc: 'কোন বাইকের পার্টস সেটা লিখে রাখার জন্য',
  },
];

function normalizeType(rawType) {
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
  if (val === 'bike_parts' || val === 'spare_parts') return 'bike_parts';
  return 'bike_parts';
}

function getInitialSettings(shop, typeKey) {
  const base = PRESETS[typeKey]?.features || PRESETS.bike_parts.features;
  const saved =
    shop?.features && typeof shop.features === 'object' ? shop.features : {};

  return {
    fast_selection: Boolean(saved.fast_selection ?? base.fast_selection),
    enable_weight_billing: Boolean(
      saved.enable_weight_billing ?? base.enable_weight_billing
    ),
    enable_pack_billing: Boolean(
      saved.enable_pack_billing ?? base.enable_pack_billing
    ),
    enable_mechanic_rate: Boolean(
      saved.enable_mechanic_rate ?? base.enable_mechanic_rate
    ),
    enable_bike_model: Boolean(
      saved.enable_bike_model ?? base.enable_bike_model
    ),
    enable_rack_location: Boolean(
      saved.enable_rack_location ?? base.enable_rack_location
    ),

    catalog_enabled: saved.catalog_enabled !== false,
    catalog_orders_enabled: saved.catalog_orders_enabled !== false,
    catalog_show_prices: saved.catalog_show_prices !== false,
    catalog_show_stock_qty: Boolean(saved.catalog_show_stock_qty),

    catalog_advance_mode: ['off', 'min_amount', 'all'].includes(
      saved.catalog_advance_mode
    )
      ? saved.catalog_advance_mode
      : 'off',
    catalog_advance_min_order: String(saved.catalog_advance_min_order ?? 500),
    catalog_advance_type:
      saved.catalog_advance_type === 'percent' ? 'percent' : 'fixed',
    catalog_advance_value: String(saved.catalog_advance_value ?? 50),
    shop_upi_id: String(saved.shop_upi_id || ''),

    default_print_size: ['58mm', '80mm', 'thermal_png', 'rawbt'].includes(
      saved.default_print_size
    )
      ? saved.default_print_size
      : '58mm',
    auto_print_after_bill: Boolean(saved.auto_print_after_bill),
    barcode_scanner_mode:
      saved.barcode_scanner_mode === 'usb_bt_scanner'
        ? 'usb_bt_scanner'
        : 'phone_camera',
  };
}

export default function ShopSettingsModal({ shop, onClose, onSaved }) {
  const initialType = normalizeType(shop?.business_type);
  const [activeTab, setActiveTab] = useState('shop');
  const [businessType, setBusinessType] = useState(initialType);
  const [settings, setSettings] = useState(() =>
    getInitialSettings(shop, initialType)
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const nextType = normalizeType(shop?.business_type);
    setBusinessType(nextType);
    setSettings(getInitialSettings(shop, nextType));
  }, [shop]);

  if (!shop?.id) return null;

  const handleSelectPreset = (nextKey) => {
    setBusinessType(nextKey);
    const presetFeatures =
      PRESETS[nextKey]?.features || PRESETS.bike_parts.features;
    setSettings((prev) => ({ ...prev, ...presetFeatures }));
  };

  const handleToggle = (key) => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    setSaving(true);
    setErr('');

    const payloadFeatures = {
      ...(shop.features || {}),
      ...settings,
      catalog_advance_min_order: Math.max(
        0,
        Number(settings.catalog_advance_min_order || 0)
      ),
      catalog_advance_value: Math.max(
        0,
        Number(settings.catalog_advance_value || 0)
      ),
      shop_upi_id: String(settings.shop_upi_id || '').trim(),
    };

    if (
      payloadFeatures.catalog_advance_mode !== 'off' &&
      !payloadFeatures.shop_upi_id
    ) {
      setSaving(false);
      setActiveTab('payment');
      setErr('অগ্রিম পেমেন্ট চালু করতে আগে দোকানের UPI ID দিন।');
      return;
    }

    const { data: updatedRows, error } = await supabase
      .from('shops')
      .update({
        business_type: businessType,
        features: payloadFeatures,
      })
      .eq('id', shop.id)
      .select('id, business_type, features');

    setSaving(false);
    if (error) {
      setErr(error.message || 'সেটিং সেভ করা যায়নি');
      return;
    }
    if (!updatedRows || updatedRows.length === 0) {
      setErr('সেভ করার অনুমতি নেই (শুধু এই দোকানের Owner বদলাতে পারবে)।');
      return;
    }
    await onSaved?.(updatedRows[0]);
    onClose?.();
  };

  const tabs = [
    { id: 'shop', label: 'দোকান', icon: Store },
    { id: 'catalog', label: 'ক্যাটালগ', icon: Globe },
    { id: 'payment', label: 'পেমেন্ট', icon: IndianRupee },
    { id: 'devices', label: 'ডিভাইস', icon: Printer },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                দোকান সেটিংস (Owner)
              </h3>
              <p className="text-[11px] text-slate-500">{shop.name}</p>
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

        <div className="grid grid-cols-4 gap-1 border-b border-slate-100 bg-slate-50 p-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-bold transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'shop' && (
            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-bold text-slate-600">
                  দোকানের ধরন বাছুন
                </p>
                <div className="space-y-2">
                  {Object.entries(PRESETS).map(([key, cfg]) => (
                    <label
                      key={key}
                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 text-sm font-semibold ${
                        businessType === key
                          ? 'border-blue-600 bg-blue-50 text-blue-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{cfg.label}</span>
                      <input
                        type="radio"
                        name="shop_type"
                        checked={businessType === key}
                        onChange={() => handleSelectPreset(key)}
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="mb-2 text-xs font-bold text-slate-600">
                  এই দোকানের ফিচারগুলো অন/অফ করুন
                </p>
                <div className="space-y-2">
                  {FEATURE_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                        settings[opt.key]
                          ? 'border-emerald-300 bg-emerald-50/50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(settings[opt.key])}
                        onChange={() => handleToggle(opt.key)}
                        className="mt-0.5 h-4 w-4 accent-emerald-600"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-slate-500">{opt.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'catalog' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                কাস্টমাররা <strong>/catalog/{shop.slug || 'link'}</strong> দিয়ে ঢুকে কী
                কী দেখতে ও করতে পারবে তা ঠিক করুন।
              </p>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${
                  settings.catalog_enabled
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-rose-200 bg-rose-50/40'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings.catalog_enabled)}
                  onChange={() => handleToggle('catalog_enabled')}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    কাস্টমার ক্যাটালগ চালু রাখুন
                  </p>
                  <p className="text-[11px] text-slate-500">
                    বন্ধ করলে কাস্টমারদের শুধু ফোন ও WhatsApp বাটন দেখাবে।
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${
                  settings.catalog_orders_enabled
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings.catalog_orders_enabled)}
                  onChange={() => handleToggle('catalog_orders_enabled')}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    অনলাইন অর্ডার নেওয়া চালু রাখুন
                  </p>
                  <p className="text-[11px] text-slate-500">
                    বন্ধ করলে শুধু স্টক দেখা যাবে, অর্ডার কার্ট বন্ধ থাকবে।
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${
                  settings.catalog_show_prices
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings.catalog_show_prices)}
                  onChange={() => handleToggle('catalog_show_prices')}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    ক্যাটালগে দাম দেখান
                  </p>
                  <p className="text-[11px] text-slate-500">
                    চালু থাকলে কাস্টমার দাম ও <strong>₹ → ওজন</strong> ক্যালকুলেটর দেখবে।
                  </p>
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 ${
                  settings.catalog_show_stock_qty
                    ? 'border-amber-300 bg-amber-50/60'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings.catalog_show_stock_qty)}
                  onChange={() => handleToggle('catalog_show_stock_qty')}
                  className="mt-0.5 h-4 w-4 accent-amber-600"
                />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    ক্যাটালগে সব আইটেমের সঠিক স্টক সংখ্যা দেখান
                  </p>
                  <p className="text-[11px] text-slate-500">
                    বন্ধ রাখাই ভালো—তাহলে শুধু <strong>In Stock / Low Stock</strong> দেখাবে।
                    নির্দিষ্ট কোনো আইটেমে দেখাতে চাইলে <strong>Stock/Parts</strong> ফর্মে
                    আলাদা টিক দিতে পারবেন।
                  </p>
                </div>
              </label>
            </div>
          )}

          {activeTab === 'payment' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
                <label className="mb-1 block text-xs font-bold text-slate-800">
                  দোকানের UPI ID (যেকোনো সময় যোগ বা পরিবর্তন করুন)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: 9830012345@ybl"
                  value={settings.shop_upi_id}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      shop_upi_id: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <p className="mt-1.5 text-[11px] text-slate-600">
                  এটা শুধু টাকা পাওয়ার ঠিকানা—কখনোই UPI PIN বা OTP এখানে লিখবেন না।
                </p>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-bold text-slate-700">
                  ভুয়ো অর্ডার আটকাতে UPI অগ্রিম পেমেন্ট
                </p>
                <div className="space-y-2">
                  {[
                    {
                      id: 'off',
                      title: 'অগ্রিম লাগবে না (অফ)',
                      desc: 'সবাই সরাসরি অর্ডার পাঠাতে পারবে',
                    },
                    {
                      id: 'min_amount',
                      title: 'শুধু বড় অর্ডারে অগ্রিম নিন',
                      desc: 'নির্দিষ্ট টাকার বেশি অর্ডার হলে UPI অগ্রিম চাইবে',
                    },
                    {
                      id: 'all',
                      title: 'সব অনলাইন অর্ডারে অগ্রিম নিন',
                      desc: 'প্রতিটি অর্ডারেই কিছু টাকা অগ্রিম দিতে হবে',
                    },
                  ].map((opt) => (
                    <label
                      key={opt.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${
                        settings.catalog_advance_mode === opt.id
                          ? 'border-blue-600 bg-blue-50'
                          : 'border-slate-200'
                      }`}
                    >
                      <input
                        type="radio"
                        name="advance_mode"
                        checked={settings.catalog_advance_mode === opt.id}
                        onChange={() =>
                          setSettings((p) => ({
                            ...p,
                            catalog_advance_mode: opt.id,
                          }))
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {opt.title}
                        </p>
                        <p className="text-[11px] text-slate-500">{opt.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {settings.catalog_advance_mode !== 'off' && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  {settings.catalog_advance_mode === 'min_amount' && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        কত টাকার বেশি অর্ডারে অগ্রিম লাগবে? (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={settings.catalog_advance_min_order}
                        onChange={(e) =>
                          setSettings((p) => ({
                            ...p,
                            catalog_advance_min_order: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        অগ্রিমের ধরন
                      </label>
                      <select
                        value={settings.catalog_advance_type}
                        onChange={(e) =>
                          setSettings((p) => ({
                            ...p,
                            catalog_advance_type: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      >
                        <option value="fixed">ফিক্সড টাকা (₹)</option>
                        <option value="percent">শতকরা (%)</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        {settings.catalog_advance_type === 'percent'
                          ? 'কত শতাংশ (%)'
                          : 'কত টাকা (₹)'}
                      </label>
                      <input
                        type="number"
                        min="1"
                        max={
                          settings.catalog_advance_type === 'percent'
                            ? 100
                            : undefined
                        }
                        value={settings.catalog_advance_value}
                        onChange={(e) =>
                          setSettings((p) => ({
                            ...p,
                            catalog_advance_value: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'devices' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Printer className="h-4 w-4 text-blue-600" />
                  প্রিন্টার সেটআপ
                </p>
                {[
                  {
                    id: '58mm',
                    title: '58mm থার্মাল প্রিন্টার (USB / WiFi)',
                    desc: 'ছোট POS রোল প্রিন্টারের জন্য',
                  },
                  {
                    id: '80mm',
                    title: '80mm থার্মাল / বড় A4 প্রিন্টার',
                    desc: 'বড় POS বা সাধারণ অফিস প্রিন্টারের জন্য',
                  },
                  {
                    id: 'thermal_png',
                    title: 'SEZNIK / মিনি পকেট প্রিন্টার (সাদা-কালো PNG)',
                    desc: 'মোবাইল প্রিন্টার অ্যাপে পাঠিয়ে প্রিন্ট করার জন্য',
                  },
                  {
                    id: 'rawbt',
                    title: 'Bluetooth ESC/POS প্রিন্টার (RawBT)',
                    desc: 'Android-এ RawBT অ্যাপ দিয়ে ১-ক্লিক প্রিন্ট',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${
                      settings.default_print_size === opt.id
                        ? 'border-blue-600 bg-blue-50'
                        : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="default_print_size"
                      checked={settings.default_print_size === opt.id}
                      onChange={() =>
                        setSettings((p) => ({
                          ...p,
                          default_print_size: opt.id,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {opt.title}
                      </p>
                      <p className="text-[11px] text-slate-500">{opt.desc}</p>
                    </div>
                  </label>
                ))}

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.auto_print_after_bill)}
                    onChange={() => handleToggle('auto_print_after_bill')}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      বিল সেভ হলেই অটো প্রিন্ট খুলুন
                    </p>
                    <p className="text-[11px] text-slate-500">
                      USB / WiFi প্রিন্টার লাগালে অন করে রাখবেন
                    </p>
                  </div>
                </label>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <ScanBarcode className="h-4 w-4 text-emerald-600" />
                  বারকোড স্ক্যানার মোড
                </p>
                {[
                  {
                    id: 'phone_camera',
                    title: 'মোবাইল ক্যামেরা / ছবি স্ক্যান',
                    desc: 'আলাদা স্ক্যানার ছাড়াই ফোন দিয়ে স্ক্যান',
                  },
                  {
                    id: 'usb_bt_scanner',
                    title: 'USB / Bluetooth বারকোড স্ক্যানার (Plug & Play)',
                    desc: 'স্ক্যান করলে অটো সার্চ হয়ে ১ ক্লিকে কার্টে যোগ হবে',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 ${
                      settings.barcode_scanner_mode === opt.id
                        ? 'border-emerald-600 bg-emerald-50'
                        : 'border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="barcode_scanner_mode"
                      checked={settings.barcode_scanner_mode === opt.id}
                      onChange={() =>
                        setSettings((p) => ({
                          ...p,
                          barcode_scanner_mode: opt.id,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {opt.title}
                      </p>
                      <p className="text-[11px] text-slate-500">{opt.desc}</p>
                    </div>
                  </label>
                ))}
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  টিপস: যেকোনো সাধারণ USB বা Bluetooth বারকোড স্ক্যানার ফোন/পিসিতে
                  লাগালেই কীবোর্ডের মতো কাজ করে—কোনো আলাদা ড্রাইভার লাগে না।
                </p>
              </div>
            </div>
          )}

          {err && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {err}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
