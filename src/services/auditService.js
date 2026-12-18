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

function normalizeRole(role) {
  if (!role || typeof role !== 'string') return 'staff';
  const cleaned = role.trim().toLowerCase().replace(/\s+/g, '_');
  if (ROLE_ENUM_VALUES.has(cleaned)) return cleaned;
  return 'staff';
}

async function resolveActor({ userId, userName, userRole }) {
  let resolvedId = userId ?? null;
  let resolvedName = userName ?? null;
  let resolvedRole = userRole ?? null;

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

    if (resolvedId && (!resolvedName || !resolvedRole)) {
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
      }
    }
  } catch (_) {}

  return {
    userId: resolvedId,
    userName: resolvedName || 'Unknown User',
    userRole: normalizeRole(resolvedRole),
  };
}

export async function recordActivityLog({
  userId = null,
  userName = null,
  userRole = null,
  actionType,
  entityType = 'system',
  entityId = null,
  description = '',
  metadata = {},
}) {
  if (!actionType) return { ok: false, error: 'Missing actionType' };

  const actor = await resolveActor({ userId, userName, userRole });
  const safeMetadata = {
    ...(metadata && typeof metadata === 'object' ? metadata : {}),
    logged_at: new Date().toISOString(),
  };

  const payload = {
    user_id: actor.userId,
    user_name: actor.userName,
    user_role: actor.userRole,
    action_type: String(actionType),
    entity_type: String(entityType || 'system'),
    entity_id:
      entityId !== null && entityId !== undefined ? String(entityId) : null,
    description:
      description ||
      (typeof metadata === 'string' ? metadata : String(actionType)),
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
    const isObject = details && typeof details === 'object' && !Array.isArray(details);
    const detailObj = isObject ? details : {};

    const description =
      detailObj.description ||
      detailObj.message ||
      (typeof details === 'string'
        ? details
        : JSON.stringify(detailObj));

    return await recordActivityLog({
      userId: detailObj.userId ?? detailObj.user_id ?? null,
      userName: detailObj.userName ?? detailObj.user_name ?? null,
      userRole: detailObj.userRole ?? detailObj.user_role ?? null,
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

export async function getRecentActivityLogs(limit = 50) {
  const { data, error } = await supabase
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('Failed to fetch activity logs:', error.message);
    return [];
  }

  return data || [];
}

export async function fetchAuditSnapshot() {
  const [partsRes, billsRes, billItemsRes, logsRes] = await Promise.all([
    supabase
      .from('parts')
      .select('id, part_name, sku, part_number, current_stock, stock_qty, cost_price, purchase_price, retail_mrp, retail_price, mechanic_rate, mechanic_price'),
    supabase.from('bills').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('bill_items').select('*').limit(300),
    supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100),
  ]);

  const parts = partsRes.data || [];
  const bills = billsRes.data || [];
  const billItems = billItemsRes.data || [];
  const logs = logsRes.data || [];

  const costMap = new Map();
  for (const p of parts) {
    const unitCost = Number(p.cost_price ?? p.purchase_price ?? 0) || 0;
    costMap.set(String(p.id), unitCost);
  }

  let totalRevenue = 0;
  let totalCost = 0;

  for (const item of billItems) {
    const qty = Number(item.qty ?? item.quantity ?? 0) || 0;
    const unitPrice = Number(item.unit_price ?? item.price ?? item.retail_price ?? 0) || 0;
    const unitCost =
      Number(item.unit_cost ?? item.cost_price ?? costMap.get(String(item.part_id)) ?? 0) || 0;

    totalRevenue += qty * unitPrice;
    totalCost += qty * unitCost;
  }

  if (billItems.length === 0 && bills.length > 0) {
    for (const b of bills) {
      totalRevenue += Number(b.total_amount ?? b.total ?? 0) || 0;
    }
  }

  return {
    partsCount: parts.length,
    billsCount: bills.length,
    totalRevenue,
    totalCost,
    estimatedProfit: totalRevenue - totalCost,
    logsCount: logs.length,
    recentLogs: logs.slice(0, 25),
    partsSample: parts.slice(0, 50),
  };
}
