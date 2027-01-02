import { supabase } from '../config/supabase';

const ROLE_ENUM_VALUES = new Set([
  'owner',
  'admin',
  'super_admin',
  'manager',
  'staff',
  'cashier',
  'auditor',
]);

export const DUE_SORT_OPTIONS = [
  { value: 'oldest', label: 'পুরোনো -> নতুন ডিউ' },
  { value: 'newest', label: 'নতুন -> পুরোনো ডিউ' },
  { value: 'highest', label: 'বেশি -> কম ডিউ' },
];

export const APP_SECTIONS_MAP = [
  {
    route: '/pos',
    tab: 'POS Bill',
    file: 'src/pages/PosBilling.jsx',
    features: [
      'Retail / Mechanic rate toggle (per shop)',
      'Barcode / QR camera scan & search',
      'Cart quantity controls (pcs / kg / pack)',
      'Customer / Mechanic name & phone suggestions',
      'Cash / UPI / Due payment & partial paid input',
      'WhatsApp (text/PDF/PNG) & Thermal Print',
    ],
  },
  {
    route: '/inventory',
    tab: 'Stock / Parts',
    file: 'src/pages/Parts.jsx',
    features: [
      'Item CRUD (piece / weight / pack)',
      'Cost price & retail/mechanic rates',
      'Shop & Godown stock management',
    ],
  },
  {
    route: '/blind-audit',
    tab: 'Audit',
    file: 'src/pages/BlindAudit.jsx',
    features: ['Blind physical stock count', 'Variance check'],
  },
  {
    route: '/cash-closing',
    tab: 'Cash',
    file: 'src/pages/CashClosing.jsx',
    features: ['Day-end cash reconciliation', 'Drawer closing'],
  },
  {
    route: '/logs',
    tab: 'Logs',
    file: 'src/pages/ActivityLogs.jsx',
    features: ['Immutable activity logs', 'Actor profile & buyer metadata'],
  },
  {
    route: '/ai',
    tab: 'AI',
    file: 'src/pages/AiAssistant.jsx + App.jsx (DueLedgerSection)',
    features: [
      'AI Auditor chat & profit/cost snapshot',
      'Customer-grouped & date-wise Due Ledger with sort & search',
      'Per-date dropdown for purchased items, totals & due',
      'Partial/full due settlement (FIFO or per-bill) & save',
    ],
  },
];

function normalizeRole(role) {
  if (!role || typeof role !== 'string') return 'staff';
  const cleaned = role.trim().toLowerCase().replace(/\s+/g, '_');
  return ROLE_ENUM_VALUES.has(cleaned) ? cleaned : 'staff';
}

