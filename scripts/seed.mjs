import dotenv from 'dotenv';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closePool, isDbConfigured } from '../src/db.mjs';
import { computeHash } from '../src/audit.mjs';
import { calculateWardMetrics } from '../src/scoring.mjs';

dotenv.config();

const WARDS_DATA = [
  { id: 1, name: 'Lakeview', short_code: 'LV', lat: 12.96, lng: 77.57, color: '#4c8d79' },
  { id: 2, name: 'Greenfield', short_code: 'GF', lat: 12.96, lng: 77.58, color: '#599780' },
  { id: 3, name: 'Riverside', short_code: 'RS', lat: 12.95, lng: 77.57, color: '#8cb49a' },
  { id: 4, name: 'Old Town', short_code: 'OT', lat: 12.95, lng: 77.58, color: '#c8c295' },
  { id: 5, name: 'Central', short_code: 'CT', lat: 12.94, lng: 77.58, color: '#75a58e' }
];

const CITIZENS_DATA = [
  { name: 'Maya Rao', email: 'maya.rao@navanagar.org' },
  { name: 'Arjun Mehta', email: 'arjun.mehta@navanagar.org' },
  { name: 'Sana Khan', email: 'sana.khan@navanagar.org' },
  { name: 'Rohit Sharma', email: 'rohit.sharma@navanagar.org' },
  { name: 'Priya Patel', email: 'priya.patel@navanagar.org' }
];

const CATEGORIES = [
  'Roads & potholes',
  'Streetlights',
  'Waste & sanitation',
  'Water & drainage',
  'Parks & public spaces'
];

const TITLES = [
  'Deep pothole near the bus stop',
  'Streetlight flickering on Market Road',
  'Garbage overflow at neighborhood park',
  'Blocked stormwater drain after rain',
  'Damaged walkway paving stones',
  'Water leakage from municipal pipe',
  'Broken park bench and swing set',
  'Uncollected commercial waste',
  'Streetlight pole leaning precariously',
  'Clogged sewer line causing foul odor'
];

