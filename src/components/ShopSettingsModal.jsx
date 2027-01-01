import React, { useState, useEffect } from 'react';
import { X, Store } from 'lucide-react';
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
    desc: 'POS স্ক্রিনে বড় লেখা কার্ড থেকে দ্রুত আইটেম যোগ',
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

function getInitialFeatures(shop, typeKey) {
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
  };
}

export default function ShopSettingsModal({ shop, onClose, onSaved }) {
  const initialType = normalizeType(shop?.business_type);
  const [businessType, setBusinessType] = useState(initialType);
  const [features, setFeatures] = useState(() =>
    getInitialFeatures(shop, initialType)
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const nextType = normalizeType(shop?.business_type);
    setBusinessType(nextType);
    setFeatures(getInitialFeatures(shop, nextType));
  }, [shop]);

  if (!shop?.id) return null;

  const handleSelectPreset = (nextKey) => {
    setBusinessType(nextKey);
    const presetFeatures =
      PRESETS[nextKey]?.features || PRESETS.bike_parts.features;
    setFeatures({ ...presetFeatures });
  };

  const handleToggleFeature = (key) => {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async () => {
    setSaving(true);
    setErr('');

    const { data: updatedRows, error } = await supabase
      .from('shops')
      .update({
        business_type: businessType,
        features: { ...(shop.features || {}), ...features },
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              দোকানের ধরন ও ফিচার সেটিংস
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">
          <p className="mb-2 text-xs font-bold text-slate-600">
            ১. দোকানের ধরন বাছুন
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

        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="mb-1 text-xs font-bold text-slate-600">
            ২. এই দোকানের কোন কোন অপশন লাগবে (নিজে টিক দিন)
          </p>
          <p className="mb-2.5 text-[11px] text-slate-500">
            দোকানের ধরন বদলালে ডিফল্ট টিক অটো বসে—তারপর নিজের দরকারমতো অন/অফ করুন।
          </p>
          <div className="space-y-2">
            {FEATURE_OPTIONS.map((opt) => (
              <label
                key={opt.key}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                  features[opt.key]
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(features[opt.key])}
                  onChange={() => handleToggleFeature(opt.key)}
                  className="mt-0.5 h-4 w-4 accent-emerald-600"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">{opt.label}</p>
                  <p className="text-[11px] text-slate-500">{opt.desc}</p>
                </div>
              </label>
            ))}
          </div>
        </div>

        {err && (
          <p className="mt-3 text-xs font-semibold text-rose-600">{err}</p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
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