function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function formatDateKey(dateInput) {
  if (!dateInput) return 'unknown-date';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'unknown-date';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateLabel(dateInput) {
  if (!dateInput) return 'তারিখ নেই';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'তারিখ নেই';
  return d.toLocaleDateString('bn-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(3)));
}

function pickCustomerInfo(bill = {}, itemsByBillId = new Map()) {
  const customerName =
    bill.customer_name ||
    bill.mechanic_name ||
    bill.client_name ||
    bill.buyer_name ||
    bill.party_name ||
    'Walk-in Customer';

  const customerPhone =
    bill.customer_phone ||
    bill.mechanic_phone ||
    bill.phone ||
    bill.mobile ||
    bill.contact_number ||
    '-';

  const totalAmount =
    Number(bill.total_amount ?? bill.total ?? bill.grand_total ?? 0) || 0;
  const paidAmount =
    Number(bill.paid_amount ?? bill.amount_paid ?? bill.cash_paid ?? 0) || 0;
  const rawDue =
    bill.due_amount ??
    bill.balance_due ??
    bill.due ??
    Math.max(0, totalAmount - paidAmount);

  const dueAmount = Math.max(0, Number(rawDue) || 0);
  const createdAt = bill.created_at || bill.bill_date || bill.date || null;

  const billItems = itemsByBillId.get(String(bill.id)) || [];
  const itemsSummary =
    billItems.length > 0
      ? billItems
          .map((it) => {
            const name = it.part_name || it.name || `Item #${it.part_id}`;
            const qty = Number(it.qty ?? it.quantity ?? 1) || 1;
            const unitPrice = Number(it.unit_price ?? it.price ?? 0) || 0;
            return `${name} × ${formatQty(qty)}${unitPrice ? ` (₹${unitPrice})` : ''}`;
          })
          .join(', ')
      : '-';

  const phoneKey = normalizePhoneKey(customerPhone);
  const nameKey = String(customerName || 'walk-in').trim().toLowerCase();
  const customerKey = phoneKey ? `phone:${phoneKey}` : `name:${nameKey}`;

  return {
    billId: bill.id ?? null,
    billNumber:
      bill.bill_number || bill.invoice_no || (bill.id ? `#${bill.id}` : '-'),
    customerKey,
    customerName,
    customerPhone,
    paymentMethod: bill.payment_method || 'due',
    totalAmount,
    paidAmount,
    dueAmount,
    createdAt,
    dateKey: formatDateKey(createdAt),
    dateLabel: formatDateLabel(createdAt),
    items: billItems,
    itemsSummary,
  };
}

async function resolveActor({ userId, userName, userRole, shopId }) {
  let resolvedId = userId ?? null;
  let resolvedName = userName ?? null;
  let resolvedRole = userRole ?? null;
  let resolvedShopId = shopId ?? null;

  try {
    if (!resolvedId) {
      const { data: authData } = await supabase.auth.getUser();
      const authUser = authData?.user;
      if (authUser) {
        resolvedId = authUser.id;
        resolvedName =
          resolvedName ||
          authUser.user_metadata?.full_name ||
          authUser.user_metadata?.name ||
          authUser.email ||
          null;
        resolvedRole = resolvedRole || authUser.user_metadata?.role || null;
      }
    }

    if (resolvedId && (!resolvedName || !resolvedRole || !resolvedShopId)) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', resolvedId)
        .maybeSingle();

      if (profile) {
        resolvedName =
          resolvedName ||
          profile.full_name ||
          profile.display_name ||
          profile.username ||
          profile.email ||
          null;
        resolvedRole = resolvedRole || profile.role || null;
        resolvedShopId = resolvedShopId || profile.shop_id || null;
      }
    }
  } catch (_) {}

  return {
    userId: resolvedId,
    userName: resolvedName || 'Unknown User',
    userRole: normalizeRole(resolvedRole),
    shopId: resolvedShopId,
  };
}

export async function recordActivityLog({
  userId = null,
  userName = null,
  userRole = null,
  shopId = null,
  actionType,
  entityType = 'system',
  entityId = null,
  description = '',
  metadata = {},
}) {
  if (!actionType) return { ok: false, error: 'Missing actionType' };

  const metaObj = metadata && typeof metadata === 'object' ? metadata : {};
  const actor = await resolveActor({
    userId,
    userName,
    userRole,
    shopId: shopId || metaObj.shop_id || metaObj.shopId || null,
  });

  const customerName =
    metaObj.customer_name ||
    metaObj.customerName ||
    metaObj.mechanic_name ||
    null;
  const customerPhone =
    metaObj.customer_phone ||
    metaObj.customerPhone ||
    metaObj.phone ||
    null;

  const safeMetadata = {
    ...metaObj,
    ...(actor.shopId ? { shop_id: actor.shopId } : {}),
    ...(customerName ? { customer_name: customerName } : {}),
    ...(customerPhone ? { customer_phone: customerPhone } : {}),
    logged_at: new Date().toISOString(),
  };

  const customerTag =
    customerName || customerPhone
      ? ` | Buyer: ${customerName || 'Unknown'} (${customerPhone || '-'})`
      : '';

  const payload = {
    user_id: actor.userId,
    user_name: actor.userName,
    user_role: actor.userRole,
    action_type: String(actionType),
    entity_type: String(entityType || 'system'),
    entity_id:
      entityId !== null && entityId !== undefined ? String(entityId) : null,
    description: `${
      description ||
      (typeof metadata === 'string' ? metadata : String(actionType))
    }${customerTag}`,
    metadata: safeMetadata,
  };

  const { data, error } = await supabase
    .from('activity_logs')
    .insert(payload)
    .select()
    .maybeSingle();

  if (error) {
    console.error('Failed to write activity log:', error.message, payload);
    return { ok: false, error: error.message };
  }

  return { ok: true, data };
}

export async function logActivity(action, details = {}) {
  try {
    const isObject =
      details && typeof details === 'object' && !Array.isArray(details);
    const detailObj = isObject ? details : {};

    const description =
      detailObj.description ||
      detailObj.message ||
      (typeof details === 'string' ? details : JSON.stringify(detailObj));

    return await recordActivityLog({
      userId: detailObj.userId ?? detailObj.user_id ?? null,
      userName: detailObj.userName ?? detailObj.user_name ?? null,
      userRole: detailObj.userRole ?? detailObj.user_role ?? null,
      shopId:
        detailObj.shopId ??
        detailObj.shop_id ??
        detailObj.metadata?.shop_id ??
        null,
      actionType: action,
      entityType: detailObj.entityType ?? detailObj.entity_type ?? 'app',
      entityId: detailObj.entityId ?? detailObj.entity_id ?? null,
      description,
      metadata: detailObj.metadata ?? (isObject ? detailObj : { value: details }),
    });
  } catch (err) {
    console.error('logActivity error:', err?.message || err);
    return { ok: false, error: err?.message || 'Unknown error' };
  }
}

export async function getRecentActivityLogs(limit = 50, shopId = null) {
  const { data, error } = await supabase
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(shopId ? Math.max(limit * 3, 150) : limit);

  if (error) {
    console.error('Failed to fetch activity logs:', error.message);
    return [];
  }

  const rows = data || [];
  if (!shopId) return rows.slice(0, limit);

  return rows
    .filter((r) => {
      const rowShop = r.shop_id || r.metadata?.shop_id || null;
      return String(rowShop || '') === String(shopId);
    })
    .slice(0, limit);
}

export function sortDueEntries(entries = [], sortBy = 'highest') {
  const list = [...entries];

  if (sortBy === 'oldest') {
    return list.sort(
      (a, b) =>
        new Date(a.createdAt || 0).getTime() -
        new Date(b.createdAt || 0).getTime()
    );
  }

  if (sortBy === 'newest') {
    return list.sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime()
    );
  }

  return list.sort((a, b) => (b.dueAmount || 0) - (a.dueAmount || 0));
}

