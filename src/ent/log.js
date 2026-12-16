/** A log line for the batch right after a write: it is added only if that write changed a row. */
export const logIfChanged = (db, user, action, entity, id, before, after) => db.prepare(
  'INSERT INTO ent_log (person, action, entity, entity_id, before, after, at) SELECT ?,?,?,?,?,?,? WHERE changes() > 0'
).bind(user.id, action, entity, id, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, Date.now());
