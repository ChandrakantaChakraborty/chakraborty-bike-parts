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
import {
  Sparkles,
  Send,
  Trash2,
  ShieldCheck,
  MessageSquare,
  Calendar,
  BarChart3,
} from 'lucide-react';

const APP_SECTIONS_MAP = {
  '/pos': 'POS Billing — Retail/Mechanic রেট, স্ক্যানার, কার্ট, বিল ও স্টক আপডেট',
  '/inventory': 'Spare Parts — পার্টস লিস্ট, স্টক, রেট ও cost_price/purchase_price ব্যবস্থাপনা',
  '/blind-audit': 'Blind Audit — শিফট-ভিত্তিক ফিজিক্যাল স্টক গণনা ও গরমিল যাচাই',
  '/cash-closing': 'Cash Closing — দিনশেষে ক্যাশ/UPI/ডিউ রিকনসিলিয়েশন',
  '/logs': 'Activity Logs — বিল তৈরি, ডিউ শোধ ও অন্যান্য অ্যাক্টিভিটি লগ',
  '/ai': 'AI Auditor — বিজনেস অডিটর, চার্ট, ডিউ লেজার ও Incognito Chat',
};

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
  if (explicitDates?.length >= 2) {
    return { from: explicitDates[0], to: explicitDates[1] };
  }
  if (explicitDates?.length === 1) {
    return { from: explicitDates[0], to: explicitDates[0] };
  }
  if (q.includes('আজ') || q.includes('ajker') || q.includes('today')) {
    return getPresetRange('today');
  }
  if (q.includes('৭ দিন') || q.includes('7 din') || q.includes('week') || q.includes('সপ্তাহ')) {
    return getPresetRange('7d');
  }
  if (
    q.includes('১ মাস') ||
    q.includes('1 mas') ||
    q.includes('মাস') ||
    q.includes('month') ||
    q.includes('30 din')
  ) {
    return getPresetRange('30d');
  }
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
        {chartMode === 'parts' ? 'বিক্রি (Revenue)' : 'পরিমাণ'}: ₹
        {Number(row.amount || 0).toFixed(0)}
      </p>
      {chartMode === 'parts' && (
        <>
          <p className="text-slate-700">
            কেনা দাম (Unit Cost): ₹{Number(row.unitCost || 0).toFixed(0)}
          </p>
          <p className="text-emerald-700">
            নিট লাভ (Net Profit): ₹{Number(row.profit || 0).toFixed(0)}
          </p>
          <p className="text-slate-600">
            বিক্রিত সংখ্যা: {Number(row.qtySold || 0)}
          </p>
        </>
      )}
    </div>
  );
}