export function groupDueEntriesByCustomer(entries = [], sortBy = 'highest') {
  const map = new Map();

  for (const entry of entries) {
    const key = entry.customerKey;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        customerKey: key,
        customerName: entry.customerName,
        customerPhone: entry.customerPhone,
        totalPurchase: entry.totalAmount || 0,
        totalPaid: entry.paidAmount || 0,
        totalDue: entry.dueAmount || 0,
        billCount: 1,
        oldestCreatedAt: entry.createdAt,
        newestCreatedAt: entry.createdAt,
        entries: [entry],
        dateGroups: [],
      });
    } else {
      existing.totalPurchase += entry.totalAmount || 0;
      existing.totalPaid += entry.paidAmount || 0;
      existing.totalDue += entry.dueAmount || 0;
      existing.billCount += 1;

      if (
        entry.createdAt &&
        (!existing.oldestCreatedAt ||
          new Date(entry.createdAt) < new Date(existing.oldestCreatedAt))
      ) {
        existing.oldestCreatedAt = entry.createdAt;
      }

      if (
        entry.createdAt &&
        (!existing.newestCreatedAt ||
          new Date(entry.createdAt) > new Date(existing.newestCreatedAt))
      ) {
        existing.newestCreatedAt = entry.createdAt;
      }

      if (existing.customerPhone === '-' && entry.customerPhone !== '-') {
        existing.customerPhone = entry.customerPhone;
      }

      existing.entries.push(entry);
    }
  }

  const groups = Array.from(map.values()).map((group) => {
    const sortedEntries = sortDueEntries(
      group.entries,
      sortBy === 'highest' ? 'oldest' : sortBy
    );

    const dateMap = new Map();
    for (const item of sortedEntries) {
      const dk = item.dateKey || 'unknown-date';
      const dg = dateMap.get(dk);
      if (!dg) {
        dateMap.set(dk, {
          dateKey: dk,
          dateLabel: item.dateLabel,
          totalPurchase: item.totalAmount || 0,
          totalPaid: item.paidAmount || 0,
          totalDue: item.dueAmount || 0,
          bills: [item],
        });
      } else {
        dg.totalPurchase += item.totalAmount || 0;
        dg.totalPaid += item.paidAmount || 0;
        dg.totalDue += item.dueAmount || 0;
        dg.bills.push(item);
      }
    }

    const dateGroups = Array.from(dateMap.values()).sort((a, b) => {
      if (sortBy === 'newest') {
        return b.dateKey.localeCompare(a.dateKey);
      }
      return a.dateKey.localeCompare(b.dateKey);
    });

    return {
      ...group,
      entries: sortedEntries,
      dateGroups,
    };
  });

  if (sortBy === 'oldest') {
    return groups.sort(
      (a, b) =>
        new Date(a.oldestCreatedAt || 0).getTime() -
        new Date(b.oldestCreatedAt || 0).getTime()
    );
  }

  if (sortBy === 'newest') {
    return groups.sort(
      (a, b) =>
        new Date(b.newestCreatedAt || 0).getTime() -
        new Date(a.newestCreatedAt || 0).getTime()
    );
  }

  return groups.sort((a, b) => (b.totalDue || 0) - (a.totalDue || 0));
}

