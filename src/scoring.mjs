import { query, withTransaction, isDbConfigured } from './db.mjs';
import { appendStatusLog } from './audit.mjs';

/**
 * Pure scoring formula as required:
 * score = (0.55 * resolution_rate + 0.30 * speed_factor - 0.15 * dispute_penalty) * 100
 * Bounded strictly between 0 and 100.
 */
export function calculateScoreFormula({ resolution_rate = 0, speed_factor = 0, dispute_penalty = 0 }) {
  const r = Math.max(0, Math.min(1, Number(resolution_rate) || 0));
  const s = Math.max(0, Math.min(1, Number(speed_factor) || 0));
  const d = Math.max(0, Math.min(1, Number(dispute_penalty) || 0));

  const raw = (0.55 * r + 0.30 * s - 0.15 * d) * 100;
  return Math.max(0, Math.min(100, Math.round(raw * 100) / 100));
}

/**
 * Calculates ward metrics from raw complaints and verifications.
 */
export function calculateWardMetrics(complaints = [], verifications = []) {
  const total = complaints.length;
  if (total === 0) {
    return {
      total: 0,
      closed: 0,
      resolution_rate: 0,
      speed_factor: 0,
      dispute_penalty: 0,
      avg_resolution_days: null,
      score: 0
    };
  }

  const closed = complaints.filter(c => c.status === 'Closed');
  const resolution_rate = closed.length / total;

  let avg_resolution_days = null;
  let speed_factor = 0;

  if (closed.length > 0) {
    const daysList = closed.map(c => {
      const created = new Date(c.created_at || c.createdAt).getTime();
      const closedAt = new Date(c.closed_at || c.closedAt).getTime();
      return Math.max(0, (closedAt - created) / (1000 * 60 * 60 * 24));
    });

    const sumDays = daysList.reduce((acc, d) => acc + d, 0);
    avg_resolution_days = +(sumDays / closed.length).toFixed(2);

    // Speed factor: 1.0 for <= 1 day, tapering to 0 for 14+ days, combined with timely closure (<= 7 days)
    const timelyCount = daysList.filter(d => d <= 7).length;
    const timelyRatio = timelyCount / closed.length;
    const continuousFactor = Math.max(0, Math.min(1, 1 - (avg_resolution_days / 14)));
    speed_factor = timelyRatio * 0.5 + continuousFactor * 0.5;
  }

  // Identify complaints that had disputes (rejections)
  const disputedComplaintIds = new Set();
  for (const v of verifications) {
    if (v.confirmed === false) {
      disputedComplaintIds.add(v.complaint_id || v.complaint);
    }
  }
  for (const c of complaints) {
    if ((c.round && c.round > 1) || (Array.isArray(c.votes) && c.votes.some(v => v.confirmed === false))) {
      disputedComplaintIds.add(c.id);
    }
  }

  const dispute_penalty = Math.min(1, disputedComplaintIds.size / total);

  const score = calculateScoreFormula({
    resolution_rate,
    speed_factor,
    dispute_penalty
  });

  return {
    total,
    closed: closed.length,
    resolution_rate: +resolution_rate.toFixed(4),
    speed_factor: +speed_factor.toFixed(4),
    dispute_penalty: +dispute_penalty.toFixed(4),
    avg_resolution_days,
    score
  };
}

/**
 * Recalculates and saves scores for all wards.
 * Can be called by a scheduled job or by an admin-only endpoint.
 * @param {Object} options
 * @param {Date} [options.date] - Optional date to snapshot (defaults to now)
 * @param {string} [options.actorId] - ID of actor triggering recalculation (default 'system')
 * @returns {Promise<Array>} Array of updated ward score objects
 */
export async function recalculateAllWardScores({ date = new Date(), actorId = 'system' } = {}) {
  if (!isDbConfigured()) {
    throw new Error('Database is not configured.');
  }

  const dayStr = new Date(+date + 19800000).toISOString().slice(0, 10); // India time day key

  // Fetch all wards
  const wardsRes = await query('SELECT id, ward_no, name, short_code, lat, lng, color FROM wards WHERE active = TRUE ORDER BY id ASC');
  const wards = wardsRes.rows;

  const results = [];

  for (const ward of wards) {
    // Fetch complaints for this ward
    const complaintsRes = await query(
      'SELECT id, status, created_at, closed_at, round FROM complaints WHERE ward_id = $1 AND simulated IS NOT TRUE',
      [ward.id]
    );

    // Fetch verifications for this ward's complaints
    const verifRes = await query(
      `SELECT v.complaint_id, v.confirmed 
       FROM verifications v
       JOIN complaints c ON v.complaint_id = c.id
       WHERE c.ward_id = $1 AND c.simulated IS NOT TRUE`,
      [ward.id]
    );

    const metrics = calculateWardMetrics(complaintsRes.rows, verifRes.rows);

    // Upsert into ward_scores table
    await query(
      `INSERT INTO ward_scores (
         ward_id, day, score, resolution_rate, speed_factor, dispute_penalty,
         total_complaints, closed_complaints, avg_resolution_days, calculated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (ward_id, day) DO UPDATE SET
         score = EXCLUDED.score,
         resolution_rate = EXCLUDED.resolution_rate,
         speed_factor = EXCLUDED.speed_factor,
         dispute_penalty = EXCLUDED.dispute_penalty,
         total_complaints = EXCLUDED.total_complaints,
         closed_complaints = EXCLUDED.closed_complaints,
         avg_resolution_days = EXCLUDED.avg_resolution_days,
         calculated_at = NOW()`,
      [
        ward.id,
        dayStr,
        metrics.score,
        metrics.resolution_rate,
        metrics.speed_factor,
        metrics.dispute_penalty,
        metrics.total,
        metrics.closed,
        metrics.avg_resolution_days
      ]
    );

    results.push({
      ward_id: ward.id,
      name: ward.name,
      day: dayStr,
      ...metrics
    });
  }

  // Record recalculation event in complaint_status_log
  await appendStatusLog({
    complaintId: null,
    action: 'Scores recalculated',
    actorId,
    detail: `Recalculated scores for ${wards.length} wards on ${dayStr}`
  });

  return results;
}

