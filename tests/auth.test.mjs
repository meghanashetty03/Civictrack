import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, comparePassword, createToken, verifyToken } from '../src/auth.mjs';

test('Password hashing and comparison works securely', async () => {
  const password = 'SecretPassword123!';
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.ok(hash.startsWith('$2')); // bcrypt prefix

  const valid = await comparePassword(password, hash);
  assert.equal(valid, true);

  const invalid = await comparePassword('WrongPassword', hash);
  assert.equal(invalid, false);
});

test('JWT creation and verification works properly', () => {
  const user = {
    id: 'user-uuid-1234',
    email: 'citizen@navanagar.org',
    name: 'Citizen Tester',
    role: 'citizen',
    ward_id: 2
  };

  const token = createToken(user);
  assert.ok(typeof token === 'string');

  const decoded = verifyToken(token);
  assert.ok(decoded);
  assert.equal(decoded.id, user.id);
  assert.equal(decoded.email, user.email);
  assert.equal(decoded.role, 'citizen');
  assert.equal(decoded.ward_id, 2);

  const invalid = verifyToken('invalid.jwt.token');
  assert.equal(invalid, null);
});