export async function getDueLedger({
  sortBy = 'highest',
  search = '',
  shopId = null,
} = {}) {
  let queryBills = supabase
    .from('bills')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300);

  if (shopId) {
    queryBills = queryBills.eq('shop_id', shopId);
  }

  const { data: bills, error } = await queryBills;

  if (error) {
    console.error('Failed to fetch due ledger:', error.message);
    return { items: [], customers: [], totalDue: 0 };
  }

  const billIds = (bills || []).map((b) => b.id).filter(Boolean);
  const itemsByBillId = new Map();

  if (billIds.length > 0) {
    let itemsQuery = supabase
      .from('bill_items')
      .select('bill_id, part_id, part_name, qty, unit_price, line_total')
      .in('bill_id', billIds);
    if (shopId) itemsQuery = itemsQuery.eq('shop_id', shopId);

    const { data: items, error: itemsErr } = await itemsQuery;

    if (!itemsErr && Array.isArray(items)) {
      for (const it of items) {
        const key = String(it.bill_id);
        const arr = itemsByBillId.get(key) || [];
        arr.push(it);
        itemsByBillId.set(key, arr);
      }
    }
  }

  const query = String(search || '').trim().toLowerCase();

  const dueItems = (bills || [])
    .map((b) => pickCustomerInfo(b, itemsByBillId))
    .filter((entry) => entry.dueAmount > 0)
    .filter((entry) => {
      if (!query) return true;
      return (
        entry.customerName.toLowerCase().includes(query) ||
        entry.customerPhone.toLowerCase().includes(query) ||
        entry.itemsSummary.toLowerCase().includes(query) ||
        String(entry.billNumber).toLowerCase().includes(query)
      );
    });

  const sortedItems = sortDueEntries(dueItems, sortBy);
  const customers = groupDueEntriesByCustomer(dueItems, sortBy);
  const totalDue = Number(
    sortedItems.reduce((sum, item) => sum + item.dueAmount, 0).toFixed(2)
  );

  return {
    items: sortedItems,
    customers,
    totalDue,
  };
}

