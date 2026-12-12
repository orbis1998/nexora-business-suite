import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL manquant. Renseigne .env.local sans coller le secret dans le chat.");
  process.exit(1);
}

const password = safePassword(databaseUrl);
const redact = (value) => String(value ?? "").split(password).join("***");
const connection = new URL(databaseUrl);
connection.searchParams.delete("sslmode");

const client = new pg.Client({
  connectionString: connection.toString(),
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  await client.query(`
    create table if not exists public.schema_migrations (
      id text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const dir = path.resolve("supabase/migrations");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    const applied = await client.query("select 1 from public.schema_migrations where id = $1", [file]);
    if (applied.rowCount) {
      console.log(`déjà appliquée: ${file}`);
      continue;
    }
    const sql = await readFile(path.join(dir, file), "utf8");
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into public.schema_migrations (id) values ($1)", [file]);
      await client.query("commit");
      console.log(`appliquée: ${file}`);
    } catch (error) {
      await client.query("rollback");
      throw new Error(`${file}: ${redact(error instanceof Error ? error.message : error)}`);
    }
  }

  const counts = await client.query(`
    select
      (select count(*) from public.businesses) as businesses,
      (select count(*) from public.menu_items) as menu_items,
      (select count(*) from public.table_reservations) as reservations
  `);
  console.log(`établissements=${counts.rows[0].businesses} menus=${counts.rows[0].menu_items} réservations=${counts.rows[0].reservations}`);
} catch (error) {
  console.error(redact(error instanceof Error ? error.message : error));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}

function safePassword(connectionString) {
  try {
    return new URL(connectionString).password ?? "";
  } catch {
    return "";
  }
}
