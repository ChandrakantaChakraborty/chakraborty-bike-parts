import React, { useState } from 'react';
import { X, Store } from 'lucide-react';
import { supabase } from '../config/supabase';

const PRESETS = {
  bike_parts: {
    label: 'Bike Spare Parts',
    features: {
      fast_selection: false,
      enable_weight_billing: false,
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
      enable_mechanic_rate: false,
      enable_bike_model: false,
      enable_rack_location: false,
    },
  },
  stationery: {
    label: 'Stationery / Book Shop',
    features: {
      fast_selection: true,
      enable_weight_billing: false,
      enable_mechanic_rate: false,
      enable_bike_model: false,
      enable_rack_location: true,
    },
  },
};

export default function ShopSettingsModal({ shop, onClose, onSaved }) {
  const [businessType, setBusinessType] = useState(
    shop?.business_type || 'bike_parts'
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  if (!shop?.id) return null;

  const handleSave = async () => {
    setSaving(true);
    setErr('');
    const preset = PRESETS[businessType] || PRESETS.bike_parts;

    const { error } = await supabase
      .from('shops')
      .update({
        business_type: businessType,
        features: { ...(shop.features || {}), ...preset.features },
      })
      .eq('id', shop.id);

    setSaving(false);
    if (error) {
      setErr(error.message || 'সেটিং সেভ করা যায়নি');
      return;
    }
    onSaved?.();
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              দোকানের ধরন (Shop Settings)
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-500">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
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
                onChange={() => setBusinessType(key)}
              />
            </label>
          ))}
        </div>

        {err && <p className="mt-2 text-xs font-semibold text-rose-600">{err}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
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
