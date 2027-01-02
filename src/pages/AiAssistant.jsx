import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GoogleGenAI } from '@google/genai';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { supabase } from '../config/supabase';
import { useAuth } from '../context/AuthContext';
import {
  Sparkles,
  Send,
  Trash2,
  ShieldCheck,
  MessageSquare,
  Calendar,
  BarChart3,
  AlertTriangle,
  TrendingUp,
  Package,
} from 'lucide-react';

function toIsoDateLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPresetRange(preset) {
  const now = new Date();
  const today = toIsoDateLocal(now);

  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    return { from: toIsoDateLocal(start), to: today };
  }
  if (preset === '30d' || preset === 'month') {
    const start = new Date(now);
    start.setDate(now.getDate() - 29);
    return { from: toIsoDateLocal(start), to: today };
  }
  return { from: today, to: today };
}

function inferRangeFromQuestion(question, fallbackRange) {
  const q = String(question || '').toLowerCase();
  const explicitDates = q.match(/\b(20\d{2}-\d{2}-\d{2})\b/g);
  if (explicitDates?.length >= 2) return { from: explicitDates[0], to: explicitDates[1] };
  if (explicitDates?.length === 1) return { from: explicitDates[0], to: explicitDates[0] };
  if (q.includes('আজ') || q.includes('today')) return getPresetRange('today');
  if (q.includes('৭ দিন') || q.includes('week') || q.includes('সপ্তাহ')) return getPresetRange('7d');
  if (q.includes('মাস') || q.includes('month') || q.includes('৩০ দিন')) return getPresetRange('30d');
  return fallbackRange;
}

function isCashMethod(method) {
  const m = String(method || '').trim().toLowerCase();
  return m === 'cash' || m === 'নগদ';
}

function cleanReplyText(raw) {
  if (!raw) return 'উত্তর পাওয়া যায়নি।';
  return String(raw).replace(/\*\*/g, '');
}

function isDateInRangeLocal(isoStr, fromDate, toDate) {
  if (!isoStr) return false;
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    const slice = String(isoStr).slice(0, 10);
    return slice >= fromDate && slice <= toDate;
  }
  const localStr = toIsoDateLocal(d);
  return localStr >= fromDate && localStr <= toDate;
}

function ChartTooltip({ active, payload, label, chartMode }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload || {};

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] shadow-sm">
      <p className="font-bold text-slate-900">{row.fullName || label}</p>
      <p className="text-blue-700">
        {chartMode === 'parts' ? 'বিক্রি (Revenue)' : 'পরিমাণ'}: ₹{Number(row.amount || 0).toFixed(0)}
      </p>
      {chartMode === 'parts' && (
        <>
          <p className="text-emerald-700">নিট লাভ: ₹{Number(row.profit || 0).toFixed(0)}</p>
          <p className="text-slate-600">বিক্রিত সংখ্যা: {Number(row.qtySold || 0)}</p>
        </>
      )}
    </div>
  );
}

