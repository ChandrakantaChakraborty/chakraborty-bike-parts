import { supabase } from '../config/supabase';

export async function recordActivityLog({
  userId,
  userName,
  userRole,
  actionType,
  entityType,
  entityId = null,
  description,
  metadata = {},
}) {
  if (!userId || !userName || !userRole) return;

  const { error } = await supabase.from('activity_logs').insert({
    user_id: userId,
    user_name: userName,
    user_role: userRole,
    action_type: actionType,
    entity_type: entityType,
    entity_id: entityId ? String(entityId) : null,
    description,
    metadata,
  });

  if (error) {
    console.error('Failed to write activity log:', error.message);
  }
}

export async function logActivity(action, details = {}) {
  try {
    console.log('[Activity Log]:', action, details);
  } catch (_) {}
}