export async function settleDuePayment({
  billId,
  amountPaidNow,
  paymentMethod = 'cash',
  shopId = null,
}) {
  const payAmt = Number(amountPaidNow);
  if (!billId || !Number.isFinite(payAmt) || payAmt <= 0) {
    return { ok: false, error: 'সঠিক শোধের পরিমাণ দিন।' };
  }

  let fetchQ = supabase.from('bills').select('*').eq('id', billId);
  if (shopId) fetchQ = fetchQ.eq('shop_id', shopId);

  const { data: bill, error: fetchErr } = await fetchQ.single();

  if (fetchErr || !bill) {
    return { ok: false, error: fetchErr?.message || 'বিল পাওয়া যায়নি।' };
  }

  const totalAmount =
    Number(bill.total_amount ?? bill.total ?? bill.grand_total ?? 0) || 0;
  const prevPaid =
    Number(bill.paid_amount ?? bill.amount_paid ?? bill.cash_paid ?? 0) || 0;
  const prevDue = Math.max(
    0,
    Number(bill.due_amount ?? totalAmount - prevPaid) || 0
  );

  const appliedPay = Math.min(payAmt, prevDue);
  const nextPaid = Number((prevPaid + appliedPay).toFixed(2));
  const nextDue = Math.max(0, Number((prevDue - appliedPay).toFixed(2)));

  const updatePayload = {
    paid_amount: nextPaid,
    due_amount: nextDue,
    payment_method: nextDue === 0 ? paymentMethod : bill.payment_method || 'due',
  };

  let updQ = supabase.from('bills').update(updatePayload).eq('id', billId);
  if (shopId) updQ = updQ.eq('shop_id', shopId);

  const { data: updated, error: updErr } = await updQ.select().single();

  if (updErr) {
    return { ok: false, error: updErr.message };
  }

  await logActivity('SETTLE_DUE', {
    shopId: shopId || bill.shop_id || null,
    entityType: 'bills',
    entityId: billId,
    description: `Due settled ₹${appliedPay} on ${bill.bill_number || `#${billId}`} via ${paymentMethod.toUpperCase()}. Remaining due: ₹${nextDue}`,
    metadata: {
      shop_id: shopId || bill.shop_id || null,
      bill_number: bill.bill_number || billId,
      customer_name: bill.customer_name || 'Walk-in Customer',
      customer_phone: bill.customer_phone || '-',
      settled_now: appliedPay,
      remaining_due: nextDue,
      payment_method: paymentMethod,
    },
  });

  return { ok: true, bill: updated, settledNow: appliedPay, remainingDue: nextDue };
}

export async function settleCustomerDuePayment({
  entries = [],
  amountPaidNow,
  paymentMethod = 'cash',
  shopId = null,
}) {
  const payAmt = Number(amountPaidNow);
  if (!Array.isArray(entries) || entries.length === 0) {
    return { ok: false, error: 'শোধ করার মতো কোনো বিল পাওয়া যায়নি।' };
  }
  if (!Number.isFinite(payAmt) || payAmt <= 0) {
    return { ok: false, error: 'সঠিক শোধের পরিমাণ দিন।' };
  }

  const ordered = [...entries].sort(
    (a, b) =>
      new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  let remainingToApply = payAmt;
  let totalSettledNow = 0;

  for (const entry of ordered) {
    if (remainingToApply <= 0) break;
    const due = Number(entry.dueAmount || 0);
    if (due <= 0 || !entry.billId) continue;

    const chunk = Math.min(remainingToApply, due);
    const res = await settleDuePayment({
      billId: entry.billId,
      amountPaidNow: chunk,
      paymentMethod,
      shopId,
    });

    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'শোধ সেভ করতে সমস্যা হয়েছে।',
        settledNow: totalSettledNow,
      };
    }

    totalSettledNow = Number((totalSettledNow + res.settledNow).toFixed(2));
    remainingToApply = Number((remainingToApply - chunk).toFixed(2));
  }

  const totalRemainingDue = ordered.reduce((sum, e) => {
    const orig = Number(e.dueAmount || 0);
    return sum + orig;
  }, 0);

  return {
    ok: true,
    settledNow: totalSettledNow,
    remainingDue: Math.max(0, Number((totalRemainingDue - totalSettledNow).toFixed(2))),
  };
}