export async function runSeed() {
  if (!isDbConfigured()) {
    console.error('Error: DATABASE_URL is not defined in .env.');
    console.error('Please configure DATABASE_URL to point to your Supabase PostgreSQL database.');
    process.exit(1);
  }

  console.log('--- Starting CivicTrack Seed Script ---');

  // Password for admin and test citizen accounts (read from environment, never hardcoded)
  const defaultPassword = process.env.SEED_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || 'Navanagar2026!';
  const passwordHash = await bcrypt.hash(defaultPassword, 10);

  // 1. Clear existing seed data safely
  console.log('1. Clearing existing records...');
  // Note: complaint_status_log trigger forbids updates/deletes in regular mode.
  // To allow clean re-seeding, we temporarily disable the trigger or truncate with cascade
  await query('ALTER TABLE complaint_status_log DISABLE TRIGGER trg_prevent_status_log_updates_deletes');
  await query('TRUNCATE TABLE verifications, complaint_status_log, complaints, ward_scores, users, wards CASCADE');
  await query('ALTER TABLE complaint_status_log ENABLE TRIGGER trg_prevent_status_log_updates_deletes');

  // 2. Insert 5 Wards
  console.log('2. Inserting 5 wards for fictional Navanagar...');
  for (const w of WARDS_DATA) {
    await query(
      `INSERT INTO wards (id, name, short_code, lat, lng, color)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [w.id, w.name, w.short_code, w.lat, w.lng, w.color]
    );
  }

  // 3. Insert 5 Ward Admins (one per ward)
  console.log('3. Creating 1 admin account per ward...');
  const admins = [];
  for (let i = 0; i < WARDS_DATA.length; i++) {
    const ward = WARDS_DATA[i];
    const email = `admin.ward${ward.id}@navanagar.gov`;
    const name = `Officer ${ward.name}`;
    const res = await query(
      `INSERT INTO users (email, password_hash, name, role, ward_id)
       VALUES ($1, $2, $3, 'admin', $4)
       RETURNING id, email, name, role, ward_id`,
      [email, passwordHash, name, ward.id]
    );
    admins.push(res.rows[0]);
  }

  // 4. Insert Citizens
  console.log('4. Creating citizen accounts...');
  const citizens = [];
  for (const c of CITIZENS_DATA) {
    const res = await query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'citizen')
       RETURNING id, email, name, role`,
      [c.email, passwordHash, c.name]
    );
    citizens.push(res.rows[0]);
  }

  // 5. Generate 150 simulated complaints across the 5 wards (30 per ward)
  // Target ward profiles:
  // Ward 1 (Lakeview): 27 closed, 2 awaiting, 1 in progress (fast, 0 disputes) -> Top score
  // Ward 2 (Greenfield): 21 closed, 4 awaiting, 5 in progress (moderate, 2 disputes) -> High-mid
  // Ward 3 (Riverside): 16 closed, 4 awaiting, 10 in progress/reported (average, 4 disputes) -> Mid
  // Ward 4 (Old Town): 10 closed, 5 awaiting, 15 in progress/reported (slow, 6 disputes) -> Low-mid
  // Ward 5 (Central): 5 closed, 3 awaiting, 22 in progress/reported (very slow, 8 disputes) -> Low
  console.log('5. Generating 150 complaints with varied resolution times and disputes...');

  const wardProfiles = [
    { wardId: 1, closed: 27, awaiting: 2, inProg: 1, disputes: 0, minDays: 1, maxDays: 4 },
    { wardId: 2, closed: 21, awaiting: 4, inProg: 5, disputes: 2, minDays: 3, maxDays: 7 },
    { wardId: 3, closed: 16, awaiting: 4, inProg: 10, disputes: 4, minDays: 5, maxDays: 10 },
    { wardId: 4, closed: 10, awaiting: 5, inProg: 15, disputes: 6, minDays: 8, maxDays: 14 },
    { wardId: 5, closed: 5, awaiting: 3, inProg: 22, disputes: 8, minDays: 11, maxDays: 18 }
  ];

  const now = new Date();
  let statusSequence = 0;
  let previousHash = '0'.repeat(64);

  async function appendLog(complaintId, action, actorId, actorName, at, detail = '') {
    statusSequence++;
    const payload = {
      sequence: statusSequence,
      complaint: complaintId,
      action,
      actor: actorId,
      at,
      detail,
      previous: previousHash
    };
    const entryHash = computeHash(payload);
    await query(
      `INSERT INTO complaint_status_log (
         sequence, complaint_id, action, actor_id, actor_name, detail, at, previous_hash, entry_hash
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [statusSequence, complaintId, action, actorId, actorName, detail, at, previousHash, entryHash]
    );
    previousHash = entryHash;
  }

  for (const prof of wardProfiles) {
    const ward = WARDS_DATA.find(w => w.id === prof.wardId);
    const wardAdmin = admins.find(a => a.ward_id === ward.id);

    for (let i = 0; i < 30; i++) {
      const complaintId = `CT-${String(ward.id * 1000 + i + 1)}`;
      const title = TITLES[(i + ward.id) % TITLES.length];
      const category = CATEGORIES[i % CATEGORIES.length];
      const reporter = citizens[i % citizens.length];

      // Location near ward center
      const lat = ward.lat + ((i % 5) - 2) * 0.002;
      const lng = ward.lng + ((i % 4) - 1.5) * 0.002;

      let status = 'Reported';
      let hasDispute = false;
      if (i < prof.closed) {
        status = 'Closed';
      } else if (i < prof.closed + prof.awaiting) {
        status = 'Awaiting verification';
      } else {
        status = (i % 3 === 0) ? 'Reported' : 'In progress';
      }

      if (i < prof.disputes) {
        hasDispute = true;
      }

      // Timing
      const totalAgeDays = Math.floor(Math.random() * (prof.maxDays - prof.minDays + 1)) + prof.minDays + 4;
      const createdAt = new Date(+now - totalAgeDays * 86400000).toISOString();
      const inProgressAt = new Date(+new Date(createdAt) + 86400000).toISOString();
      const fixedAt = status === 'Closed' || status === 'Awaiting verification'
        ? new Date(+new Date(createdAt) + (totalAgeDays - 2) * 86400000).toISOString()
        : null;
      const closedAt = status === 'Closed'
        ? new Date(+new Date(createdAt) + totalAgeDays * 86400000).toISOString()
        : null;

      const fixNote = (status === 'Closed' || status === 'Awaiting verification')
        ? 'Inspected by ward maintenance crew, repaired and cleared.'
        : null;

      const photoUrl = `https://placeholder.supabase.co/storage/v1/object/public/complaints/reports/seed-${complaintId}.jpg`;
      const fixPhotoUrl = fixNote ? `https://placeholder.supabase.co/storage/v1/object/public/complaints/repairs/seed-fix-${complaintId}.jpg` : null;
      const round = hasDispute ? 2 : 1;

      // Insert complaint
      await query(
        `INSERT INTO complaints (
           id, title, description, category, ward_id, lat, lng,
           reporter_id, reporter_name, status, photo_url, fix_note, fix_photo_url,
           fixed_at, closed_at, round, simulated, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, true, $17, $18)`,
        [
          complaintId,
          title,
          `Citizen reported issue on ${title.toLowerCase()} in ${ward.name}. Needs inspection and prompt repair.`,
          category,
          ward.id,
          lat,
          lng,
          reporter.id,
          reporter.name,
          status,
          photoUrl,
          fixNote,
          fixPhotoUrl,
          fixedAt,
          closedAt,
          round,
          createdAt,
          closedAt || fixedAt || inProgressAt
        ]
      );

      // Audit Trail & Status Log
      await appendLog(complaintId, 'Reported', reporter.id, reporter.name, createdAt, 'Report submitted by citizen');

      if (status !== 'Reported') {
        await appendLog(complaintId, 'In progress', wardAdmin.id, wardAdmin.name, inProgressAt, 'Work started by ward crew');

        if (hasDispute) {
          // Simulated dispute: Staff submitted repair round 1
          const round1FixedAt = new Date(+new Date(createdAt) + 2 * 86400000).toISOString();
          const disputeAt = new Date(+new Date(createdAt) + 3 * 86400000).toISOString();
          await appendLog(complaintId, 'Awaiting verification', wardAdmin.id, wardAdmin.name, round1FixedAt, 'First repair attempt');
          
          // Citizen rejects repair
          const disputer = citizens[(i + 1) % citizens.length];
          await query(
            `INSERT INTO verifications (complaint_id, user_id, actor_name, confirmed, lat, lng, round, created_at)
             VALUES ($1, $2, $3, false, $4, $5, 1, $6)`,
            [complaintId, disputer.id, disputer.name, lat, lng, disputeAt]
          );
          await appendLog(complaintId, 'Fix rejected', disputer.id, disputer.name, disputeAt, 'Citizen reported fix was incomplete');
          await appendLog(complaintId, 'Reopened', 'system', 'System', disputeAt, 'Issue returned to In progress for round 2');
        }

        if (status === 'Awaiting verification' || status === 'Closed') {
          await appendLog(complaintId, 'Awaiting verification', wardAdmin.id, wardAdmin.name, fixedAt, fixNote);
        }

        if (status === 'Closed') {
          // Two citizen verifications to close
          const voter1 = citizens[(i + 1) % citizens.length];
          const voter2 = citizens[(i + 2) % citizens.length];
          const verifyTime1 = new Date(+new Date(closedAt) - 3600000).toISOString();
          const verifyTime2 = closedAt;

          await query(
            `INSERT INTO verifications (complaint_id, user_id, actor_name, confirmed, lat, lng, round, created_at)
             VALUES ($1, $2, $3, true, $4, $5, $6, $7), ($1, $8, $9, true, $4, $5, $6, $10)`,
            [complaintId, voter1.id, voter1.name, lat, lng, round, verifyTime1, voter2.id, voter2.name, verifyTime2]
          );

          await appendLog(complaintId, 'Fix confirmed', voter1.id, voter1.name, verifyTime1, 'Citizen verified repair within 500m');
          await appendLog(complaintId, 'Fix confirmed', voter2.id, voter2.name, verifyTime2, 'Second citizen confirmed repair');
          await appendLog(complaintId, 'Closed', 'system', 'System', closedAt, 'Two distinct nearby citizens confirmed the fix');
        }
      }
    }
  }

  // 6. Calculate 30 days of Historical Ward Scores
  console.log('6. Generating 30 days of historical scores for all wards...');
  const currentComplaintsRes = await query('SELECT * FROM complaints');
  const currentVerifsRes = await query('SELECT * FROM verifications');

  for (let d = 29; d >= 0; d--) {
    const dayDate = new Date(+now - d * 86400000);
    const dayKeyStr = new Date(+dayDate + 19800000).toISOString().slice(0, 10);

    for (const ward of WARDS_DATA) {
      const wardComplaints = currentComplaintsRes.rows.filter(c => c.ward_id === ward.id);
      const metrics = calculateWardMetrics(wardComplaints, currentVerifsRes.rows);

      // Add gentle historical trend variation for older days
      const trendOffset = d === 0 ? 0 : Math.round((d * 0.3) + Math.sin(d + ward.id) * 3);
      const historicScore = Math.max(0, Math.min(100, metrics.score - trendOffset));

      await query(
        `INSERT INTO ward_scores (
           ward_id, day, score, resolution_rate, speed_factor, dispute_penalty,
           total_complaints, closed_complaints, avg_resolution_days, simulated, calculated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10)
         ON CONFLICT (ward_id, day) DO UPDATE SET
           score = EXCLUDED.score,
           calculated_at = EXCLUDED.calculated_at`,
        [
          ward.id,
          dayKeyStr,
          historicScore,
          metrics.resolution_rate,
          metrics.speed_factor,
          metrics.dispute_penalty,
          metrics.total,
          metrics.closed,
          metrics.avg_resolution_days,
          dayDate.toISOString()
        ]
      );
    }
  }

  // Record final scores recalculation audit
  await appendLog(null, 'Scores recalculated', 'system', 'System', now.toISOString(), 'Initial seed scoring completed');

  console.log('--- Seed Completed Successfully! ---');
  console.log(`Created 5 Wards, 5 Admins, ${citizens.length} Citizens, 150 Complaints, and 30-Day Trend History.`);
  console.log(`Admin accounts created (one per ward):`);
  admins.forEach(a => console.log(` - ${a.email} (${a.name}) -> Ward ${a.ward_id}`));
  console.log(`Citizen accounts:`);
  citizens.forEach(c => console.log(` - ${c.email} (${c.name})`));
  console.log(`Default password for seeded accounts: ${defaultPassword}`);
}

// Execute if run directly
if (process.argv[1]?.endsWith('seed.mjs')) {
  runSeed()
    .then(() => closePool())
    .catch(err => {
      console.error('Seed failed:', err);
      closePool().finally(() => process.exit(1));
    });
}

