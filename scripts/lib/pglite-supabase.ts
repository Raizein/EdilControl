/**
 * Ambiente PostgreSQL locale (PGlite, WebAssembly) che imita il minimo di Supabase
 * necessario a eseguire le migrazioni: ruoli `anon`/`authenticated`/`service_role`, schema `auth`
 * con `auth.uid()` e schema `storage` semplificato.
 *
 * Non è Supabase: PostgREST, Auth e Storage reali non sono coinvolti.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

export const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

export const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
-- Come in Supabase: la chiave service_role scavalca la RLS (BYPASSRLS), non i trigger.
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
`;

/**
 * Privilegi che Supabase concede di default ai ruoli API sullo schema public:
 * come nel progetto reale sono privilegi PREDEFINITI (default privileges), quindi
 * vanno applicati PRIMA delle migrazioni. Tutto ciò che le migrazioni creano nasce
 * accessibile ad anon e authenticated, finché una migrazione non lo revoca.
 */
export const SUPABASE_DEFAULT_GRANTS = `
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
}

export function readMigration(file: string): string {
  return readFileSync(join(MIGRATIONS_DIR, file), "utf8");
}

export async function createSupabaseLikeDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  return db;
}
