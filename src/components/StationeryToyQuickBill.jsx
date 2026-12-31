import React, { useMemo, useState } from 'react';

export default function StationeryToyQuickBill({ shop, items = [], onAddToCart, onClose }) {
  const [selected, setSelected] = useState(items[0] || null);
  const [mode, setMode] = useState('weight'); // 'weight' | 'amount'
  const [weightVal, setWeightVal] = useState('500');
  const [weightUnit, setWeightUnit] = useState('g'); // 'g' | 'kg'
  const [amountVal, setAmountVal] = useState('');
  const [pcsQty, setPcsQty] = useState(1);
  const [note, setNote] = useState(''); // যেমন: 6V battery checked / Junior kit

  const isWeight = selected?.unit_type === 'weight';
  const ratePerKg = Number(selected?.price_per_kg || 0);

  const weightCalc = useMemo(() => {
    if (!selected || !isWeight || ratePerKg <= 0) {
      return { grams: 0, amount: 0, label: '0 g' };
    }
    if (mode === 'weight') {
      const n = parseFloat(weightVal) || 0;
      const grams = weightUnit === 'kg' ? n * 1000 : n;
      const amount = (grams / 1000) * ratePerKg;
      return {
        grams,
        amount: Number(amount.toFixed(2)),
        label: grams >= 1000 ? `${(grams / 1000).toFixed(2)} kg` : `${Math.round(grams)} g`,
      };
    }
    const amt = parseFloat(amountVal) || 0;
    const grams = (amt / ratePerKg) * 1000;
    return {
      grams,
      amount: Number(amt.toFixed(2)),
      label: grams >= 1000 ? `${(grams / 1000).toFixed(2)} kg` : `${Math.round(grams)} g`,
    };
  }, [selected, isWeight, ratePerKg, mode, weightVal, weightUnit, amountVal]);

  function handleAdd() {
    if (!selected) return;
    if (isWeight) {
      if (weightCalc.grams <= 0) return;
      onAddToCart({
        id: selected.id,
        shop_id: shop?.id,
        name: `${selected.name} (${weightCalc.label})${note ? ` - ${note}` : ''}`,
        unit_type: 'weight',
        grams: Math.round(weightCalc.grams),
        unit_price: weightCalc.amount,
        qty: 1,
      });
    } else {
      const qty = Math.max(1, Number(pcsQty) || 1);
      onAddToCart({
        id: selected.id,
        shop_id: shop?.id,
        name: `${selected.name}${note ? ` (${note})` : ''}`,
        unit_type: 'piece',
        unit_price: Number(selected.unit_price || selected.price || 0),
        qty,
      });
    }
    onClose?.();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 p-3">
      <div className="w-full max-w-3xl space-y-4 rounded-2xl bg-white p-4 shadow-2xl">
        <div className="flex items-center justify-between border-b pb-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {shop?.name || 'দোকান'} — Quick Select
            </h3>
            <p className="text-xs text-slate-500">Phone: {shop?.phone || 'N/A'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold"
          >
            বন্ধ
          </button>
        </div>

        <div className="grid max-h-56 grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-4">
          {items.map((item) => {
            const active = selected?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(item)}
                className={`flex flex-col items-center rounded-xl border p-2 text-center ${
                  active
                    ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-500/20'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <img
                  src={item.image_url || '/placeholder-item.png'}
                  alt={item.name}
                  className="h-16 w-16 rounded-lg object-cover bg-slate-100"
                />
                <span className="mt-1.5 text-sm font-bold text-slate-900">{item.name}</span>
                <span className="text-xs font-semibold text-blue-700">
                  {item.unit_type === 'weight'
                    ? `₹${item.price_per_kg}/kg`
                    : `₹${item.unit_price ?? item.price ?? 0}/pc`}
                </span>
              </button>
            );
          })}
        </div>

        {selected && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {isWeight ? (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('weight')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      mode === 'weight' ? 'bg-slate-900 text-white' : 'bg-white border'
                    }`}
                  >
                    kg/g → দাম
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('amount')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      mode === 'amount' ? 'bg-slate-900 text-white' : 'bg-white border'
                    }`}
                  >
                    দাম → kg/g
                  </button>
                </div>

                {mode === 'weight' ? (
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="any"
                      value={weightVal}
                      onChange={(e) => setWeightVal(e.target.value)}
                      className="w-full rounded-lg border bg-white px-3 py-2 text-sm font-semibold"
                    />
                    <select
                      value={weightUnit}
                      onChange={(e) => setWeightUnit(e.target.value)}
                      className="rounded-lg border bg-white px-3 py-2 text-sm font-bold"
                    >
                      <option value="g">গ্রাম (g)</option>
                      <option value="kg">কেজি (kg)</option>
                    </select>
                  </div>
                ) : (
                  <input
                    type="number"
                    step="any"
                    value={amountVal}
                    onChange={(e) => setAmountVal(e.target.value)}
                    placeholder="টাকার অঙ্ক লিখুন"
                    className="w-full rounded-lg border bg-white px-3 py-2 text-sm font-semibold"
                  />
                )}

                <div className="flex justify-between text-sm font-bold text-slate-900">
                  <span>ওজন: {weightCalc.label}</span>
                  <span>দাম: ₹{weightCalc.amount}</span>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-3">
                <label className="text-xs font-bold text-slate-700">পিস সংখ্যা:</label>
                <input
                  type="number"
                  min="1"
                  value={pcsQty}
                  onChange={(e) => setPcsQty(e.target.value)}
                  className="w-28 rounded-lg border bg-white px-3 py-1.5 text-sm font-bold"
                />
              </div>
            )}

            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="নোট (যেমন: Drone battery OK / Junior kit / Size M)"
              className="w-full rounded-lg border bg-white px-3 py-1.5 text-xs"
            />

            <button
              type="button"
              onClick={handleAdd}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
            >
              বিলে যোগ করুন
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