async function fetchCleanOpsSummary(fromDate, toDate) {
  const fromIso = `${fromDate}T00:00:00`;
  const toIso = `${toDate}T23:59:59.999`;

  const [ordersRes, waiversRes, demandRes, duePaymentsRes, dueLogsRes, auditLogsRes] = await Promise.all([
    supabase
      .from('stock_orders')
      .select('status, ordered_qty, received_qty, received_at, parts(name, part_name, stock_qty, current_stock)')
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('due_waivers')
      .select('customer_name, waived_amount, reason, created_at')
      .gte('created_at', fromIso)
      .lte('created_at', toIso),
    supabase
      .from('customer_part_requests')
      .select('part_name, bike_model, request_count, last_requested_at')
      .order('request_count', { ascending: false })
      .limit(20),
    supabase
      .from('due_payments')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
  ]);

  const rows = ordersRes.data || [];

  const toOrderWishlist = rows
    .filter(
      (r) =>
        r.status === 'wishlist' ||
        r.status === 'to_order' ||
        (r.status === 'pending' && Number(r.ordered_qty || 0) <= 0)
    )
    .slice(0, 20)
    .map((r) => ({
      part: r.parts?.part_name || r.parts?.name || 'Part',
      live_stock: Number(r.parts?.stock_qty ?? r.parts?.current_stock ?? 0),
    }));

  const pendingOrders = rows
    .filter((r) => r.status === 'pending' && Number(r.ordered_qty || 0) > 0)
    .slice(0, 20)
    .map((r) => ({
      part: r.parts?.part_name || r.parts?.name || 'Part',
      ordered: Number(r.ordered_qty || 0),
      received: Number(r.received_qty || 0),
      remaining: Math.max(
        0,
        Number(r.ordered_qty || 0) - Number(r.received_qty || 0)
      ),
    }));

  const confirmedDeliveries = rows
    .filter(
      (r) =>
        r.status === 'received' &&
        r.received_at &&
        isDateInRangeLocal(r.received_at, fromDate, toDate)
    )
    .slice(0, 20)
    .map((r) => ({
      part: r.parts?.part_name || r.parts?.name || 'Part',
      received_qty: Number(r.received_qty || 0),
    }));

  const waivers = waiversRes.data || [];
  const waivedTotal = waivers.reduce(
    (s, w) => s + Number(w.waived_amount || 0),
    0
  );

  // ১. due_payments থেকে (স্থানীয় তারিখ বা payment_date অনুযায়ী ফিল্টার)
  const rawDuePayments = (duePaymentsRes.data || []).filter((p) => {
    const dt = p.payment_date || p.paid_at || p.created_at;
    return isDateInRangeLocal(dt, fromDate, toDate);
  });

  // ২. activity_logs এবং audit_logs দুটো থেকেই ডিউ শোধ খোঁজা
  const combinedLogs = [
    ...(dueLogsRes.data || []),
    ...(auditLogsRes.data || []),
  ].filter((l) => isDateInRangeLocal(l.created_at, fromDate, toDate));

  const partActivityActions = new Set([
    'ADD_PART',
    'UPDATE_PART',
    'DELETE_PART',
    'ADJUST_STOCK',
    'PLACE_ORDER',
    'RECEIVE_STOCK',
  ]);

  const partActivityLogs = combinedLogs
    .filter((l) => {
      const rawAction = String(l.action || l.action_type || '').toUpperCase();
      if (partActivityActions.has(rawAction) || rawAction.startsWith('DELETE_PART')) {
        return true;
      }
      const desc = String(l.description || l.details || '').toLowerCase();
      return (
        rawAction.includes('PART') ||
        rawAction.includes('STOCK') ||
        rawAction.includes('ORDER') ||
        desc.includes('part') ||
        desc.includes('stock') ||
        desc.includes('পার্টস') ||
        desc.includes('স্টক')
      );
    })
    .map((l) => ({
      action: l.action || l.action_type,
      description: l.description || l.details,
      user_id: l.user_id || l.metadata?.created_by,
      time: l.created_at,
    }));

  const dueSettlementLogs = combinedLogs.filter((l) => {
    const act = String(l.action || l.action_type || l.event_type || '').toLowerCase();
    const entity = String(l.entity_type || l.table_name || '').toLowerCase();
    const desc = String(l.description || l.details || '').toLowerCase();
    if (act.includes('create_bill') || act.includes('waive')) return false;
    return (
      entity.includes('due_payment') ||
      act.includes('due') ||
      act.includes('settle') ||
      act.includes('collect') ||
      desc.includes('ডিউ শোধ') ||
      desc.includes('বাকি শোধ') ||
      desc.includes('বকেয়া শোধ') ||
      desc.includes('due paid') ||
      desc.includes('due settled')
    );
  });

  let oldDueList = [];
  if (rawDuePayments.length > 0) {
    oldDueList = rawDuePayments.map((p) => {
      const amt = Number(p.amount ?? p.paid_amount ?? p.settled_amount ?? 0);
      const method = p.payment_method || p.mode || 'cash';
      return {
        customer_name: p.customer_name || p.metadata?.customer_name || 'কাস্টমার',
        customer_phone: p.customer_phone || p.metadata?.customer_phone || '',
        amount: amt,
        payment_method: method,
        is_cash: isCashMethod(method),
        collected_by: p.collected_by || p.created_by || null,
        time: p.created_at,
      };
    });
  } else if (dueSettlementLogs.length > 0) {
    const seenLogIds = new Set();
    for (const l of dueSettlementLogs) {
      const uniqueKey = `${l.id || ''}-${l.description || ''}`;
      if (seenLogIds.has(uniqueKey)) continue;
      seenLogIds.add(uniqueKey);

      const meta = l.metadata || {};
      const descText = String(l.description || l.details || '');
      let amt = Number(meta.paid_amount ?? meta.amount ?? meta.settled_amount ?? 0);
      if (amt <= 0 && descText) {
        const match = descText.match(/(?:₹|rs\.?|টাকা)?\s*(\d+(?:\.\d+)?)\s*(?:₹|টাকা)?/i);
        if (match) amt = Number(match[1]);
      }
      const method =
        meta.payment_method ||
        (descText.toLowerCase().includes('upi') ? 'upi' : 'cash');
      oldDueList.push({
        customer_name: meta.customer_name || 'কাস্টমার',
        amount: amt,
        payment_method: method,
        is_cash: isCashMethod(method),
        collected_by: l.user_id || meta.created_by || null,
        description: descText,
        time: l.created_at,
      });
    }
  }

  const oldDueCashCollected = oldDueList
    .filter((p) => p.is_cash)
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const oldDueTotalCollected = oldDueList.reduce(
    (s, p) => s + Number(p.amount || 0),
    0
  );

  const customerDemands = (demandRes.data || []).map((d) => ({
    part: d.part_name,
    model: d.bike_model || 'Universal',
    request_count: Number(d.request_count || 0),
  }));

  return {
    due_waivers: {
      count: waivers.length,
      total_waived: Number(waivedTotal.toFixed(2)),
      note: 'Waived dues are NOT added to Cash or UPI.',
    },
    old_due_collections: {
      count: oldDueList.length,
      total_collected: Number(oldDueTotalCollected.toFixed(2)),
      cash_collected: Number(oldDueCashCollected.toFixed(2)),
      records: oldDueList,
    },
    part_activity_logs: partActivityLogs,
    to_order_wishlist: toOrderWishlist,
    pending_orders: pendingOrders,
    confirmed_deliveries: confirmedDeliveries,
    customer_demands: customerDemands,
  };
}