export async function fetchAuditSnapshot(dueSortBy = 'highest', shopId = null) {
  let partsQ = supabase
    .from('parts')
    .select(
      'id, part_name, sku, part_number, current_stock, stock_qty, godown_stock, cost_price, purchase_price, retail_mrp, retail_price, mechanic_rate, mechanic_price'
    );
  let billsQ = supabase
    .from('bills')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  let itemsQ = supabase.from('bill_items').select('*').limit(500);

  if (shopId) {
    partsQ = partsQ.eq('shop_id', shopId);
    billsQ = billsQ.eq('shop_id', shopId);
    itemsQ = itemsQ.eq('shop_id', shopId);
  }

  const [partsRes, billsRes, billItemsRes, logs] = await Promise.all([
    partsQ,
    billsQ,
    itemsQ,
    getRecentActivityLogs(100, shopId),
  ]);

  const parts = partsRes.data || [];
  const bills = billsRes.data || [];
  const billItems = billItemsRes.data || [];

  const costMap = new Map();
  for (const p of parts) {
    const unitCost = Number(p.cost_price ?? p.purchase_price ?? 0) || 0;
    costMap.set(String(p.id), unitCost);
  }

  let totalRevenue = 0;
  let totalCost = 0;

  const itemsByBillId = new Map();
  for (const item of billItems) {
    const key = String(item.bill_id);
    const arr = itemsByBillId.get(key) || [];
    arr.push(item);
    itemsByBillId.set(key, arr);

    const qty = Number(item.qty ?? item.quantity ?? 0) || 0;
    const unitPrice =
      Number(item.unit_price ?? item.price ?? item.retail_price ?? 0) || 0;
    const unitCost =
      Number(
        item.unit_cost ??
          item.cost_price ??
          costMap.get(String(item.part_id)) ??
          0
      ) || 0;

    totalRevenue += qty * unitPrice;
    totalCost += qty * unitCost;
  }

  if (billItems.length === 0 && bills.length > 0) {
    for (const b of bills) {
      totalRevenue += Number(b.total_amount ?? b.total ?? 0) || 0;
    }
  }

  const normalizedBills = bills.map((b) => pickCustomerInfo(b, itemsByBillId));
  const dueLedger = sortDueEntries(
    normalizedBills.filter((b) => b.dueAmount > 0),
    dueSortBy
  );
  const groupedDueCustomers = groupDueEntriesByCustomer(dueLedger, dueSortBy);
  const totalDue = Number(
    dueLedger.reduce((sum, item) => sum + item.dueAmount, 0).toFixed(2)
  );

  return {
    appSectionsMap: APP_SECTIONS_MAP,
    partsCount: parts.length,
    billsCount: bills.length,
    totalRevenue,
    totalCost,
    estimatedProfit: totalRevenue - totalCost,
    totalDue,
    dueLedger,
    groupedDueCustomers,
    recentSalesWithBuyer: normalizedBills.slice(0, 30),
    logsCount: logs.length,
    recentLogs: logs.slice(0, 25),
    partsSample: parts.slice(0, 50),
  };
}
