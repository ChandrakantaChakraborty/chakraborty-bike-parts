import React, { useState } from 'react';
import { supabase } from '../config/supabase';
import { Copy, Check, Store, ExternalLink } from 'lucide-react';

function makeSlug(name) {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') || `shop-${Date.now()}`
  );
}

export default function ShopRegister() {
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [shopType, setShopType] = useState('stationery_toys'); // 'spare_parts' | 'grocery' | 'stationery_toys'
  const [ownerEmail, setOwnerEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [createdShop, setCreatedShop] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setCreatedShop(null);

    if (!shopName.trim()) {
      setError('দোকানের নাম দিন।');
      return;
    }

    setLoading(true);
    try {
      const baseSlug = makeSlug(shopName);
      const uniqueSlug = `${baseSlug}-${Math.floor(100 + Math.random() * 900)}`;

      const { data, error: insertError } = await supabase
        .from('shops')
        .insert([
          {
            name: shopName.trim(),
            slug: uniqueSlug,
            phone: phone.trim() || null,
            address: address.trim() || null,
            business_type: shopType,
            catalog_enabled: true,
          },
        ])
        .select('id, name, slug, phone, business_type')
        .single();

      if (insertError) throw insertError;

      // Owner-এর email দেওয়া থাকলে profiles-এ ওই shop_id লিংক করার চেষ্টা
      if (ownerEmail.trim()) {
        await supabase
          .from('profiles')
          .update({ shop_id: data.id, role: 'owner' })
          .eq('email', ownerEmail.trim().toLowerCase());
      }

      setCreatedShop(data);
    } catch (err) {
      setError(err?.message || 'দোকান রেজিস্টার করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }

  function copyLink(key, url) {
    navigator.clipboard?.writeText(url);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  }

  const appUrl = createdShop ? `${origin}/app?shop=${createdShop.slug}` : '';
  const catalogUrl = createdShop ? `${origin}/catalog/${createdShop.slug}` : '';

  return (
    <div className="mx-auto max-w-xl space-y-5 p-4">
      <div className="flex items-center gap-2">
        <Store className="h-6 w-6 text-emerald-600" />
        <h1 className="text-lg font-bold text-slate-900">নতুন দোকান রেজিস্টার</h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-700">
            দোকানের নাম *
          </label>
          <input
            type="text"
            required
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="যেমন: আনন্দ খাতা ও খেলনা ঘর"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              ফোন নম্বর
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98XXXXXXXX"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              দোকানের ধরন
            </label>
            <select
              value={shopType}
              onChange={(e) => setShopType(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="stationery_toys">খাতা-বই, খেলনা ও স্পোর্টস</option>
              <option value="grocery">মুদিখানা / সবজি</option>
              <option value="spare_parts">বাইক স্পেয়ার পার্টস</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-700">
            ঠিকানা
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="এলাকা / বাজার"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-700">
            Owner Gmail (ঐচ্ছিক — আগে অ্যাকাউন্ট থাকলে সাথে সাথে লিংক হবে)
          </label>
          <input
            type="email"
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
            placeholder="owner@gmail.com"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 p-2.5 text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {loading ? 'সেভ হচ্ছে...' : 'দোকান রেজিস্টার করুন ও লিংক বানান'}
        </button>
      </form>

      {createdShop && (
        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-bold text-emerald-950">
            {createdShop.name} রেজিস্টার হয়ে গেছে!
          </p>

          {[
            ['app', 'দোকানের App Link (Owner/Staff Gmail + Password দিয়ে ঢুকবে)', appUrl],
            ['catalog', 'Customer Catalog Link (শুধু এই দোকানের নাম ও নম্বর)', catalogUrl],
          ].map(([key, label, url]) => (
            <div key={key} className="rounded-xl bg-white p-3 space-y-1.5">
              <p className="text-xs font-bold text-slate-700">{label}</p>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={url}
                  className="w-full rounded-lg border bg-slate-50 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => copyLink(key, url)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white"
                >
                  {copiedKey === key ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === key ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border p-1.5 text-slate-700 hover:bg-slate-100"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
