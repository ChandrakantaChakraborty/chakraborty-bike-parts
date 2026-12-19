import React, { useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import { supabase } from '../config/supabase';
import {
  Sparkles,
  Send,
  Trash2,
  ShieldCheck,
  MessageSquare,
} from 'lucide-react';

const APP_SECTIONS_MAP = {
  '/pos': 'POS Billing — Retail/Mechanic রেট, স্ক্যানার, কার্ট, ১০ ডিজিট ফোন ভ্যালিডেশন, বিল ও স্টক আপডেট',
  '/inventory': 'Spare Parts — পার্টস লিস্ট, স্টক, রেট ও cost_price ব্যবস্থাপনা',
  '/blind-audit': 'Blind Audit — ফিজিক্যাল স্টক গণনা ও গরমিল যাচাই',
  '/cash-closing': 'Cash Closing — দিনশেষে ক্যাশ/UPI/ডিউ রিকনসিলিয়েশন',
  '/logs': 'Activity Logs — বিল তৈরি, ডিউ শোধ ও অন্যান্য অ্যাক্টিভিটি লগ',
  '/ai': 'AI Auditor — বিজনেস অডিটর, ডিউ লেজার (বিস্তারিত ও শোধ) এবং Incognito Chat',
};

function cleanReplyText(raw) {
  if (!raw) return 'উত্তর পাওয়া যায়নি।';
  return String(raw).replace(/\*\*/g, '');
}

export default function AiAssistant() {
  const [tab, setTab] = useState('auditor'); // 'auditor' | 'incognito'
  const [prompt, setPrompt] = useState('');
  const [auditorMessages, setAuditorMessages] = useState([
    {
      role: 'model',
      text: 'নমস্কার! আমি আপনার AI Business Auditor। আজকের বিল, স্টক গরমিল, লাভ-ক্ষতি বা অ্যাক্টিভিটি লগ নিয়ে যেকোনো প্রশ্ন করতে পারেন।',
    },
  ]);
  const [incognitoMessages, setIncognitoMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

  const fetchShopContext = async () => {
    const [
      { data: parts, error: partsErr },
      { data: bills, error: billsErr },
      { data: billItems, error: itemsErr },
      { data: audits, error: auditsErr },
      { data: logs, error: logsErr },
    ] = await Promise.all([
      supabase
        .from('parts')
        .select(
          'id, part_name, part_number, sku, current_stock, min_stock_alert, retail_mrp, mechanic_rate, cost_price'
        )
        .limit(80),
      supabase
        .from('bills')
        .select(
          'id, bill_number, customer_type, customer_name, payment_method, total_amount, paid_amount, due_amount, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('bill_items')
        .select('bill_id, part_id, part_name, sku, qty, unit_price, line_total')
        .order('id', { ascending: false })
        .limit(120),
      supabase
        .from('blind_audits')
        .select(
          'part_name, expected_stock, counted_stock, status, audit_date'
        )
        .order('created_at', { ascending: false })
        .limit(15),
      supabase
        .from('activity_logs')
        .select('user_name, action_type, description, created_at')
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    if (partsErr) console.warn('AI context parts error:', partsErr.message);
    if (billsErr) console.warn('AI context bills error:', billsErr.message);
    if (itemsErr) console.warn('AI context bill_items error:', itemsErr.message);
    if (auditsErr) console.warn('AI context audits error:', auditsErr.message);
    if (logsErr) console.warn('AI context logs error:', logsErr.message);

    const partCostMap = new Map(
      (parts || []).map((p) => [p.id, Number(p.cost_price ?? 0)])
    );

    const profitSummary = (billItems || []).reduce(
      (acc, item) => {
        const qty = Number(item.qty || 0);
        const sellTotal = Number(item.line_total ?? qty * Number(item.unit_price || 0));
        const unitCost = partCostMap.get(item.part_id) ?? 0;
        if (unitCost > 0) {
          acc.knownCostTotal += unitCost * qty;
          acc.knownSellTotal += sellTotal;
        } else {
          acc.missingCostItemsCount += 1;
        }
        return acc;
      },
      { knownCostTotal: 0, knownSellTotal: 0, missingCostItemsCount: 0 }
    );

    return JSON.stringify({
      sections: APP_SECTIONS_MAP,
      parts: parts || [],
      bills: bills || [],
      billItems: billItems || [],
      profitSummary: {
        ...profitSummary,
        estimatedGrossProfitOnKnownItems: Number(
          (profitSummary.knownSellTotal - profitSummary.knownCostTotal).toFixed(2)
        ),
      },
      audits: audits || [],
      logs: logs || [],
    });
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const userText = prompt.trim();
    if (!userText || loading) return;

    if (!apiKey) {
      setError('`.env` ফাইলে `VITE_GEMINI_API_KEY` সেট করা নেই।');
      return;
    }

    setError('');
    setPrompt('');
    setLoading(true);

    const isAuditor = tab === 'auditor';
    if (isAuditor) {
      setAuditorMessages((prev) => [...prev, { role: 'user', text: userText }]);
    } else {
      setIncognitoMessages((prev) => [
        ...prev,
        { role: 'user', text: userText },
      ]);
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      let finalPrompt = userText;

      if (isAuditor) {
        const shopData = await fetchShopContext();
        finalPrompt = [
          'You are a sharp Bike Spare Parts shop auditor for Chakraborty Bike Parts.',
          'Answer in simple Bengali or Banglish using plain text (do NOT use ** markdown bold markers).',
          'For profit/loss questions, use profitSummary and billItems vs parts.cost_price. If missingCostItemsCount > 0, clearly mention which items lack cost_price instead of guessing exact net profit.',
          `Supabase shop data:\n${shopData}`,
          `Question: ${userText}`,
        ].join('\n\n');
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: finalPrompt,
      });

      const reply = cleanReplyText(response.text);

      if (isAuditor) {
        setAuditorMessages((prev) => [...prev, { role: 'model', text: reply }]);
      } else {
        setIncognitoMessages((prev) => [
          ...prev,
          { role: 'model', text: reply },
        ]);
      }
    } catch (err) {
      setError(err?.message || 'Gemini থেকে উত্তর আনা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  const activeMessages =
    tab === 'auditor' ? auditorMessages : incognitoMessages;

  return (
    <div className="space-y-3 pb-6">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-1.5">
        <button
          type="button"
          onClick={() => setTab('auditor')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${
            tab === 'auditor' ? 'bg-blue-600 text-white' : 'text-slate-600'
          }`}
        >
          <ShieldCheck className="h-4 w-4" /> Business Auditor
        </button>
        <button
          type="button"
          onClick={() => setTab('incognito')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold ${
            tab === 'incognito' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          <MessageSquare className="h-4 w-4" /> Incognito Chat
        </button>
      </div>

      {tab === 'incognito' && (
        <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
          <span>এখানে চ্যাট ডাটাবেসে সেভ হয় না। রিফ্রেশ করলে মুছে যাবে।</span>
          <button
            type="button"
            onClick={() => setIncognitoMessages([])}
            className="inline-flex items-center gap-1 font-bold text-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" /> ক্লিয়ার
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      <div className="min-h-[260px] max-h-[420px] space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
        {activeMessages.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            ব্যক্তিগত বা নতুন আইডিয়া নিয়ে যেকোনো প্রশ্ন লিখুন...
          </p>
        ) : (
          activeMessages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3 py-2 text-sm whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'ml-8 bg-blue-600 text-white'
                  : 'mr-8 bg-slate-100 text-slate-900'
              }`}
            >
              {m.text}
            </div>
          ))
        )}
        {loading && (
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Sparkles className="h-3.5 w-3.5 animate-pulse text-blue-600" />{' '}
            Gemini ভাবছে...
          </p>
        )}
      </div>

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            tab === 'auditor'
              ? 'যেমন: আজকে কত টাকার বিল হয়েছে বা কোনো গরমিল আছে?'
              : 'যেকোনো প্রশ্ন লিখুন...'
          }
          className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
