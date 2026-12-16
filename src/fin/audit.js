const strip = (o) => {
  if (!o || typeof o !== 'object') return o ?? null;
  const { pw_hash, pw_salt, r2_key, ...rest } = o;
  return rest;
};

// Returns a prepared statement so callers can batch it with the change itself.
export function audit(db, userId, action, entity, entityId, before, after) {
  const s = (v) => (v == null ? null : JSON.stringify(strip(v)));
  return db
    .prepare('INSERT INTO fin_audit (user_id, action, entity, entity_id, before, after, at) VALUES (?,?,?,?,?,?,?)')
    .bind(userId ?? null, action, entity, entityId == null ? null : String(entityId), s(before), s(after), Date.now());
}
