import crypto from 'node:crypto';
import { query } from './db.mjs';

/**
 * Computes SHA-256 hex digest of a JSON-serializable object
 */
export function computeHash(value) {
  const jsonStr = JSON.stringify(value);
  return crypto.createHash('sha256').update(jsonStr, 'utf8').digest('hex');
}

/**
 * Appends a new event to complaint_status_log with cryptographic previous_hash and entry_hash.
 */
export async function appendStatusLog({
  complaintId = null,
  action,
  actorId = 'system',
  actorName = null,
  at = new Date().toISOString(),
  detail = '',
  client = null
}) {
  const runner = client ? (t, p) => client.query(t, p) : query;

  // Retrieve the latest event to find previous sequence and previous_hash
  const latestRes = await runner(
    'SELECT sequence, entry_hash FROM complaint_status_log ORDER BY sequence DESC LIMIT 1'
  );

  const previousSequence = latestRes.rows.length > 0 ? latestRes.rows[0].sequence : 0;
  const previousHash = latestRes.rows.length > 0 ? latestRes.rows[0].entry_hash : '0'.repeat(64);
  const sequence = previousSequence + 1;

  const eventPayload = {
    sequence,
    complaint: complaintId,
    action,
    actor: actorId,
    at,
    detail: detail || '',
    previous: previousHash
  };

  const entryHash = computeHash(eventPayload);

  await runner(
    `INSERT INTO complaint_status_log (
       sequence, complaint_id, action, actor_id, actor_name, detail, at, previous_hash, entry_hash
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      sequence,
      complaintId,
      action,
      actorId,
      actorName,
      detail || '',
      at,
      previousHash,
      entryHash
    ]
  );

  return {
    sequence,
    complaint: complaintId,
    action,
    actor: actorId,
    actorName,
    at,
    detail,
    previous: previousHash,
    hash: entryHash
  };
}

/**
 * Audits the complete complaint_status_log table from genesis to head.
 * Verifies that sequence is unbroken, previous_hash matches, and entry_hash matches recalculation.
 */
export async function verifyStatusLogChain() {
  const res = await query(
    `SELECT sequence, complaint_id, action, actor_id, detail, at, previous_hash, entry_hash
     FROM complaint_status_log
     ORDER BY sequence ASC`
  );

  const events = res.rows;
  let previous = '0'.repeat(64);

  for (let i = 0; i < events.length; i++) {
    const row = events[i];
    const expectedSequence = i + 1;

    if (row.sequence !== expectedSequence || row.previous_hash !== previous) {
      return {
        valid: false,
        checked: i,
        brokenAt: expectedSequence,
        events: events.map(formatEvent)
      };
    }

    const isoAt = new Date(row.at).toISOString();
    const payload = {
      sequence: row.sequence,
      complaint: row.complaint_id,
      action: row.action,
      actor: row.actor_id,
      at: isoAt,
      detail: row.detail || '',
      previous
    };

    const recalculatedHash = computeHash(payload);
    if (recalculatedHash !== row.entry_hash) {
      // In case date formatting differs slightly between DB driver and ISO string, try with exact row.at string
      const altPayload = { ...payload, at: row.at instanceof Date ? row.at.toISOString() : String(row.at) };
      if (computeHash(altPayload) !== row.entry_hash) {
        return {
          valid: false,
          checked: i,
          brokenAt: expectedSequence,
          events: events.map(formatEvent)
        };
      }
    }

    previous = row.entry_hash;
  }

  return {
    valid: true,
    checked: events.length,
    head: previous,
    events: events.map(formatEvent)
  };
}

function formatEvent(row) {
  return {
    id: row.id,
    sequence: row.sequence,
    complaint: row.complaint_id,
    action: row.action,
    actor: row.actor_id,
    actorName: row.actor_name,
    at: row.at instanceof Date ? row.at.toISOString() : String(row.at),
    detail: row.detail,
    previous: row.previous_hash,
    hash: row.entry_hash
  };
}

