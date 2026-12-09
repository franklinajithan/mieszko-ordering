import { readFileSync } from "node:fs";
import { config } from "dotenv";
import postgres from "postgres";
import { hashPassword, validateNewPassword } from "../src/lib/auth/credentials";

async function initialize(): Promise<void> {
  const mode = process.argv[2] ?? "bootstrap";
  if (mode !== "bootstrap" && mode !== "--recover") throw new Error("Unknown mode");
  for (const path of [".env.production.local", ".env.local", ".env.production", ".env"]) config({ path, quiet: true });
  const input = readFileSync(0);
  const [rawUsername = "", rawName, password = "", extra] = input.toString("utf8").split("\0");
  input.fill(0);
  const username = rawUsername.trim().toLowerCase();
  const displayName = rawName?.trim() ?? "";
  const validationError = extra !== undefined || !/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username)
    ? "Use a username with 3–64 letters, numbers, dots, underscores or hyphens, starting with a letter or number."
    : !displayName || displayName.length > 160
      ? "Enter a display name of 1–160 characters."
      : !password || !validateNewPassword(password)
        ? "Choose a password of at least 15 characters and at most 256 UTF-8 bytes."
        : null;
  if (validationError) {
    process.stderr.write(validationError + "\n");
    process.exitCode = 2;
    return;
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Database URL missing");
  const client = postgres(url, { max: 1, connect_timeout: 10 });
  try {
    const [database] = await client`SELECT current_database() AS name`;
    if (database.name !== "mieszko_mrms_v2") throw new Error("Unexpected database");
    const passwordHash = await hashPassword(password);
    const result = await client.begin(async transaction => {
      await transaction`SET LOCAL lock_timeout = '5s'`;
      await transaction`SELECT pg_advisory_xact_lock(185241739)`;
      if (mode === "--recover") {
        const [user] = await transaction`
          UPDATE mrms_identity.users u SET display_name = ${displayName}, password_hash = ${passwordHash},
            is_active = true, must_change_password = true, password_changed_at = clock_timestamp(),
            login_unlocked_at = clock_timestamp()
          WHERE username = ${username} AND EXISTS (
            SELECT 1 FROM mrms_identity.user_roles r WHERE r.user_id = u.id AND r.role_code = 'super_admin'
          ) RETURNING id
        `;
        if (!user) return "missing";
        await transaction`UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
        await transaction`UPDATE mrms_identity.password_reset_requests SET resolved_at = clock_timestamp() WHERE user_id = ${user.id} AND resolved_at IS NULL`;
        await transaction`
          INSERT INTO mrms_identity.audit_log (subject_user_id, event) VALUES (${user.id}, 'cli_super_admin_recovered')
        `;
        return "recovered";
      }

      const [existing] = await transaction`
        SELECT EXISTS (SELECT 1 FROM mrms_identity.user_roles WHERE role_code = 'super_admin') AS present
      `;
      if (existing.present) return "existing";
      const [user] = await transaction`
        INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
        VALUES (${username}, ${displayName}, ${passwordHash}, false)
        ON CONFLICT (username) DO NOTHING RETURNING id
      `;
      if (!user) return "duplicate";
      await transaction`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${user.id}, 'super_admin')`;
      await transaction`
        INSERT INTO mrms_identity.audit_log (subject_user_id, event)
        VALUES (${user.id}, 'initial_super_admin_created')
      `;
      return "created";
    });
    if (result === "created") process.stdout.write("Initial Super Admin created.\n");
    else if (result === "recovered") process.stdout.write("Super Admin recovered. Change the temporary password at the next sign-in.\n");
    else if (result === "existing") process.stdout.write("Super Admin setup skipped because the role is already assigned.\n");
    else {
      process.stderr.write("Use a new username for bootstrap or an existing Super Admin username for recovery.\n");
      process.exitCode = 1;
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

initialize().catch(() => {
  process.stderr.write("Super Admin setup failed. Verify the isolated mieszko_mrms_v2 database, its schema and database access.\n");
  process.exitCode = 1;
});
