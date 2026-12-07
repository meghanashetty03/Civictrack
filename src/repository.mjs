import { query, withTransaction, isDbConfigured } from './db.mjs';
import { appendStatusLog } from './audit.mjs';
import { uploadPhoto } from './storage.mjs';
import { calculateWardMetrics, calculateScoreFormula } from './scoring.mjs';
import { AppError } from './domain.mjs';
import { emailReporter, emailWardOfficers } from './notifications.mjs';

export const CATEGORIES = [
  'Roads & potholes',
  'Streetlights',
  'Waste & sanitation',
  'Water & drainage',
  'Parks & public spaces'
];

export function calculateDistance(a, b) {
  const r = Math.PI / 180;
  const x = (b.lat - a.lat) * r;
  const y = (b.lng - a.lng) * r;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(y / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export async function getAllWards() {
  const res = await query('SELECT * FROM wards WHERE active = TRUE ORDER BY id ASC');
  return res.rows;
}

export async function getComplaintsWithVotes() {
  const compRes = await query(`
    SELECT c.*, w.name as ward_name 
    FROM complaints c
    JOIN wards w ON c.ward_id = w.id
    WHERE c.simulated IS NOT TRUE
    ORDER BY c.created_at DESC
  `);

  const verifRes = await query(`
    SELECT v.*, u.name as user_name
    FROM verifications v
    LEFT JOIN users u ON v.user_id = u.id
    ORDER BY v.created_at ASC
  `);

  const verificationsByComplaint = {};
  for (const v of verifRes.rows) {
    if (!verificationsByComplaint[v.complaint_id]) {
      verificationsByComplaint[v.complaint_id] = [];
    }
    verificationsByComplaint[v.complaint_id].push({
      id: v.id,
      actor: v.user_id ? String(v.user_id) : (v.actor_name || 'citizen'),
      actorName: v.user_name || v.actor_name || 'Citizen',
      confirmed: v.confirmed,
      round: v.round,
      at: v.created_at instanceof Date ? v.created_at.toISOString() : v.created_at
    });
  }

  return compRes.rows.map(c => {
    const allVotes = verificationsByComplaint[c.id] || [];
    const currentRoundVotes = allVotes.filter(v => v.round === c.round);
    return {
      id: c.id,
      title: c.title,
      description: c.description,
      category: c.category,
      ward: c.ward_id,
      wardName: c.ward_name,
      locationNote: c.location_note || '',
      lat: c.lat,
      lng: c.lng,
      reporter: c.reporter_id ? String(c.reporter_id) : (c.reporter_name || 'resident'),
      reporterName: c.reporter_name || 'Resident',
      status: c.status,
      photo: c.photo_url,
      fixNote: c.fix_note || '',
      fixPhoto: c.fix_photo_url || null,
      fixedAt: c.fixed_at ? (c.fixed_at instanceof Date ? c.fixed_at.toISOString() : c.fixed_at) : null,
      closedAt: c.closed_at ? (c.closed_at instanceof Date ? c.closed_at.toISOString() : c.closed_at) : null,
      round: c.round,
      simulated: c.simulated,
      createdAt: c.created_at instanceof Date ? c.created_at.toISOString() : c.created_at,
      votes: currentRoundVotes
    };
  });
}

export async function getSnapshots() {
  const res = await query(`
    SELECT ws.day, ws.ward_id, ws.score, ws.simulated, ws.calculated_at
    FROM ward_scores ws
    WHERE ws.simulated IS NOT TRUE
    ORDER BY ws.day ASC, ws.ward_id ASC
  `);

  const byDay = new Map();
  for (const row of res.rows) {
    const dayStr = row.day instanceof Date ? row.day.toISOString().slice(0, 10) : String(row.day).slice(0, 10);
    if (!byDay.has(dayStr)) {
      byDay.set(dayStr, {
        day: dayStr,
        at: row.calculated_at ? (row.calculated_at instanceof Date ? row.calculated_at.toISOString() : row.calculated_at) : `${dayStr}T00:00:00Z`,
        simulated: row.simulated,
        scores: []
      });
    }
    byDay.get(dayStr).scores.push({
      ward: row.ward_id,
      score: Number(row.score)
    });
  }

  return Array.from(byDay.values());
}

export async function getFullState(actor = null) {
  const wards = await getAllWards();
  const complaints = await getComplaintsWithVotes();
  const snapshots = await getSnapshots();

  // Calculate live scores and metrics for each ward
  const enrichedWards = wards.map(w => {
    const wardComplaints = complaints.filter(c => c.ward === w.id);
    const metrics = calculateWardMetrics(wardComplaints);
    return {
      id: w.id,
      ward_no: w.ward_no,
      name: w.name,
      short: w.short_code,
      lat: w.lat,
      lng: w.lng,
      color: w.color,
      score: Math.round(metrics.score),
      liveScore: Math.round(metrics.score),
      total: metrics.total,
      closed: metrics.closed,
      pending: metrics.total - metrics.closed,
      rate: metrics.total > 0 ? Math.round(metrics.resolution_rate * 100) : 0,
      avgDays: metrics.avg_resolution_days
    };
  });

  const latestAt = snapshots.length > 0 ? snapshots.at(-1).at : new Date().toISOString();
  const isOfficer = actor && (actor.role === 'admin' || actor.role === 'staff');
  const visibleComplaints = isOfficer
    ? complaints.filter(c => String(c.ward) === String(actor.ward_id))
    : complaints;

  // List of public users for display
  const usersRes = await query('SELECT id, name, role, email FROM users ORDER BY name ASC');
  const people = usersRes.rows.map(u => ({
    id: String(u.id),
    name: u.name,
    email: u.email,
    role: u.role,
    initials: u.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
  }));

  return {
    actor: actor ? {
      id: String(actor.id),
      name: actor.name,
      email: actor.email,
      role: actor.role,
      ward_id: actor.ward_id,
      initials: actor.name ? actor.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : 'U'
    } : null,
    people,
    wards: enrichedWards,
    categories: CATEGORIES,
    complaints: visibleComplaints,
    snapshots,
    lastScoreAt: latestAt,
    supabase: true
  };
}

export async function createComplaintInDb({ title, description, category, ward: wardId, lat, lng, locationNote = '', photo, actor }) {
  if (!actor) throw new Error('Authentication is required to report an issue.');
  if (actor.role !== 'citizen') throw new Error('Only citizens can report issues.');

  const wards = await getAllWards();
  const ward = wards.find(w => String(w.id) === String(wardId));
  if (!ward) throw new AppError('Choose one of the five available wards.', 400);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new AppError('Capture or enter the exact issue location before submitting.', 400);
  }
  if (typeof locationNote !== 'string' || locationNote.trim().length > 300) {
    throw new AppError('Location note must be 300 characters or fewer.', 400);
  }

  // Upload photo to Supabase storage bucket
  const photoUrl = await uploadPhoto(photo, 'reports');

  const id = `CT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();

  await query(
    `INSERT INTO complaints (
       id, title, description, category, ward_id, lat, lng, location_note,
       reporter_id, reporter_name, status, photo_url, round, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Reported', $11, 1, $12, $12)`,
    [
      id,
      title,
      description,
      category,
      ward.id,
      lat,
      lng,
      locationNote.trim(),
      actor.id,
      actor.name,
      photoUrl,
      now
    ]
  );

  await appendStatusLog({
    complaintId: id,
    action: 'Reported',
    actorId: String(actor.id),
    actorName: actor.name,
    at: now,
    detail: 'Complaint submitted by citizen'
  });

  await emailWardOfficers(query, ward.id, {
    subject: `New CivicTrack complaint for ${ward.name}: ${id}`,
    text: `A new civic issue has been reported in your ward.\n\n${title}\n${category}\n${description}\nLocation: ${locationNote.trim() || 'See map pin'}\nCoordinates: ${lat}, ${lng}\nMap: https://www.google.com/maps?q=${lat},${lng}\n\nOpen CivicTrack: ${process.env.APP_URL || 'http://localhost:3000'}`
  });

  return {
    id,
    title,
    description,
    category,
    ward: ward.id,
    lat,
    lng,
    locationNote: locationNote.trim(),
    reporter: actor.id,
    reporterName: actor.name,
    status: 'Reported',
    photo: photoUrl,
    round: 1,
    votes: [],
    createdAt: now
  };
}

export async function updateComplaintStatusInDb({ id, status, note, photo, actor }) {
  if (!actor) throw new Error('Authentication required.');
  if (actor.role !== 'admin' && actor.role !== 'staff') {
    throw new Error('Only ward officers/admins can update repair status.');
  }

  if (actor.ward_id == null) throw new AppError('Complaint not found.', 404);
  const res = await query(
    'SELECT * FROM complaints WHERE id = $1 AND ward_id = $2 AND simulated IS NOT TRUE',
    [id, actor.ward_id]
  );
  if (res.rows.length === 0) throw new AppError('Complaint not found.', 404);
  const complaint = res.rows[0];

  const validTransition =
    (complaint.status === 'Reported' && status === 'In progress') ||
    (complaint.status === 'In progress' && status === 'Awaiting verification');

  if (!validTransition) {
    throw new Error('Invalid transition. A complaint closes only after citizen verification.');
  }

  const now = new Date().toISOString();
  let fixPhotoUrl = complaint.fix_photo_url;
  let fixNote = complaint.fix_note;

  if (status === 'Awaiting verification') {
    if (!note || note.trim().length < 10) throw new Error('Repair note must contain at least 10 characters.');
    fixNote = note.trim();
    if (photo) {
      fixPhotoUrl = await uploadPhoto(photo, 'repairs');
    }

    await query(
      `UPDATE complaints SET
         status = $1,
         fix_note = $2,
         fix_photo_url = $3,
         fixed_at = $4,
         updated_at = $4
       WHERE id = $5`,
      [status, fixNote, fixPhotoUrl, now, id]
    );
  } else {
    await query(
      `UPDATE complaints SET
         status = $1,
         updated_at = $2
       WHERE id = $3`,
      [status, now, id]
    );
  }

  await appendStatusLog({
    complaintId: id,
    action: status,
    actorId: String(actor.id),
    actorName: actor.name,
    at: now,
    detail: fixNote || ''
  });

  if (status === 'Awaiting verification') {
    await emailReporter(query, complaint.reporter_id, {
      subject: `Please verify the repair: ${complaint.title}`,
      text: `The ward officer has submitted repair evidence for your report (${id}). Please sign in to CivicTrack and confirm whether the issue is fixed.\n\nOpen CivicTrack: ${process.env.APP_URL || 'http://localhost:3000'}`
    });
  }

  return { ...complaint, status, fix_note: fixNote, fix_photo_url: fixPhotoUrl };
}

export async function verifyComplaintInDb({ id, confirmed, lat, lng, actor }) {
  if (!actor) throw new AppError('Authentication required to verify a complaint.', 401);
  if (actor.role !== 'citizen') throw new AppError('Only the citizen who reported this complaint can verify it.', 403);

  const compRes = await query('SELECT * FROM complaints WHERE id = $1', [id]);
  if (compRes.rows.length === 0) throw new AppError('Complaint not found.', 404);
  const c = compRes.rows[0];

  if (String(actor.id) !== String(c.reporter_id)) {
    throw new AppError('Only the citizen who reported this complaint can verify it.', 403);
  }

  // Check if this user already voted in current round
  const existingVote = await query(
    'SELECT id FROM verifications WHERE complaint_id = $1 AND user_id = $2 AND round = $3',
    [id, actor.id, c.round]
  );
  if (existingVote.rows.length > 0) {
    throw new AppError('You have already submitted a decision for this complaint.', 409);
  }

  if (c.status !== 'Awaiting verification') {
    throw new AppError('This complaint is not awaiting verification.', 400);
  }

  const now = new Date().toISOString();

  // Insert verification vote
  await query(
    `INSERT INTO verifications (complaint_id, user_id, actor_name, confirmed, lat, lng, round, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, actor.id, actor.name, confirmed, (lat !== undefined && Number.isFinite(lat)) ? lat : c.lat, (lng !== undefined && Number.isFinite(lng)) ? lng : c.lng, c.round, now]
  );

  await appendStatusLog({
    complaintId: id,
    action: confirmed ? 'Fix confirmed' : 'Fix rejected',
    actorId: String(actor.id),
    actorName: actor.name,
    at: now,
    detail: `Verification by reporter; round ${c.round}`
  });

  if (!confirmed) {
    // Dispute: Reopen complaint and increment round
    await query(
      `UPDATE complaints SET
         status = 'In progress',
         round = round + 1,
         fixed_at = NULL,
         updated_at = $1
       WHERE id = $2`,
      [now, id]
    );

    await appendStatusLog({
      complaintId: id,
      action: 'Reopened',
      actorId: 'system',
      actorName: 'System',
      at: now,
      detail: 'Citizen reports the issue is still present'
    });

    await emailWardOfficers(query, c.ward_id, {
      subject: `CivicTrack complaint reopened: ${c.title}`,
      text: `The reporting citizen marked the submitted repair as not fixed. The complaint is back in progress (round ${c.round + 1}).\n\n${c.title}\n${c.category}\n${c.description}\n\nOpen CivicTrack: ${process.env.APP_URL || 'http://localhost:3000'}`
    });

    return { id, status: 'In progress', round: c.round + 1 };
  } else {
    // Single confirmation from original reporter closes the complaint
    await query(
      `UPDATE complaints SET
         status = 'Closed',
         closed_at = $1,
         updated_at = $1
       WHERE id = $2`,
      [now, id]
    );

    await appendStatusLog({
      complaintId: id,
      action: 'Closed',
      actorId: 'system',
      actorName: 'System',
      at: now,
      detail: 'Fix confirmed by the reporting citizen'
    });

    return { id, status: 'Closed', closed_at: now };
  }
}