export default function AiAssistant() {
  const { shop, shopId } = useAuth();
  const initialRange = getPresetRange('today');

  const [tab, setTab] = useState('auditor');
  const [preset, setPreset] = useState('today');
  const [chartMode, setChartMode] = useState('payment');
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);

  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [auditorMessages, setAuditorMessages] = useState([
    {
      role: 'model',
      text: `নমস্কার! আমি ${shop?.name || 'আপনার দোকানের'} AI Business Auditor। আপনার ব্যবসা, লাভ-লোকসান, স্টাফদের পারফরম্যান্স ও গরমিল, বা কোন মাল বেশি চলছে—যেকোনো প্রশ্ন বাংলায় করুন।`,
    },
  ]);
  const [incognitoMessages, setIncognitoMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

  const fetchFullBusinessIntelligence = useCallback(async (fromDate, toDate) => {
    if (!shopId) return null;
    setReportLoading(true);

    try {
      const fromIso = `${fromDate}T00:00:00`;
      const toIso = `${toDate}T23:59:59.999`;

      const [
        billsRes,
        allDueRes,
        partsRes,
        auditsRes,
        closingsRes,
        ordersRes,
        demandsRes,
        logsRes,
        profilesRes,
      ] = await Promise.all([
        supabase.from('bills').select('*').eq('shop_id', shopId).gte('created_at', fromIso).lte('created_at', toIso),
        supabase.from('bills').select('*').eq('shop_id', shopId).gt('due_amount', 0),
        supabase.from('parts').select('*').eq('shop_id', shopId),
        supabase.from('blind_audits').select('*').eq('shop_id', shopId).gte('created_at', fromIso).lte('created_at', toIso),
        supabase.from('cash_closings').select('*').eq('shop_id', shopId).gte('created_at', fromIso).lte('created_at', toIso),
        supabase.from('stock_orders').select('*').eq('shop_id', shopId).order('created_at', { ascending: false }).limit(200),
        supabase.from('customer_part_requests').select('*').eq('shop_id', shopId).order('request_count', { ascending: false }).limit(30),
        supabase.from('activity_logs').select('*').eq('shop_id', shopId).gte('created_at', fromIso).lte('created_at', toIso).limit(150),
        supabase.from('profiles').select('id, full_name, email, role').eq('shop_id', shopId),
      ]);

      const bills = billsRes.data || [];
      const parts = partsRes.data || [];
      const audits = auditsRes.data || [];
      const closings = closingsRes.data || [];
      const stockOrders = ordersRes.data || [];
      const customerDemands = demandsRes.data || [];
      const logs = logsRes.data || [];
      const profiles = profilesRes.data || [];

      // নাম ম্যাপিং
      const userNameMap = new Map();
      profiles.forEach((p) => {
        userNameMap.set(p.id, p.full_name || p.email || p.role);
      });

      // বিল আইটেম লোড
      const billIds = bills.map((b) => b.id);
      let billItems = [];
      if (billIds.length > 0) {
        const { data: bItems } = await supabase
          .from('bill_items')
          .select('*')
          .in('bill_id', billIds);
        billItems = bItems || [];
      }

      // পার্টস কস্ট ও স্টক ম্যাপ
      const partMap = new Map();
      let totalShopStockValue = 0;
      let totalGodownStockValue = 0;

      parts.forEach((p) => {
        const cost = Number(p.cost_price ?? p.purchase_price ?? 0);
        const retail = Number(p.retail_price ?? p.retail_mrp ?? 0);
        const shopStock = Number(p.stock_qty ?? p.current_stock ?? 0);
        const godownStock = Number(p.godown_stock ?? 0);

        totalShopStockValue += shopStock * cost;
        totalGodownStockValue += godownStock * cost;

        partMap.set(String(p.id), {
          id: p.id,
          name: p.part_name || p.name || 'Item',
          brand: p.brand || 'Generic',
          variant: p.bike_model || '',
          unitType: p.unit_type || 'piece',
          cost,
          retail,
          shopStock,
          godownStock,
          minStock: Number(p.min_stock ?? 2),
        });
      });

      // বিক্রি ও লাভ ক্যালকুলেশন
      let totalSalesRevenue = 0;
      let totalCostOfSoldItems = 0;
      let totalDiscountGiven = 0;
      let totalCashCollected = 0;
      let totalUpiCollected = 0;
      let totalDueGiven = 0;

      const salesByPart = new Map();
      const staffSales = new Map();

      for (const b of bills) {
        const bTotal = Number(b.total_amount || 0);
        const bPaid = Number(b.paid_amount || 0);
        const bDiscount = Number(b.discount_amount || 0);
        const bDue = Number(b.due_amount || 0);

        totalSalesRevenue += bTotal;
        totalDiscountGiven += bDiscount;
        totalDueGiven += bDue;

        if (isCashMethod(b.payment_method)) totalCashCollected += bPaid;
        else if (String(b.payment_method || '').toLowerCase() === 'upi') totalUpiCollected += bPaid;

        const staffName = userNameMap.get(b.created_by) || 'Unknown Staff';
        const stPrev = staffSales.get(staffName) || { staffName, billsCount: 0, salesTotal: 0, cashTotal: 0 };
        stPrev.billsCount += 1;
        stPrev.salesTotal += bTotal;
        if (isCashMethod(b.payment_method)) stPrev.cashTotal += bPaid;
        staffSales.set(staffName, stPrev);
      }

      for (const it of billItems) {
        const pInfo = partMap.get(String(it.part_id));
        const qty = Number(it.qty || 1);
        const sellingPrice = Number(it.unit_price || 0);
        const costPrice = pInfo ? pInfo.cost : 0;
        const lineRev = Number(it.line_total ?? qty * sellingPrice);
        const lineCost = qty * costPrice;

        totalCostOfSoldItems += lineCost;

        const pName = it.part_name || pInfo?.name || 'Item';
        const prev = salesByPart.get(pName) || {
          name: pName,
          qtySold: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        prev.qtySold += qty;
        prev.revenue += lineRev;
        prev.cost += lineCost;
        prev.profit = prev.revenue - prev.cost;
        salesByPart.set(pName, prev);
      }

      const netProfit = Number((totalSalesRevenue - totalDiscountGiven - totalCostOfSoldItems).toFixed(2));
      const allSoldItemsList = Array.from(salesByPart.values()).sort((a, b) => b.profit - a.profit);
      const topProfitableProducts = allSoldItemsList.slice(0, 8);

      // ডেড স্টক (দোকান বা গোডাউনে মাল আছে কিন্তু এই সময়ে একটাও বিক্রি হয়নি)
      const deadStockItems = parts
        .filter((p) => {
          const totalStock = Number(p.stock_qty ?? 0) + Number(p.godown_stock ?? 0);
          if (totalStock <= 0) return false;
          return !salesByPart.has(p.part_name || p.name);
        })
        .slice(0, 10)
        .map((p) => ({
          name: p.part_name || p.name,
          shopStock: Number(p.stock_qty ?? 0),
          godownStock: Number(p.godown_stock ?? 0),
          blockedCapital: (Number(p.stock_qty ?? 0) + Number(p.godown_stock ?? 0)) * Number(p.cost_price ?? 0),
        }));

      // স্টাফদের ঘাপলা / অডিট গরমিল
      const staffDiscrepancies = [];

      // ১. ক্যাশ ড্রয়ারে গরমিল (Cash Shortage / Excess)
      for (const cl of closings) {
        const expected = Number(cl.system_expected_cash ?? cl.expected_cash ?? 0);
        const actual = Number(cl.closing_cash ?? cl.final_cash ?? expected);
        const diff = Number((actual - expected).toFixed(2));
        if (Math.abs(diff) >= 5) {
          staffDiscrepancies.push({
            type: 'ক্যাশ গরমিল',
            staff: cl.user_name || userNameMap.get(cl.user_id) || 'Staff',
            date: cl.close_date || cl.created_at?.slice(0, 10),
            issue: diff < 0 ? `ক্যাশ ড্রয়ারে ₹${Math.abs(diff)} শর্ট (কম) ছিল` : `ক্যাশ ড্রয়ারে ₹${diff} বেশি জমা হয়েছিল`,
          });
        }
      }

      // ২. ব্লাইন্ড অডিটে মালের গরমিল (Variance)
      for (const a of audits) {
        const expStock = Number(a.expected_stock ?? a.system_qty_snapshot ?? 0);
        const actStock = Number(a.counted_stock ?? a.counted_qty ?? expStock);
        const diff = Number((actStock - expStock).toFixed(3));
        if (diff !== 0) {
          staffDiscrepancies.push({
            type: 'স্টক অমিল',
            staff: a.audited_by_name || userNameMap.get(a.assigned_user_id) || 'Staff',
            item: a.part_name,
            issue: diff < 0 ? `${Math.abs(diff)} পিস/kg মাল কম পাওয়া গেছে` : `${diff} পিস/kg মাল বেশি গোনা হয়েছে`,
          });
        }
      }

      // মোট বকেয়া ও কাস্টমার তালিকা
      const totalDueAll = (allDueRes.data || []).reduce((s, b) => s + Number(b.due_amount || 0), 0);
      const topDueCustomers = (allDueRes.data || [])
        .slice(0, 10)
        .map((b) => ({
          name: b.customer_name || 'Walk-in',
          phone: b.customer_phone || '-',
          due: Number(b.due_amount || 0),
          bill: b.bill_number,
        }));

      const computedIntel = {
        dateRange: { from: fromDate, to: toDate },
        shopName: shop?.name || 'Shop',
        financialOverview: {
          totalSales: totalSalesRevenue,
          cashCollected: totalCashCollected,
          upiCollected: totalUpiCollected,
          discountGiven: totalDiscountGiven,
          costOfGoodsSold: totalCostOfSoldItems,
          netProfitAfterDiscount: netProfit,
          profitMarginPercent: totalSalesRevenue > 0 ? Number(((netProfit / totalSalesRevenue) * 100).toFixed(1)) : 0,
        },
        stockValuation: {
          shopCapitalBlocked: Number(totalShopStockValue.toFixed(2)),
          godownCapitalBlocked: Number(totalGodownStockValue.toFixed(2)),
          totalInventoryValue: Number((totalShopStockValue + totalGodownStockValue).toFixed(2)),
        },
        topProfitableProducts,
        deadStockItems,
        customerDemandsOpportunity: customerDemands.map((d) => ({
          name: d.part_name,
          variant: d.bike_model || '',
          requestedCount: d.request_count,
        })),
        staffPerformance: Array.from(staffSales.values()),
        staffDiscrepancies,
        dueStatus: {
          totalOutstandingDue: totalDueAll,
          topDueCustomers,
        },
        payment_chart: [
          { name: 'Cash', amount: totalCashCollected },
          { name: 'UPI', amount: totalUpiCollected },
          { name: 'Sales', amount: totalSalesRevenue },
          { name: 'Net Profit', amount: Math.max(0, netProfit) },
        ],
      };

      setReport(computedIntel);
      return computedIntel;
    } catch (err) {
      setError(err?.message || 'ডেটা লোড করতে সমস্যা হয়েছে।');
      return null;
    } finally {
      setReportLoading(false);
    }
  }, [shopId, shop?.name]);

  useEffect(() => {
    fetchFullBusinessIntelligence(dateFrom, dateTo);
  }, [dateFrom, dateTo, fetchFullBusinessIntelligence]);

  const handlePresetClick = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset === 'custom') return;
    const range = getPresetRange(nextPreset);
    setDateFrom(range.from);
    setDateTo(range.to);
  };

  const chartData = useMemo(() => {
    if (!report) return [];
    if (chartMode === 'parts') {
      return (report.topProfitableProducts || []).map((p) => ({
        name: String(p.name || '').slice(0, 14),
        fullName: String(p.name || ''),
        amount: Number(p.revenue || 0),
        profit: Number(p.profit || 0),
        qtySold: Number(p.qtySold || 0),
      }));
    }
    if (chartMode === 'staff') {
      return (report.staffPerformance || []).map((s) => ({
        name: String(s.staffName || '').slice(0, 14),
        fullName: String(s.staffName || ''),
        amount: Number(s.salesTotal || 0),
      }));
    }
    return report.payment_chart || [];
  }, [report, chartMode]);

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
    const currentHistory = isAuditor ? auditorMessages : incognitoMessages;

    if (isAuditor) setAuditorMessages((prev) => [...prev, { role: 'user', text: userText }]);
    else setIncognitoMessages((prev) => [...prev, { role: 'user', text: userText }]);

    try {
      const ai = new GoogleGenAI({ apiKey });
      let finalPrompt = userText;

      if (isAuditor) {
        const inferred = inferRangeFromQuestion(userText, { from: dateFrom, to: dateTo });
        if (inferred.from !== dateFrom || inferred.to !== dateTo) {
          setPreset('custom');
          setDateFrom(inferred.from);
          setDateTo(inferred.to);
        }

        const intel = await fetchFullBusinessIntelligence(inferred.from, inferred.to);

        const recentConversation = currentHistory
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'মালিক' : 'অডিটর'}: ${m.text}`)
          .join('\n');

        finalPrompt = [
          `You are an ultra-smart, completely honest, SQL-grounded Business Auditor for the shop "${shop?.name || 'My Store'}".`,
          'Speak ONLY in simple, natural, realistic Bengali script (NO ** markdown bold symbols).',
          'RULES FOR ACCURACY:',
          '1. NEVER hallucinate numbers or invent facts. Use the factual calculations provided below.',
          '2. If asked about staff "ঘাপলা" (theft, shortages, variances, errors), check `staffDiscrepancies` and report names, dates, and amounts clearly.',
          '3. If asked about profit or best items, check `topProfitableProducts` and `financialOverview.netProfitAfterDiscount`.',
          '4. If asked about dead stock or unsold items, check `deadStockItems` and tell how much capital is tied up.',
          '5. If asked about what customers want, check `customerDemandsOpportunity` and advise what to stock.',
          '6. If asked about dues, check `dueStatus.topDueCustomers`.',
          `FACTUAL_BUSINESS_INTELLIGENCE:
${JSON.stringify(intel || {})}`,
          `RECENT_CONVERSATION:
${recentConversation}`,
          `মালিকের প্রশ্ন: ${userText}`,
        ].join('\n\n');
      }

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: finalPrompt,
      });

      const reply = cleanReplyText(response.text);

      if (isAuditor) setAuditorMessages((prev) => [...prev, { role: 'model', text: reply }]);
      else setIncognitoMessages((prev) => [...prev, { role: 'model', text: reply }]);
    } catch (err) {
      setError(err?.message || 'AI থেকে উত্তর আনা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  const activeMessages = tab === 'auditor' ? auditorMessages : incognitoMessages;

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
          <ShieldCheck className="h-4 w-4" /> Business Auditor ({shop?.name || 'Shop'})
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

      {tab === 'auditor' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="h-4 w-4 text-blue-600" />
              {[
                { id: 'today', label: 'আজকের' },
                { id: '7d', label: '৭ দিন' },
                { id: '30d', label: '১ মাস' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetClick(p.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                    preset === p.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setPreset('custom');
                  setDateFrom(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-2 py-1"
              />
              <span className="text-slate-400">→</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setPreset('custom');
                  setDateTo(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-2 py-1"
              />
            </div>
          </div>

          {reportLoading ? (
            <p className="py-2 text-xs text-slate-500">দোকানের সব ডেটা অডিট হচ্ছে...</p>
          ) : (
            report && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">মোট বিক্রি</p>
                    <p className="text-sm font-extrabold text-slate-900">
                      ₹{report.financialOverview.totalSales.toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">নিট লাভ (ছাড় বাদে)</p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      ₹{report.financialOverview.netProfitAfterDiscount.toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">মোট ক্যাশ জমা</p>
                    <p className="text-sm font-extrabold text-blue-700">
                      ₹{report.financialOverview.cashCollected.toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">মোট বকেয়া (Due)</p>
                    <p className="text-sm font-extrabold text-rose-700">
                      ₹{report.dueStatus.totalOutstandingDue.toFixed(0)}
                    </p>
                  </div>
                </div>

                {report.staffDiscrepancies.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-900">
                    <div className="flex items-center gap-1.5 font-bold mb-1">
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      <span>স্টাফ গরমিল অ্যালার্ট ({report.staffDiscrepancies.length}টি ঘটনা):</span>
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {report.staffDiscrepancies.slice(0, 3).map((d, i) => (
                        <li key={i}>
                          <strong>{d.staff}</strong>: {d.type} ({d.item || d.date}) — {d.issue}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="h-52 w-full rounded-lg border border-slate-100 bg-slate-50/50 p-2">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-600">
                    <span className="flex items-center gap-1">
                      <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
                      চার্ট অ্যানালিটিক্স
                    </span>
                    <div className="flex gap-1">
                      {[
                        { id: 'payment', label: 'Payment' },
                        { id: 'parts', label: 'Top Profit' },
                        { id: 'staff', label: 'Staff' },
                      ].map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setChartMode(c.id)}
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            chartMode === c.id ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {chartData.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400">এই রেঞ্জে ডেটা নেই।</p>
                  ) : (
                    <ResponsiveContainer width="100%" height="84%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip content={<ChartTooltip chartMode={chartMode} />} />
                        <Bar dataKey="amount" name="Amount" fill="#2563eb" radius={[6, 6, 0, 0]} />
                        {chartMode === 'parts' && (
                          <Bar dataKey="profit" name="Net Profit" fill="#10b981" radius={[6, 6, 0, 0]} />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </>
            )
          )}
        </div>
      )}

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
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>
      )}

      <div className="min-h-[240px] max-h-[400px] space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
        {activeMessages.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            দোকান বা ব্যবসা নিয়ে যেকোনো প্রশ্ন বাংলায় লিখুন...
          </p>
        ) : (
          activeMessages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3 py-2 text-sm whitespace-pre-wrap ${
                m.role === 'user' ? 'ml-8 bg-blue-600 text-white' : 'mr-8 bg-slate-100 text-slate-900'
              }`}
            >
              {m.text}
            </div>
          ))
        )}
        {loading && (
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Sparkles className="h-3.5 w-3.5 animate-pulse text-blue-600" /> AI বিশ্লেষণ করছে...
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
              ? 'যেমন: কোন মালে বেশি লাভ হয়েছে? স্টাফদের কোনো গরমিল আছে কি?'
              : 'যেকোনো আইডিয়া বা ব্যক্তিগত প্রশ্ন লিখুন...'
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
