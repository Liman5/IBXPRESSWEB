const LS_AUDIT = 'ibx_audit_log';

export function loadAudit() {
  try {
    const raw = localStorage.getItem(LS_AUDIT);
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
}

export function pushAudit(action, actor = null, target = null, reason = null, meta = null) {
  try {
    const raw = localStorage.getItem(LS_AUDIT);
    const arr = raw ? JSON.parse(raw) : [];
    const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2,9)}`, ts: Date.now(), action, actor, target, reason, meta };
    arr.unshift(item);
    localStorage.setItem(LS_AUDIT, JSON.stringify(arr));
    return item;
  } catch (e) {
    console.error('pushAudit error', e);
    return null;
  }
}

export default { loadAudit, pushAudit };
