import { readFileSync } from "node:fs";
import { config } from "dotenv";
import postgres from "postgres";
import { hashPassword, validateNewPassword } from "../src/lib/auth/credentials";

async function initialize(): Promise<void> {
  config({ path: ".env.production.local", quiet: true });
  config({ path: ".env.local", quiet: true });
  config({ path: ".env.production", quiet: true });
  config({ quiet: true });
  const input = readFileSync(0);
  const separator = input.indexOf(0);
  const username = input.subarray(0, Math.max(separator, 0)).toString("utf8").trim().toLowerCase();
  const password = input.subarray(separator + 1).toString("utf8");
  input.fill(0);

  if (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username) || !validateNewPassword(password)) {
    process.stderr.write("Use a valid username and a password of at least 15 characters and at most 256 UTF-8 bytes.\n");
    process.exitCode = 1;
    return;
  }

  const url = process.env.DATABASE_URL;
  if (!url) {
    process.stderr.write("Database configuration is unavailable.\n");
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  const client = postgres(url, { max: 1, connect_timeout: 10 });
  try {
    const created = await client.begin(async transaction => {
      await transaction`SET LOCAL lock_timeout = '5s'`;
      await transaction`LOCK TABLE mrms_identity.users IN SHARE ROW EXCLUSIVE MODE`;
      const [existing] = await transaction`SELECT EXISTS (SELECT 1 FROM mrms_identity.users) AS present`;
      if (existing.present) return false;

      const [user] = await transaction`
        INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
        VALUES (${username}, ${username}, ${passwordHash}, false)
        RETURNING id
      `;
      await transaction`
        INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${user.id}, 'super_admin')
      `;
      await transaction`
        INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event)
        VALUES (${user.id}, ${user.id}, 'initial_super_admin_created')
      `;
      return true;
    });
    process.stdout.write(created
      ? "Initial Super Admin created.\n"
      : "Account initialization skipped because users already exist.\n");
  } finally {
    await client.end({ timeout: 5 });
  }
}

initialize().catch(() => {
  process.stderr.write("Initial administrator setup failed. Check the reviewed schema and database access.\n");
  process.exitCode = 1;
});
