import React, { useEffect, useState } from 'react';
import { Scale, X } from 'lucide-react';

export default function WeightPriceModal({
  part,
  ratePerKg,
  onClose,
  onConfirm,
}) {
  const safeRate = Math.max(0, Number(ratePerKg || 0));
  const availableKg = Number(part?.current_stock ?? part?.stock_qty ?? 0);

  const [weightKg, setWeightKg] = useState('1');
  const [amount, setAmount] = useState(safeRate ? String(safeRate) : '');
  const [lastEdited, setLastEdited] = useState('weight'); // 'weight' | 'amount'
  const [error, setError] = useState('');

  useEffect(() => {
    setWeightKg('1');
    setAmount(safeRate > 0 ? String(safeRate) : '');
    setLastEdited('weight');
    setError('');
  }, [part?.id, safeRate]);

  const handleWeightChange = (val) => {
    setError('');
    setLastEdited('weight');
    setWeightKg(val);

    const w = parseFloat(val);
    if (!Number.isFinite(w) || w <= 0 || safeRate <= 0) {
      setAmount('');
      return;
    }
    setAmount((w * safeRate).toFixed(2).replace(/\.00$/, ''));
  };

  const handleAmountChange = (val) => {
    setError('');
    setLastEdited('amount');
    setAmount(val);

    const amt = parseFloat(val);
    if (!Number.isFinite(amt) || amt <= 0 || safeRate <= 0) {
      setWeightKg('');
      return;
    }
    const w = amt / safeRate;
    setWeightKg(w.toFixed(3).replace(/\.?0+$/, ''));
  };

  const applyPresetKg = (kg) => {
    handleWeightChange(String(kg));
  };

  const parsedWeight = parseFloat(weightKg);
  const parsedAmount = parseFloat(amount);
  const gramsPreview =
    Number.isFinite(parsedWeight) && parsedWeight > 0
      ? `${Math.round(parsedWeight * 1000)} g`
      : '0 g';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      setError('সঠিক ওজন (kg) বা টাকা বসান।');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('সঠিক দাম বসান।');
      return;
    }
    if (availableKg > 0 && parsedWeight > availableKg) {
      setError(`স্টকে সর্বোচ্চ ${availableKg} kg আছে।`);
      return;
    }

    onConfirm({
      qty: Number(parsedWeight.toFixed(3)),
      unitPrice: safeRate,
      lineTotal: Number(parsedAmount.toFixed(2)),
      unitLabel: 'kg',
      calcMode: lastEdited,
    });
  };

  if (!part) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900">
                {part.part_name || part.name}
              </h3>
              <p className="text-xs font-semibold text-slate-500">
                রেট: ₹{safeRate}/kg • স্টক: {availableKg} kg
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {[0.1, 0.25, 0.5, 1, 2, 5].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyPresetKg(preset)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:border-amber-400 hover:bg-amber-50"
            >
              {preset < 1 ? `${preset * 1000}g` : `${preset}kg`}
            </button>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              ওজন (kg) — {gramsPreview}
            </label>
            <input
              type="number"
              step="0.001"
              min="0.001"
              value={weightKg}
              onChange={(e) => handleWeightChange(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2.5 text-base font-extrabold outline-none ${
                lastEdited === 'weight'
                  ? 'border-blue-600 bg-blue-50/40 text-blue-950'
                  : 'border-slate-300 text-slate-900'
              }`}
              placeholder="0.250"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              দাম (₹)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2.5 text-base font-extrabold outline-none ${
                lastEdited === 'amount'
                  ? 'border-emerald-600 bg-emerald-50/40 text-emerald-950'
                  : 'border-slate-300 text-slate-900'
              }`}
              placeholder="100"
            />
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            বাতিল
          </button>
          <button
            type="submit"
            className="flex-1 rounded-xl bg-blue-600 py-2.5 text-sm font-extrabold text-white hover:bg-blue-700"
          >
            কার্টে যোগ করুন
          </button>
        </div>
      </form>
    </div>
  );
}
