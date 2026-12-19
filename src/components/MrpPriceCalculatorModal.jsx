import React, { useEffect, useState } from 'react';
import { Calculator, X, Copy, Check } from 'lucide-react';

export default function MrpPriceCalculatorModal({
  isOpen,
  onClose,
  initialMrp = '',
}) {
  const [mrp, setMrp] = useState(initialMrp ? String(initialMrp) : '');
  const [buyDiscount, setBuyDiscount] = useState('40');
  const [retailDiscount, setRetailDiscount] = useState('33');
  const [mechanicDiscount, setMechanicDiscount] = useState('35');
  const [roundNearest, setRoundNearest] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    if (isOpen && initialMrp) {
      setMrp(String(initialMrp));
    }
  }, [isOpen, initialMrp]);

  if (!isOpen) return null;

  const mrpNum = Math.max(0, Number(mrp) || 0);
  const buyPct = Math.min(100, Math.max(0, Number(buyDiscount) || 0));
  const retailPct = Math.min(100, Math.max(0, Number(retailDiscount) || 0));
  const mechPct = Math.min(100, Math.max(0, Number(mechanicDiscount) || 0));

  const formatPrice = (val) => {
    if (roundNearest) return Math.round(val);
    return Number(val.toFixed(2));
  };

  const calculatedCost = formatPrice(mrpNum * (1 - buyPct / 100));
  const calculatedRetail = formatPrice(mrpNum * (1 - retailPct / 100));
  const calculatedMechanic = formatPrice(mrpNum * (1 - mechPct / 100));
  const marginPerPiece = Number((calculatedRetail - calculatedCost).toFixed(2));

  const handleCopy = async (key, value) => {
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1200);
    } catch {
      // clipboard ব্লক থাকলে শুধু দেখাবে, ফর্মে কিছু বসবে না
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">
              MRP ডিসকাউন্ট ক্যালকুলেটর (শুধু হিসাব)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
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
              step="0.01"
              autoFocus
              placeholder="যেমন: 1000"
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                কেনা ছাড় (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={buyDiscount}
                onChange={(e) => setBuyDiscount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Retail ছাড় (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={retailDiscount}
                onChange={(e) => setRetailDiscount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Mechanic ছাড় (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={mechanicDiscount}
                onChange={(e) => setMechanicDiscount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={roundNearest}
              onChange={(e) => setRoundNearest(e.target.checked)}
              className="rounded border-slate-300"
            />
            পূর্ণ সংখ্যায় হিসাব দেখাও (Round figure)
          </label>

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
            <div className="space-y-1">
              <p className="text-[11px] text-slate-500">কেনা দাম</p>
              <p className="text-sm font-extrabold text-slate-900">
                ₹{calculatedCost}
              </p>
              <button
                type="button"
                onClick={() => handleCopy('cost', calculatedCost)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedKey === 'cost' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'cost' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] text-slate-500">Retail দাম</p>
              <p className="text-sm font-extrabold text-blue-700">
                ₹{calculatedRetail}
              </p>
              <button
                type="button"
                onClick={() => handleCopy('retail', calculatedRetail)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedKey === 'retail' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'retail' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] text-slate-500">Mechanic দাম</p>
              <p className="text-sm font-extrabold text-emerald-700">
                ₹{calculatedMechanic}
              </p>
              <button
                type="button"
                onClick={() => handleCopy('mech', calculatedMechanic)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedKey === 'mech' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedKey === 'mech' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            আনুমানিক লাভ (Retail − Cost):{' '}
            <strong
              className={
                marginPerPiece >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }
            >
              ₹{marginPerPiece}
            </strong>
          </p>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
}