export default function AiAssistant() {
  const initialRange = getPresetRange('today');

  const [tab, setTab] = useState('auditor'); // 'auditor' | 'incognito'
  const [preset, setPreset] = useState('today'); // 'today' | '7d' | '30d' | 'custom'
  const [chartMode, setChartMode] = useState('payment'); // 'payment' | 'parts' | 'staff'
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);

  const [report, setReport] = useState(null);
  const [opsSummary, setOpsSummary] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [auditorMessages, setAuditorMessages] = useState([
    {
      role: 'model',
      text: 'নমস্কার! আমি আপনার SQL-backed AI Business Auditor। উপরে তারিখ/রেঞ্জ বেছে নিন বা প্রশ্ন করুন—যেমন: "আজ কী কী বিক্রি হয়েছে?", "আজ কতজন বকেয়া শোধ করেছে?", বা "আজকের নিট লাভ কত?"।',
    },
  ]);
  const [incognitoMessages, setIncognitoMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const apiKey = import.meta.env.VITE_GEMINI_API_KEY;

  const fetchManagerReport = useCallback(async (fromDate, toDate) => {
    setReportLoading(true);
    try {
      const summary = await fetchCleanOpsSummary(fromDate, toDate);
      setOpsSummary(summary);

      const fromIso = `${fromDate}T00:00:00`;
      const toIso = `${toDate}T23:59:59.999`;

      const [
        { data: rangeBills, error: rangeBillsErr },
        { data: allDueBills, error: dueErr },
        { data: partsRows, error: partsErr },
        { data: auditsRows, error: auditsErr },
        profilesRes,
        usersRes,
        staffRes,
        attendanceRes,
      ] = await Promise.all([
        supabase
          .from('bills')
          .select('*')
          .gte('created_at', fromIso)
          .lte('created_at', toIso),
        supabase
          .from('bills')
          .select('*')
          .gt('due_amount', 0),
        supabase
          .from('parts')
          .select(
            'id, part_name, name, current_stock, stock_qty, min_stock_alert, min_stock, cost_price, purchase_price, retail_price, retail_mrp, mechanic_price, mechanic_rate'
          ),
        supabase
          .from('blind_audits')
          .select('*')
          .gte('created_at', fromIso)
          .lte('created_at', toIso),
        supabase.from('profiles').select('*'),
        supabase.from('users').select('*'),
        supabase.from('staff').select('*'),
        supabase.from('staff_attendance').select('*').limit(100),
      ]);

      if (rangeBillsErr) throw rangeBillsErr;
      if (dueErr) throw dueErr;
      if (partsErr) throw partsErr;
      if (auditsErr) throw auditsErr;

      // ইউজার ID থেকে আসল নাম খুঁজে বের করার Map তৈরি
      const userNameMap = new Map();
      const registerUser = (id, name) => {
        if (id && name && String(name).trim() && !String(name).includes('-')) {
          userNameMap.set(String(id), String(name).trim());
        }
      };

      for (const row of profilesRes.data || []) {
        registerUser(row.id || row.user_id, row.full_name || row.name || row.display_name || row.username);
      }
      for (const row of usersRes.data || []) {
        registerUser(row.id || row.user_id, row.full_name || row.name || row.display_name || row.username);
      }
      for (const row of staffRes.data || []) {
        registerUser(row.id || row.user_id, row.full_name || row.name || row.staff_name);
      }
      for (const row of attendanceRes.data || []) {
        registerUser(row.user_id || row.staff_id, row.staff_name || row.user_name || row.name);
      }
      for (const row of auditsRows || []) {
        registerUser(row.audited_by || row.user_id || row.staff_id, row.audited_by_name || row.staff_name);
      }
      for (const b of rangeBills || []) {
        registerUser(b.created_by, b.created_by_name || b.staff_name || b.seller_name);
      }

      const resolveStaffName = (id, fallbackName) => {
        if (fallbackName && String(fallbackName).trim()) return String(fallbackName).trim();
        if (id && userNameMap.has(String(id))) return userNameMap.get(String(id));
        return id ? `Staff (${String(id).slice(0, 6)})` : 'Unknown';
      };

      const resolvedPartActivityLogs = (summary.part_activity_logs || []).map((item) => ({
        ...item,
        staff_name: resolveStaffName(item.user_id, item.staff_name),
      }));

      // ৩. যদি due_payments বা logs না পাওয়া যায়, তবে পুরনো বিলের updated_at আজকে কি না তা ব্যাকআপ হিসেবে দেখা
      let finalDueSummary = summary.old_due_collections;
      if (finalDueSummary.count === 0) {
        const { data: updatedOldBills } = await supabase
          .from('bills')
          .select('*')
          .lt('created_at', fromIso)
          .gte('updated_at', fromIso)
          .lte('updated_at', toIso);

        const settledFromBills = (updatedOldBills || []).filter(
          (b) => Number(b.paid_amount || 0) > 0
        );
        if (settledFromBills.length > 0) {
          const fallbackRecords = settledFromBills.map((b) => ({
            customer_name: b.customer_name || 'কাস্টমার',
            bill_number: b.bill_number,
            total_paid_on_bill: Number(b.paid_amount || 0),
            remaining_due: Number(b.due_amount || 0),
            note: 'পুরনো বিলটি আজ আপডেট/শোধ হয়েছে',
          }));
          finalDueSummary = {
            count: fallbackRecords.length,
            total_collected: 0,
            cash_collected: 0,
            records: fallbackRecords,
          };
        }
      }

      const bills = rangeBills || [];
      const billMap = new Map(bills.map((b) => [b.id, b]));

      const salesTotal = bills.reduce(
        (s, b) => s + Number(b.total_amount || 0),
        0
      );
      const discountTotal = bills.reduce(
        (s, b) => s + Number(b.discount_amount || 0),
        0
      );
      const paidTotal = bills.reduce(
        (s, b) => s + Number(b.paid_amount || 0),
        0
      );
      const newBillCashTotal = bills
        .filter((b) => isCashMethod(b.payment_method))
        .reduce((s, b) => s + Number(b.paid_amount || 0), 0);
      const upiTotal = bills
        .filter((b) => String(b.payment_method || '').toLowerCase() === 'upi')
        .reduce((s, b) => s + Number(b.paid_amount || 0), 0);

      const oldDueCashCollected = Number(
        finalDueSummary?.cash_collected || 0
      );
      const totalCashCollection = Number(
        (newBillCashTotal + oldDueCashCollected).toFixed(2)
      );

      const dueRows = allDueBills || [];
      const totalDue = dueRows.reduce(
        (s, b) => s + Number(b.due_amount || 0),
        0
      );

      const billIds = bills.map((b) => b.id);
      let billItems = [];
      if (billIds.length > 0) {
        const { data: itemsData } = await supabase
          .from('bill_items')
          .select('bill_id, part_id, part_name, qty, unit_price, line_total')
          .in('bill_id', billIds);
        billItems = itemsData || [];
      }

      const partMap = new Map(
        (partsRows || []).map((p) => [
          p.id,
          {
            name: p.part_name || p.name || `Part #${p.id}`,
            cost: Number(p.cost_price ?? p.purchase_price ?? 0),
            stock: Number(p.current_stock ?? p.stock_qty ?? 0),
            minStock: Number(p.min_stock_alert ?? p.min_stock ?? 0),
          },
        ])
      );

      const catalogCostPrice = (partsRows || []).map((p) => ({
        part_id: p.id,
        part_name: p.part_name || p.name || `Part #${p.id}`,
        unit_cost_price: Number(p.cost_price ?? p.purchase_price ?? 0),
        retail_price: Number(p.retail_price ?? p.retail_mrp ?? 0),
        retail_mrp: Number(p.retail_mrp ?? p.retail_price ?? 0),
        mechanic_price: Number(
          p.mechanic_price ?? p.mechanic_rate ?? p.retail_price ?? p.retail_mrp ?? 0
        ),
        mechanic_rate: Number(
          p.mechanic_rate ?? p.mechanic_price ?? p.retail_mrp ?? p.retail_price ?? 0
        ),
        stock: Number(p.current_stock ?? p.stock_qty ?? 0),
      }));

      let totalCost = 0;
      let totalRevenue = 0;
      let missingCostCount = 0;
      const partSalesMap = new Map();

      for (const it of billItems) {
        const bill = billMap.get(it.bill_id);
        const qty = Number(it.qty || 0);
        const unitSelling = Number(it.unit_price || 0);
        const lineRevenue = Number(it.line_total ?? qty * unitSelling);
        const pInfo = partMap.get(it.part_id);
        const unitCost = Number(pInfo?.cost ?? 0);

        const billTotal = Number(bill?.total_amount || 0);
        const billDiscount = Number(bill?.discount_amount || 0);
        const allocatedDiscount =
          billTotal > 0 ? (lineRevenue / billTotal) * billDiscount : 0;

        totalCost += unitCost * qty;
        totalRevenue += lineRevenue;
        if (unitCost <= 0) {
          missingCostCount += 1;
        }

        const pName = it.part_name || pInfo?.name || `Part #${it.part_id}`;
        const prev = partSalesMap.get(pName) || {
          part_id: it.part_id,
          part_name: pName,
          unit_cost_price: unitCost,
          unit_selling_price: unitSelling,
          qty_sold: 0,
          total_cost: 0,
          total_revenue: 0,
          discount_allocated: 0,
          net_profit: 0,
        };

        prev.unit_cost_price = unitCost || prev.unit_cost_price;
        prev.qty_sold += qty;
        prev.total_cost += unitCost * qty;
        prev.total_revenue += lineRevenue;
        prev.discount_allocated += allocatedDiscount;
        partSalesMap.set(pName, prev);
      }

      const soldPartsDetail = Array.from(partSalesMap.values())
        .map((p) => {
          const netProfit = p.total_revenue - p.discount_allocated - p.total_cost;
          return {
            ...p,
            unit_cost_price: Number(p.unit_cost_price.toFixed(2)),
            unit_selling_price: Number(
              (p.qty_sold > 0 ? p.total_revenue / p.qty_sold : p.unit_selling_price).toFixed(2)
            ),
            total_cost: Number(p.total_cost.toFixed(2)),
            total_revenue: Number(p.total_revenue.toFixed(2)),
            discount_allocated: Number(p.discount_allocated.toFixed(2)),
            net_profit: Number(netProfit.toFixed(2)),
          };
        })
        .sort((a, b) => b.total_revenue - a.total_revenue);

      const netProfitAfterDiscount = Number(
        (totalRevenue - discountTotal - totalCost).toFixed(2)
      );

      const staffMap = new Map();
      for (const b of bills) {
        const key = b.created_by || 'Unknown';
        const staffName = resolveStaffName(b.created_by, b.created_by_name || b.staff_name);
        const prev = staffMap.get(key) || {
          staff_id: key,
          staff_name: staffName,
          bills_count: 0,
          sales_total: 0,
          cash_collected: 0,
        };
        prev.bills_count += 1;
        prev.sales_total += Number(b.total_amount || 0);
        if (isCashMethod(b.payment_method)) {
          prev.cash_collected += Number(b.paid_amount || 0);
        }
        staffMap.set(key, prev);
      }

      const lowStockParts = (partsRows || [])
        .map((p) => ({
          part_name: p.part_name || p.name || `Part #${p.id}`,
          unit_cost_price: Number(p.cost_price ?? p.purchase_price ?? 0),
          stock: Number(p.current_stock ?? p.stock_qty ?? 0),
          min_stock: Number(p.min_stock_alert ?? p.min_stock ?? 0),
        }))
        .filter((p) => p.min_stock > 0 && p.stock <= p.min_stock)
        .slice(0, 8);

      const audits = auditsRows || [];
      const mismatchCount = audits.filter((a) =>
        String(a.status || '').toLowerCase().includes('mismatch')
      ).length;

      const salesVsCashDiff = Number(
        (salesTotal - totalCashCollection).toFixed(2)
      );

      const billsBreakdown = bills.map((b) => ({
        bill_number: b.bill_number,
        staff_name: resolveStaffName(b.created_by, b.created_by_name || b.staff_name),
        payment_method: b.payment_method,
        bill_amount: Number(b.total_amount || 0),
        paid_amount: Number(b.paid_amount || 0),
        due_amount: Number(b.due_amount || 0),
        overpaid_extra: Math.max(0, Number(b.paid_amount || 0) - Number(b.total_amount || 0)),
      }));

      const updatedSummary = {
        ...summary,
        old_due_collections: finalDueSummary,
        part_activity_logs: resolvedPartActivityLogs,
      };
      setOpsSummary(updatedSummary);

      const computedReport = {
        from_date: fromDate,
        to_date: toDate,
        source: 'sql_with_cost_and_discount',
        bills_count: bills.length,
        sales_total: Number(salesTotal.toFixed(2)),
        discount_total: Number(discountTotal.toFixed(2)),
        paid_total: Number(paidTotal.toFixed(2)),
        new_bill_cash_total: Number(newBillCashTotal.toFixed(2)),
        old_due_cash_collected: oldDueCashCollected,
        total_cash_collection: totalCashCollection,
        upi_total: Number(upiTotal.toFixed(2)),
        bills_breakdown: billsBreakdown,
        sales_vs_cash_comparison: {
          new_bills_sales_total: Number(salesTotal.toFixed(2)),
          total_cash_collection: totalCashCollection,
          difference: salesVsCashDiff,
          has_large_gap: Math.abs(salesVsCashDiff) >= 500,
        },
        total_due: Number(totalDue.toFixed(2)),
        due_bills_count: dueRows.length,
        total_cost_price: Number(totalCost.toFixed(2)),
        total_revenue: Number(totalRevenue.toFixed(2)),
        net_profit_after_discount: netProfitAfterDiscount,
        missing_cost_items_count: missingCostCount,
        sold_parts_detail: soldPartsDetail,
        parts_cost_catalog: catalogCostPrice,
        audits_count: audits.length,
        mismatch_count: mismatchCount,
        low_stock_count: lowStockParts.length,
        low_stock_parts: lowStockParts,
        top_parts: soldPartsDetail.slice(0, 6).map((p) => ({
          part_name: p.part_name,
          unit_cost_price: p.unit_cost_price,
          revenue: p.total_revenue,
          qty_sold: p.qty_sold,
          profit: p.net_profit,
        })),
        staff_performance: Array.from(staffMap.values()).sort(
          (a, b) => b.sales_total - a.sales_total
        ),
        payment_chart: [
          { name: 'Cash Collect', amount: totalCashCollection },
          { name: 'UPI', amount: Number(upiTotal.toFixed(2)) },
          { name: 'Sales (Bills)', amount: Number(salesTotal.toFixed(2)) },
        ],
      };

      setReport(computedReport);
      return { report: computedReport, summary: updatedSummary };
    } catch (err) {
      setError(err?.message || 'রিপোর্ট ডেটা আনা যায়নি।');
      return null;
    } finally {
      setReportLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchManagerReport(dateFrom, dateTo);
  }, [dateFrom, dateTo, fetchManagerReport]);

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
      return (report.top_parts || []).map((p) => ({
        name: String(p.part_name || '').slice(0, 14),
        fullName: String(p.part_name || ''),
        amount: Number(p.revenue || 0),
        profit: Number(p.profit || 0),
        unitCost: Number(p.unit_cost_price || 0),
        qtySold: Number(p.qty_sold || 0),
      }));
    }
    if (chartMode === 'staff') {
      return (report.staff_performance || []).map((s) => ({
        name: String(s.staff_name || s.staff_id || 'Unknown').slice(0, 14),
        fullName: String(s.staff_name || s.staff_id || 'Unknown'),
        amount: Number(s.sales_total || 0),
      }));
    }
    if (Array.isArray(report.payment_chart) && report.payment_chart.length > 0) {
      return report.payment_chart.map((item) => ({
        ...item,
        fullName: item.name,
      }));
    }
    return [
      {
        name: 'Cash Collect',
        fullName: 'Cash Collect',
        amount: Number(report.total_cash_collection || 0),
      },
      { name: 'UPI', fullName: 'UPI', amount: Number(report.upi_total || 0) },
      {
        name: 'Sales',
        fullName: 'Range Sales',
        amount: Number(report.sales_total || 0),
      },
    ];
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
        const inferred = inferRangeFromQuestion(userText, {
          from: dateFrom,
          to: dateTo,
        });
        if (inferred.from !== dateFrom || inferred.to !== dateTo) {
          setPreset('custom');
          setDateFrom(inferred.from);
          setDateTo(inferred.to);
        }

        const verified = await fetchManagerReport(inferred.from, inferred.to);

        const recentConversation = currentHistory
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'Auditor'}: ${m.text}`)
          .join('\n');

        finalPrompt = [
          'You are a smart, helpful, SQL-grounded Business Manager for Chakraborty Bike Parts.',
          'Answer ONLY in simple, natural Bengali script (plain text, NO ** markdown bold markers).',
          'CONVERSATION & FOLLOW-UP RULES:',
          '- Always read RECENT_CONVERSATION to understand follow-up questions like "কীভাবে?", "কী বিক্রি করে?", "কেন?", "তার দাম কত?".',
          '- Never show raw UUIDs to the user; always use `staff_name` from `staff_performance` or `bills_breakdown`.',
          '- When asked about due settlements ("কতজন বকেয়া শোধ করেছে?"), always check `CLEAN_OPS_SUMMARY.old_due_collections.records` and list customer names, amount paid, and payment method.',
          '- When asked about suspicious entries or cash mismatch ("সন্দেহজনক মান" or "ক্যাশ কেন বেশি"), check `bills_breakdown` for `overpaid_extra > 0` (where paid_amount is higher than bill_amount, e.g., typing 17800 instead of 1780) and clearly point out the exact bill number and amount.',
          '- When asked if anyone added, edited, deleted, or adjusted stock of any parts ("কেউ কি পার্টস অ্যাড বা এডিট করেছে?"), check CLEAN_OPS_SUMMARY.part_activity_logs and clearly list the staff_name, time, and exact part details. If part_activity_logs is empty, clearly state that no parts were added or edited in the selected date range.',
          '- Give a clear, direct, and complete answer to what the user asked without dumping unrelated sections unless asked for "পুরো রিপোর্ট দাও".',
          'DATA RULES:',
          '1. Use ONLY numbers from VERIFIED_SQL_REPORT and CLEAN_OPS_SUMMARY.',
          '2. Always check `VERIFIED_SQL_REPORT.parts_cost_catalog` (as well as `sold_parts_detail`) for the latest added or edited part prices (`unit_cost_price`, `retail_price`, `retail_mrp`, `mechanic_price`, `mechanic_rate`), live `stock`, and details (even for partial/spelling variations like helmet/helmate).',
          '3. Profit must ALWAYS be discount-adjusted `net_profit_after_discount`.',
          '4. Waived dues are NOT cash/UPI collections.',
          `APP_SECTIONS:
${JSON.stringify(APP_SECTIONS_MAP)}`,
          `VERIFIED_SQL_REPORT:
${JSON.stringify(verified?.report || {})}`,
          `CLEAN_OPS_SUMMARY:
${JSON.stringify(verified?.summary || {})}`,
          `RECENT_CONVERSATION:
${recentConversation}`,
          `Current Question: ${userText}`,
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
            <p className="py-2 text-xs text-slate-500">
              SQL রিপোর্ট যাচাই হচ্ছে...
            </p>
          ) : (
            report && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">বিক্রি (নতুন বিল)</p>
                    <p className="text-sm font-extrabold text-slate-900">
                      ₹{Number(report.sales_total || 0).toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">
                      নিট লাভ (ছাড় বাদে)
                    </p>
                    <p className="text-sm font-extrabold text-emerald-700">
                      ₹{Number(report.net_profit_after_discount || 0).toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">মোট ক্যাশ আদায়</p>
                    <p className="text-sm font-extrabold text-blue-700">
                      ₹{Number(report.total_cash_collection || 0).toFixed(0)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <p className="text-[11px] text-slate-500">
                      ডিউ মকুব (রেঞ্জ)
                    </p>
                    <p className="text-sm font-extrabold text-amber-700">
                      ₹{Number(opsSummary?.due_waivers?.total_waived || 0).toFixed(0)}
                    </p>
                  </div>
                </div>

                <div className="h-52 w-full rounded-lg border border-slate-100 bg-slate-50/50 p-2">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-600">
                    <span className="flex items-center gap-1">
                      <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
                      Chart ({dateFrom} → {dateTo})
                    </span>
                    <div className="flex gap-1">
                      {[
                        { id: 'payment', label: 'Payment' },
                        { id: 'parts', label: 'Top Parts' },
                        { id: 'staff', label: 'Staff' },
                      ].map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setChartMode(c.id)}
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            chartMode === c.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {chartData.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-400">
                      এই রেঞ্জে চার্টের ডেটা নেই।
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height="84%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip content={<ChartTooltip chartMode={chartMode} />} />
                        <Bar
                          dataKey="amount"
                          name="Amount"
                          fill="#2563eb"
                          radius={[6, 6, 0, 0]}
                        />
                        {chartMode === 'parts' && (
                          <Bar
                            dataKey="profit"
                            name="Net Profit"
                            fill="#10b981"
                            radius={[6, 6, 0, 0]}
                          />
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
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      <div className="min-h-[240px] max-h-[400px] space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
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
              ? 'যেমন: আজ কী কী বিক্রি হয়েছে? বা আজ কতজন বকেয়া শোধ করেছে?'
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
