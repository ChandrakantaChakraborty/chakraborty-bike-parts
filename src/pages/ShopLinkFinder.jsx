import React, { useState } from 'react';
import { supabase } from '../config/supabase';
import { Search, Copy, Check } from 'lucide-react';

export default function ShopLinkFinder() {
  const [query, setQuery] = useState('');
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  async function handleSearch(e) {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;

    setLoading(true);
    setSearched(true);
    try {
      const { data, error } = await supabase
        .from('shops')
        .select('id, name, slug, phone, business_type')
        .ilike('name', `%${clean}%`)
        .limit(10);

      if (error) throw error;
      setShops(data || []);
    } catch {
      setShops([]);
    } finally {
      setLoading(false);
    }
  }

  function copyText(id, text) {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-lg font-bold text-slate-900">দোকানের লিংক খুঁজুন</h1>

      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="দোকানের নাম লিখুন..."
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white"
        >
          <Search className="h-4 w-4" /> খুঁজুন
        </button>
      </form>

      {loading && <p className="text-sm text-slate-500">খোঁজা হচ্ছে...</p>}

      {!loading && searched && shops.length === 0 && (
        <p className="rounded-xl border bg-white p-4 text-sm text-slate-500">
          এই নামে কোনো দোকান পাওয়া যায়নি।
        </p>
      )}

      <div className="space-y-3">
        {shops.map((s) => {
          const appUrl = `${origin}/app?shop=${s.slug}`;
          const catalogUrl = `${origin}/catalog/${s.slug}`;
          return (
            <div
              key={s.id}
              className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-slate-900">{s.name}</p>
                <span className="text-xs text-slate-500">{s.phone || 'No phone'}</span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                <span className="truncate">App: {appUrl}</span>
                <button
                  type="button"
                  onClick={() => copyText(`${s.id}-app`, appUrl)}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-900 px-2 py-1 font-bold text-white"
                >
                  {copiedId === `${s.id}-app` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  Copy
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                <span className="truncate">Catalog: {catalogUrl}</span>
                <button
                  type="button"
                  onClick={() => copyText(`${s.id}-cat`, catalogUrl)}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-700 px-2 py-1 font-bold text-white"
                >
                  {copiedId === `${s.id}-cat` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  Copy
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
