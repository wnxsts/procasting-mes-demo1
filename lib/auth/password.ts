import bcrypt from "bcryptjs";

/**
 * Password hashing for Node API routes and the seed script.
 * NOTE: bcryptjs is a pure-JS implementation — usable in Node only.
 * Edge middleware NEVER hashes; it only verifies JWTs via jose.
 * The SAME mechanism is used in seed.ts and the login route.
 */

const SALT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
