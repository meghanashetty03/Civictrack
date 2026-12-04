import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateScoreFormula, calculateWardMetrics } from '../src/scoring.mjs';

test('Scoring formula calculates weighted score correctly', () => {
  // score = (0.55 * resolution_rate + 0.30 * speed_factor - 0.15 * dispute_penalty) * 100
  
  // Case 1: Perfect ward (100% resolution, 1.0 speed, 0 disputes)
  const perfect = calculateScoreFormula({
    resolution_rate: 1.0,
    speed_factor: 1.0,
    dispute_penalty: 0.0
  });
  // (0.55 * 1.0 + 0.30 * 1.0 - 0.15 * 0) * 100 = 85
  assert.equal(perfect, 85);

  // Case 2: Realistic high-performing ward
  // 90% resolution, 0.80 speed, 0.05 dispute penalty
  const high = calculateScoreFormula({
    resolution_rate: 0.90,
    speed_factor: 0.80,
    dispute_penalty: 0.05
  });
  // (0.55 * 0.90 + 0.30 * 0.80 - 0.15 * 0.05) * 100 = (0.495 + 0.24 - 0.0075) * 100 = 72.75
  assert.equal(high, 72.75);

  // Case 3: Moderate ward with higher disputes
  // 60% resolution, 0.50 speed, 0.20 dispute penalty
  const moderate = calculateScoreFormula({
    resolution_rate: 0.60,
    speed_factor: 0.50,
    dispute_penalty: 0.20
  });
  // (0.55 * 0.60 + 0.30 * 0.50 - 0.15 * 0.20) * 100 = (0.33 + 0.15 - 0.03) * 100 = 45.00
  assert.equal(moderate, 45);
});

test('Scoring formula enforces boundaries [0, 100]', () => {
  // Test lower bound: Heavy disputes on 0 resolution should not result in negative score
  const negativeRaw = calculateScoreFormula({
    resolution_rate: 0.0,
    speed_factor: 0.0,
    dispute_penalty: 1.0
  });
  assert.equal(negativeRaw, 0, 'Score must not drop below 0');

  // Test upper bound with capped values
  const cappedHigh = calculateScoreFormula({
    resolution_rate: 1.5,
    speed_factor: 1.5,
    dispute_penalty: -0.5
  });
  assert.ok(cappedHigh <= 100, 'Score must be at most 100');
});

test('calculateWardMetrics handles empty complaints list', () => {
  const result = calculateWardMetrics([]);
  assert.equal(result.total, 0);
  assert.equal(result.closed, 0);
  assert.equal(result.score, 0);
  assert.equal(result.resolution_rate, 0);
  assert.equal(result.speed_factor, 0);
  assert.equal(result.dispute_penalty, 0);
});

test('calculateWardMetrics accurately measures resolution rate, speed, and dispute penalties', () => {
  const now = new Date();
  
  // Create 10 complaints:
  // 8 closed, 2 in progress.
  // 6 closed fast (2 days), 2 closed slow (12 days).
  // 1 complaint had a dispute vote.
  const complaints = [];
  const verifications = [];

  for (let i = 1; i <= 10; i++) {
    const isClosed = i <= 8;
    const daysAgo = isClosed ? (i <= 6 ? 2 : 12) : 15;
    const createdAt = new Date(+now - daysAgo * 86400000).toISOString();
    const closedAt = isClosed ? now.toISOString() : null;

    complaints.push({
      id: `CT-${i}`,
      status: isClosed ? 'Closed' : 'In progress',
      createdAt,
      closedAt,
      round: i === 1 ? 2 : 1 // Complaint 1 was disputed and went to round 2
    });

    if (i === 1) {
      verifications.push({
        complaint_id: `CT-${i}`,
        confirmed: false
      });
    }
  }

  const metrics = calculateWardMetrics(complaints, verifications);

  assert.equal(metrics.total, 10);
  assert.equal(metrics.closed, 8);
  assert.equal(metrics.resolution_rate, 0.8);
  assert.ok(metrics.speed_factor > 0, 'Speed factor should be positive');
  assert.equal(metrics.dispute_penalty, 0.1, '1 out of 10 complaints was disputed');
  assert.ok(metrics.score > 0 && metrics.score <= 100, 'Score should be between 0 and 100');
});

