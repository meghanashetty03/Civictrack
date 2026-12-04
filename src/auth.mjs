import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { query } from './db.mjs';

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || 'dev-jwt-secret-do-not-use-in-production-1234567890';

export async function hashPassword(plainPassword) {
  if (!plainPassword || typeof plainPassword !== 'string' || plainPassword.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  return bcrypt.hash(plainPassword, 10);
}

export async function comparePassword(plainPassword, hashedPassword) {
  if (!plainPassword || !hashedPassword) return false;
  return bcrypt.compare(plainPassword, hashedPassword);
}

export function createToken(user) {
  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    ward_id: user.ward_id ?? null
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

/**
 * Public signup: MUST always assign role "citizen".
 * Admin accounts can never be created via this function.
 */
export async function registerCitizen({ email, password, name }) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid email address is required.');
  }
  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    throw new Error('Name must be at least 2 characters long.');
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();

  // Check if user already exists
  const existing = await query('SELECT id FROM users WHERE LOWER(email) = $1', [cleanEmail]);
  if (existing.rows.length > 0) {
    throw new Error('An account with this email already exists.');
  }

  const passwordHash = await hashPassword(password);
  // Strictly enforce role 'citizen' for public signup
  const role = 'citizen';

  const result = await query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, email, name, role, ward_id, created_at`,
    [cleanEmail, passwordHash, cleanName, role]
  );

  const newUser = result.rows[0];
  const token = createToken(newUser);

  return { user: newUser, token };
}

/**
 * Login user with email and password
 */
export async function loginUser({ email, password }) {
  if (!email || !password) {
    throw new Error('Email and password are required.');
  }

  const cleanEmail = email.trim().toLowerCase();
  const result = await query(
    `SELECT id, email, password_hash, name, role, ward_id
     FROM users
     WHERE LOWER(email) = $1`,
    [cleanEmail]
  );

  if (result.rows.length === 0) {
    throw new Error('Invalid email or password.');
  }

  const user = result.rows[0];
  const valid = await comparePassword(password, user.password_hash);
  if (!valid) {
    throw new Error('Invalid email or password.');
  }

  const safeUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    ward_id: user.ward_id
  };

  const token = createToken(safeUser);
  return { user: safeUser, token };
}

/**
 * Extract authenticated user (actor) from request headers or cookie
 */
export function getActorFromRequest(request) {
  // 1. Authorization: Bearer <token>
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const actor = verifyToken(token);
    if (actor) return actor;
  }

  // 2. Cookie civic_token=<token>
  const cookieHeader = request.headers.get('cookie');
  if (cookieHeader) {
    const match = cookieHeader.match(/(?:^|;\s*)civic_token=([^;]+)/);
    if (match) {
      const actor = verifyToken(match[1]);
      if (actor) return actor;
    }
  }

  return null;
}

