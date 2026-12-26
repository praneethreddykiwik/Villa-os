-- ============================================================================
-- VILLA-OS: messaging, storage rules, leads, WhatsApp, villas and bookings.
--
-- Run AFTER glentree_complete.sql and villa_settings.sql on a NEW project.
-- Together the three files are the whole database. All or nothing: one
-- transaction. Not for a project that already has villa_* tables; it will stop
-- with "already exists" and change nothing. The teardown that opened the
-- original 001 has been removed so this file can never drop business data.
-- Seeds project facts only (villas, FAQs, brochures). No people, no passwords.
-- ============================================================================
begin;

-- >>> 0004_messaging.sql
-- ============================================================================
-- INTERNAL MESSAGING
--
-- Staff-to-staff messaging: a broadcast "Everyone" channel plus direct threads,
-- with replies, emoji reactions, read receipts, presence and realtime delivery.
--
-- Differences from the reference implementation, and why:
--
--  * Rides on the existing `profiles` table rather than creating its own. One
--    person is one row; a second profiles table would fork identity.
--  * Rows carry `org_id`, so messaging obeys the same tenant boundary as
--    everything else.
--  * Media (photos, voice notes) goes to a private Storage bucket and the
--    message body carries the object path. The reference stores base64 inline;
--    that breaks in two concrete ways — Postgres rows bloat by ~35% over the
--    raw file, and Supabase Realtime drops payloads over ~1 MB, so a photo
--    would save but never broadcast. The wire format is otherwise identical and
--    the parser still reads legacy base64 bodies.
-- ============================================================================

create table if not exists messages (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  sender_id      uuid not null references profiles(id) on delete cascade,
  recipient_type text not null check (recipient_type in ('user','everyone')),
  recipient_id   uuid references profiles(id) on delete cascade,
  body           text not null,
  created_at     timestamptz not null default now(),
  edited_at      timestamptz,
  deleted_at     timestamptz,
  -- A direct message must name its recipient; a broadcast must not.
  constraint messages_recipient_shape check (
    (recipient_type = 'user' and recipient_id is not null)
    or (recipient_type = 'everyone' and recipient_id is null)
  )
);

create index if not exists messages_sender_idx    on messages (sender_id, created_at desc);
create index if not exists messages_recipient_idx on messages (recipient_id, created_at desc);
create index if not exists messages_org_created_idx on messages (org_id, created_at desc);
-- The broadcast channel is read constantly; give it its own partial index.
create index if not exists messages_everyone_idx on messages (org_id, created_at desc)
  where recipient_type = 'everyone';

create table if not exists message_reads (
  message_id uuid not null references messages(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (message_id, profile_id)
);
create index if not exists message_reads_profile_idx on message_reads (profile_id, message_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table messages      enable row level security;
alter table message_reads enable row level security;

-- Read: your own sends, direct messages addressed to you, and the org broadcast.
-- Note this is narrower than the reference, which let any authenticated user
-- read every direct message between other people.
drop policy if exists messages_read on messages;
create policy messages_read on messages for select using (
  org_id = app_org()
  and (
    sender_id = auth.uid()
    or recipient_id = auth.uid()
    or recipient_type = 'everyone'
  )
);

-- Send: only as yourself, only inside your org.
drop policy if exists messages_insert on messages;
create policy messages_insert on messages for insert with check (
  org_id = app_org() and sender_id = auth.uid()
);

-- Edit: only your own message. Reactions are stored in the body, so a reaction
-- from someone else is applied through the add_reaction() function below rather
-- than by granting everyone UPDATE on everyone's messages.
drop policy if exists messages_update on messages;
create policy messages_update on messages for update
  using (org_id = app_org() and sender_id = auth.uid())
  with check (org_id = app_org() and sender_id = auth.uid());

drop policy if exists message_reads_own on message_reads;
create policy message_reads_own on message_reads for all
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Reactions
--
-- Toggling a reaction means rewriting another person's message body, which no
-- sane UPDATE policy should allow. This definer function does the narrow thing
-- instead: it may only touch the reactions map, only on a message the caller is
-- allowed to read.
-- ---------------------------------------------------------------------------
create or replace function toggle_message_reaction(p_message_id uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  msg           messages%rowtype;
  me            profiles%rowtype;
  payload       jsonb;
  prefix        text := '';
  inner_text    text;
  reactions     jsonb;
  holders       jsonb;
  is_image      boolean := false;
begin
  select * into me from profiles where id = auth.uid() and active;
  if me.id is null then raise exception 'not authenticated'; end if;

  select * into msg from messages where id = p_message_id;
  if msg.id is null then raise exception 'message not found'; end if;

  -- Same visibility rule as the select policy.
  if not (msg.org_id = me.org_id and (
        msg.sender_id = me.id or msg.recipient_id = me.id or msg.recipient_type = 'everyone')) then
    raise exception 'not permitted';
  end if;

  if msg.body like '[IMAGE_MSG]:%' then
    is_image := true;
    payload := (substring(msg.body from 13))::jsonb;
  elsif msg.body like '[MSG_PAYLOAD]:%' then
    payload := (substring(msg.body from 15))::jsonb;
  else
    payload := jsonb_build_object('text', msg.body);
  end if;

  reactions := coalesce(payload -> 'reactions', '{}'::jsonb);
  holders   := coalesce(reactions -> p_emoji, '[]'::jsonb);

  if holders @> to_jsonb(me.id::text) then
    holders := (select coalesce(jsonb_agg(v), '[]'::jsonb)
                from jsonb_array_elements(holders) v where v <> to_jsonb(me.id::text));
  else
    holders := holders || to_jsonb(me.id::text);
  end if;

  if jsonb_array_length(holders) = 0 then
    reactions := reactions - p_emoji;
  else
    reactions := jsonb_set(reactions, array[p_emoji], holders);
  end if;

  payload := jsonb_set(payload, '{reactions}', reactions);
  prefix := case when is_image then '[IMAGE_MSG]:' else '[MSG_PAYLOAD]:' end;

  update messages set body = prefix || payload::text where id = p_message_id;
  return reactions;
end $$;

revoke all on function toggle_message_reaction(uuid, text) from public;
grant execute on function toggle_message_reaction(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime + private media bucket
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

insert into storage.buckets (id, name, public)
values ('message-media', 'message-media', false)
on conflict (id) do nothing;

drop policy if exists message_media_read on storage.objects;
create policy message_media_read on storage.objects for select
  using (bucket_id = 'message-media' and auth.uid() is not null);

drop policy if exists message_media_write on storage.objects;
create policy message_media_write on storage.objects for insert
  with check (bucket_id = 'message-media' and auth.uid() is not null);

-- >>> 0005_media_and_role_fixes.sql
-- ---------------------------------------------------------------------------
-- 0005 — Marketing media pipeline, and two authorisation defects
--
-- Idempotent, like 0002 and 0003: re-running it is safe.
--
-- Three things, in order of severity:
--
--  1. `roles_read` required `customers.read` in order to read the role
--     catalogue — but the catalogue is what tells you which permissions you
--     hold. Any role without `customers.read` could authenticate and then
--     resolve to zero permissions, because the query that would have told it
--     otherwise was the query being denied. `construction` is the only shipped
--     role without `customers.read`, so the site engineer signed in
--     successfully and landed on "no role assigned".
--
--  2. `media_assets_write` required `construction.upload`, which the marketing
--     role does not hold. Marketing could therefore read the media library but
--     never add to it — which is the entire job. Uploading a reel was
--     impossible for the one role whose purpose is publishing reels.
--
--  3. There was no bucket for marketing media at all. Site photos
--     (construction-media) and chat attachments (message-media) each had one;
--     video destined for Instagram had nowhere to go.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Role catalogue: readable by any member of the org who holds the role.
--
-- The escape hatch mirrors `user_roles_read`, which already says "your own
-- grants are always visible to you". Gating identity resolution on a business
-- permission is the defect; a role you have been granted is not a secret from
-- you. Broader visibility (seeing every role in the org, for a role editor)
-- still requires `customers.read` exactly as before.
-- ---------------------------------------------------------------------------
drop policy if exists roles_read on roles;
create policy roles_read on roles for select using (
  org_id = app_org()
  and (
    app_has('customers.read')
    or exists (
      select 1 from user_roles ur
      where ur.role_id = roles.id and ur.profile_id = auth.uid()
    )
  )
);

-- ---------------------------------------------------------------------------
-- 2. Media library writes.
--
-- Two distinct populations upload media and they carry different permissions:
-- the site engineer uploading progress photos (`construction.upload`) and the
-- marketing lead uploading video to publish (`marketing.publish`). Either is
-- sufficient; org scoping still applies to both.
-- ---------------------------------------------------------------------------
drop policy if exists media_assets_write on media_assets;
create policy media_assets_write on media_assets for all using (
  org_id = app_org()
  and (app_has('construction.upload') or app_has('marketing.publish'))
) with check (
  org_id = app_org()
  and (app_has('construction.upload') or app_has('marketing.publish'))
);

-- ---------------------------------------------------------------------------
-- 3. Marketing media bucket.
--
-- Private, like every other bucket in this project. Nothing customer-facing is
-- public: published video reaches the networks by being handed to their API,
-- not by being readable at a guessable URL.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('marketing-media', 'marketing-media', false)
on conflict (id) do nothing;

drop policy if exists marketing_media_read on storage.objects;
create policy marketing_media_read on storage.objects for select
  using (bucket_id = 'marketing-media' and app_has('marketing.read'));

drop policy if exists marketing_media_write on storage.objects;
create policy marketing_media_write on storage.objects for insert
  with check (
    bucket_id = 'marketing-media'
    and (app_has('marketing.publish') or app_has('construction.upload'))
  );

drop policy if exists marketing_media_delete on storage.objects;
create policy marketing_media_delete on storage.objects for delete
  using (bucket_id = 'marketing-media' and app_has('marketing.publish'));

-- >>> 0006_storage_tenant_scoping.sql
-- ---------------------------------------------------------------------------
-- 0006 — Tenant-scope the chat attachment bucket
--
-- Idempotent. Safe to re-run.
--
-- `message_media_read` and `message_media_write` were gated on nothing more
-- than `auth.uid() is not null`. Any authenticated user — every staff member of
-- every organisation — could therefore list, download and overwrite every
-- object in the bucket, including attachments on direct messages they are not a
-- party to. The `messages` table itself is scoped correctly (sender, recipient
-- or org broadcast), so the row telling you a photo exists was private while
-- the photo was not.
--
-- Keys are written as `<org_id>/<uuid>.<ext>` by uploadMedia() in
-- src/lib/messaging/api.ts, so the first path segment is the tenant and can be
-- compared against public.app_org() directly.
--
-- This scopes to the organisation rather than to the individual conversation.
-- Per-conversation scoping would need the object key to carry the message id,
-- which would be a storage-layout change; org scoping removes the cross-tenant
-- exposure now without a migration of existing objects.
--
-- SEARCH_PATH NOTE (added after this migration failed to apply)
--
-- Every object below is schema-qualified. public.app_org(), public.app_has() and audit_logs
-- all live in `public`, but Supabase's migration runner executes with
-- `search_path = ''`, so an unqualified `public.app_org()` resolved to nothing and the
-- migration died with "function public.app_org() does not exist" — which reads as a
-- missing dependency but is really a name-resolution failure. Qualifying makes
-- the file correct under any search_path, which a policy on a table in another
-- schema needs to be regardless.
-- ---------------------------------------------------------------------------

drop policy if exists message_media_read on storage.objects;
create policy message_media_read on storage.objects for select
  using (
    bucket_id = 'message-media'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = public.app_org()::text
  );

drop policy if exists message_media_write on storage.objects;
create policy message_media_write on storage.objects for insert
  with check (
    bucket_id = 'message-media'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- Nothing deletes chat attachments today, and an unscoped DELETE would let one
-- tenant destroy another's. Restrict it to the owner's own org so that adding a
-- delete feature later cannot become a cross-tenant one by omission.
drop policy if exists message_media_delete on storage.objects;
create policy message_media_delete on storage.objects for delete
  using (
    bucket_id = 'message-media'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- ---------------------------------------------------------------------------
-- The same omission in the construction bucket: read was any authenticated
-- user, with no org check. Site photographs are customer-adjacent.
-- ---------------------------------------------------------------------------
drop policy if exists construction_media_read on storage.objects;
create policy construction_media_read on storage.objects for select
  using (
    bucket_id = 'construction-media'
    and public.app_has('construction.read')
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- >>> 0007_audit_and_storage_hardening.sql
-- ---------------------------------------------------------------------------
-- 0007 — Audit-log integrity, storage tenant scoping, and active-profile checks
--
-- Idempotent. Apply AFTER 0006. Both are safe to re-run.
--
-- Three defects from the security audit, all of them in the database layer and
-- none of them fixable in application code:
--
--  1. `audit_logs` accepted forged inserts. The read policy required
--     `audit.view`, but the insert policy required nothing beyond belonging to
--     the org — and there was no UPDATE or DELETE policy at all, which reads as
--     "append-only" but is not enforced. Any authenticated user could write
--     entries attributing actions to a colleague. An audit log that anyone can
--     write to is worse than none, because it is trusted in an investigation.
--
--  2. Storage policies checked a permission but never the organisation. A user
--     holding `documents.read` in org A could read org B's customer identity
--     documents — the exact cross-tenant leak the table policies prevent.
--
--  3. No storage policy checked whether the profile is still `active`. A
--     deactivated employee keeps a valid session until it expires, and
--     public.app_has() reads grants that a disabled profile still holds.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. Audit log: attributable inserts, and genuinely append-only.
-- ---------------------------------------------------------------------------

-- An entry must name the actor who wrote it, and that actor must be the caller.
drop policy if exists audit_insert on public.audit_logs;
create policy audit_insert on public.audit_logs for insert with check (
  org_id = public.app_org()
  and (actor_id is null or actor_id = auth.uid())
);

-- Postgres denies any command with no permissive policy, so the absence of an
-- UPDATE/DELETE policy already blocks rewrites through PostgREST. These exist to
-- make that explicit and survive someone later adding a broad `for all` policy.
drop policy if exists audit_no_update on public.audit_logs;
create policy audit_no_update on public.audit_logs for update using (false) with check (false);

drop policy if exists audit_no_delete on public.audit_logs;
create policy audit_no_delete on public.audit_logs for delete using (false);

-- ---------------------------------------------------------------------------
-- 2 + 3. Storage: scope every bucket to the caller's org and require an active
-- profile. Object keys are written as `<org_id>/<uuid>.<ext>` by the upload
-- paths, so the first path segment is the tenant.
-- ---------------------------------------------------------------------------

-- app_org() is called from policies on storage.objects, which the storage
-- service evaluates under its own search_path. The original definition pinned
-- none and was not security definer, so its unqualified call to app_profile()
-- could fail to resolve at runtime exactly as it failed to resolve at apply
-- time. Pin it, and qualify the inner call. Behaviour is otherwise unchanged.
create or replace function public.app_org() returns uuid
  language sql stable security definer set search_path = public as $$
    select (public.app_profile()).org_id
  $$;

-- True only when the caller's profile exists AND is still active. app_profile()
-- already filters on `active`, so a deactivated user resolves to NULL here.
create or replace function public.app_active() returns boolean
  language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.profiles where id = auth.uid() and active);
  $$;

drop policy if exists customer_documents_read on storage.objects;
create policy customer_documents_read on storage.objects for select
  using (
    bucket_id = 'customer-documents'
    and public.app_active()
    and public.app_has('documents.read')
    and (storage.foldername(name))[1] = public.app_org()::text
  );

drop policy if exists construction_media_read on storage.objects;
create policy construction_media_read on storage.objects for select
  using (
    bucket_id = 'construction-media'
    and public.app_active()
    and (public.app_has('construction.read') or public.app_has('marketing.read'))
    and (storage.foldername(name))[1] = public.app_org()::text
  );

drop policy if exists construction_media_write on storage.objects;
create policy construction_media_write on storage.objects for insert
  with check (
    bucket_id = 'construction-media'
    and public.app_active()
    and public.app_has('construction.upload')
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- Marketing media (created in 0006) gets the same active-profile requirement.
drop policy if exists marketing_media_read on storage.objects;
create policy marketing_media_read on storage.objects for select
  using (
    bucket_id = 'marketing-media'
    and public.app_active()
    and public.app_has('marketing.read')
    and (storage.foldername(name))[1] = public.app_org()::text
  );

drop policy if exists marketing_media_write on storage.objects;
create policy marketing_media_write on storage.objects for insert
  with check (
    bucket_id = 'marketing-media'
    and public.app_active()
    and (public.app_has('marketing.publish') or public.app_has('construction.upload'))
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- Chat attachments (0006) likewise.
drop policy if exists message_media_read on storage.objects;
create policy message_media_read on storage.objects for select
  using (
    bucket_id = 'message-media'
    and public.app_active()
    and (storage.foldername(name))[1] = public.app_org()::text
  );

drop policy if exists message_media_write on storage.objects;
create policy message_media_write on storage.objects for insert
  with check (
    bucket_id = 'message-media'
    and public.app_active()
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- marketing_media_delete was created in 0005 with a permission check but no org
-- check, and neither 0006 nor the sections above touched it — so it survived as
-- the last policy on storage.objects through which one tenant could destroy
-- another's objects. Same shape as the rest: active profile, permission, org.
drop policy if exists marketing_media_delete on storage.objects;
create policy marketing_media_delete on storage.objects for delete
  using (
    bucket_id = 'marketing-media'
    and public.app_active()
    and public.app_has('marketing.publish')
    and (storage.foldername(name))[1] = public.app_org()::text
  );

-- >>> 001.sql
-- =============================================================================
-- VillaOS — complete schema. Self-contained and safely re-runnable.
--
-- This replaces the ten incremental migrations that came before it (archived
-- under supabase/legacy/). Because the database is being reset, there is no
-- value in replaying that history — this is the same end state, readable in
-- one pass.
--
-- Apply: Supabase dashboard → SQL Editor → paste → Run. Then run 002_seed.sql.
--
-- !! DESTRUCTIVE !! The teardown below drops every `villa_`-prefixed object
-- and all data in it. Nothing outside that prefix is touched.
--
-- WHY the teardown is part of this file rather than a separate one you run
-- first: the table bodies use `create table if not exists`, which silently
-- no-ops against a surviving older table. The next `create index` or `create
-- view` referencing a column that old table lacks then aborts the whole
-- script — and since the SQL editor runs it in one transaction, everything
-- rolls back and you are left exactly where you started, with a confusing
-- "column does not exist" error pointing at a line that is not the problem.
-- Dropping first makes that state unreachable.
--
-- Convention: every table is prefixed `villa_` so this drops into a shared
-- Supabase project without colliding. Every table holding customer data has
-- RLS enabled with NO permissive policy — the app reaches it only through the
-- service_role key server-side, so a leaked anon key reads nothing.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Teardown. Views first (they depend on tables), then tables, then the types
-- and function the tables depend on. `cascade` covers anything missed.
-- -----------------------------------------------------------------------------



drop function if exists villa_touch_updated_at() cascade;

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
do $$ begin create type villa_lead_temperature as enum ('hot','warm','cold'); exception when duplicate_object then null; end $$;

do $$ begin create type villa_pipeline_stage as enum (
  'new','contacted','qualifying','qualified','site_visit_scheduled',
  'site_visit_completed','negotiation','token_paid','booked','lost'
); exception when duplicate_object then null; end $$;

do $$ begin create type villa_buyer_purpose as enum (
  'self_use','family','investment','second_home','vacation_home',
  'rental_income','nri_purchase','undecided'
); exception when duplicate_object then null; end $$;

do $$ begin create type villa_timeline as enum (
  'immediate','within_1_month','1_3_months','3_6_months','6_12_months','researching','unknown'
); exception when duplicate_object then null; end $$;

do $$ begin create type villa_financing as enum ('cash','home_loan','combination','undecided'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_handoff_status as enum ('none','requested','notified','accepted','closed'); exception when duplicate_object then null; end $$;

do $$ begin create type villa_asset_kind as enum (
  'brochure','floor_plan','site_plan','master_plan','price_sheet',
  'image','video','virtual_tour','location_map','other'
); exception when duplicate_object then null; end $$;

do $$ begin create type villa_message_role as enum ('customer','agent','human_agent','system'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_visit_status as enum ('requested','scheduled','confirmed','completed','no_show','cancelled'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_unit_status as enum ('available','under_booking','reserved','sold','blocked'); exception when duplicate_object then null; end $$;

do $$ begin create type villa_user_role as enum (
  'super_admin','sales_director','sales_manager','property_consultant',
  'marketing_manager','marketing_agent','viewer'
); exception when duplicate_object then null; end $$;

do $$ begin create type villa_task_status as enum ('pending','in_progress','completed'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_task_priority as enum ('low','medium','high','urgent'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_booking_status as enum ('initiated','agreement_sent','signed','token_paid','registered','cancelled'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_payment_status as enum ('pending','partial','paid','overdue','refunded'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_campaign_status as enum ('active','paused','ended','draft'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_followup_status as enum ('pending','completed','missed','rescheduled'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_severity as enum ('info','warning','critical','success'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_content_format as enum ('post','reel_short','whatsapp','meta_ad','google_ad'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_content_tone as enum ('ultra_luxury','urgency_scarcity','investor_roi','nri_special','architectural_spotlight'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_content_status as enum ('draft','ready','scheduled','published','archived'); exception when duplicate_object then null; end $$;
do $$ begin create type villa_comm_channel as enum ('whatsapp','instagram','facebook','email','sms','web_form','call'); exception when duplicate_object then null; end $$;


-- -----------------------------------------------------------------------------
-- Shared trigger
-- -----------------------------------------------------------------------------
create or replace function villa_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;


-- =============================================================================
-- ORGANISATION
-- =============================================================================

create table if not exists villa_tenant (
  id              uuid primary key default gen_random_uuid(),
  org_name        text not null default 'Glentree Homes',
  legal_entity    text,
  logo_url        text,
  currency        text not null default 'INR',
  timezone        text not null default 'Asia/Kolkata',
  primary_phone   text,
  primary_email   text,
  address         text,
  website         text,
  -- Single-tenant today. The column exists so multi-tenant is a filter change
  -- rather than a schema rewrite when the product is resold (spec: "deploy
  -- this product to other clients").
  is_active       boolean not null default true,
  updated_at      timestamptz not null default now()
);

create table if not exists villa_team_members (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  email         text unique,
  phone         text,
  role          villa_user_role not null default 'property_consultant',
  department    text not null default 'sales',
  avatar_url    text,
  is_active     boolean not null default true,
  accepts_leads boolean not null default true,
  -- Quota drives the leaderboard; null means "not on a quota".
  quota_inr     bigint,
  languages     text[],
  joined_at     timestamptz not null default now(),
  created_at    timestamptz not null default now()
);


-- =============================================================================
-- KNOWLEDGE BASE  (Projects → Villa types → Units → Assets)
--
-- The ONLY source the AI agent may quote from. A NULL price or NULL bedroom
-- count is meaningful: it means the fact is not approved for the agent to
-- state, so it defers to a human instead of inventing one.
-- =============================================================================

create table if not exists villa_projects (
  id                    uuid primary key default gen_random_uuid(),
  slug                  text unique not null,
  name                  text not null,
  developer             text,
  status                text,
  phase                 text,
  expected_delivery     text,
  launch_date           date,

  address_line          text,
  village               text,
  mandal                text,
  district              text,
  state                 text,
  pincode               text,
  survey_no             text,
  maps_url              text,
  latitude              numeric,
  longitude             numeric,

  hmda_permit_no        text,
  hmda_permit_date      text,
  rera_number           text,
  rera_status           text,

  total_land_acres      numeric,
  total_units           integer,
  configurations        text[],

  starting_price_inr    bigint,
  max_price_inr         bigint,
  price_note            text,
  currency              text not null default 'INR',

  -- Indian villa pricing is a rate per saleable sft, not a sticker price. The
  -- headline number a buyer is quoted is rate × area, then premiums (facing,
  -- corner, park-facing), amenities, corpus, maintenance, legal and GST on top.
  -- Storing the rate and the charge structure lets the agent show the build-up
  -- honestly instead of quoting one number that is never what anyone pays.
  price_per_sft_inr     integer,
  -- { payment_schedule: [{stage, percent}], premium_charges: [{name, amount, unit}],
  --   inclusions: [], exclusions: [], offer: {...} }
  pricing               jsonb not null default '{}'::jsonb,

  cover_image           text,
  gallery               jsonb not null default '[]'::jsonb,
  positioning           text,
  usps                  jsonb not null default '[]'::jsonb,
  amenities             jsonb not null default '{}'::jsonb,
  specifications        jsonb not null default '{}'::jsonb,
  sustainability        jsonb not null default '{}'::jsonb,
  connectivity          jsonb not null default '[]'::jsonb,
  social_infrastructure jsonb not null default '{}'::jsonb,
  financing_partners    text[],

  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists villa_types (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references villa_projects(id) on delete cascade,
  name              text not null,
  plot_area_sqyd    numeric,
  built_up_sft      numeric,
  carpet_area_sft   numeric,
  facing            text,
  bedrooms          integer,
  bathrooms         integer,
  floors            integer,
  has_home_theatre  boolean,
  has_maid_room     boolean,
  private_pool      boolean,
  price_inr         bigint,
  floor_plan_url    text,
  -- Set when a field above is deliberately unknown. Surfaced to the agent so
  -- it says "the sales team will confirm" instead of guessing.
  verification_note text,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists villa_units (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references villa_projects(id) on delete cascade,
  villa_type_id uuid references villa_types(id) on delete set null,
  unit_number   text not null,
  facing        text,
  plot_area_sqyd numeric,
  -- Corner/premium plots carry area charged beyond the standard plot size.
  chargeable_extra_sqyd numeric,
  saleable_sft  numeric,
  is_corner     boolean not null default false,
  price_inr     bigint,
  status        villa_unit_status not null default 'available',
  updated_at    timestamptz not null default now(),
  unique (project_id, unit_number)
);

create table if not exists villa_assets (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references villa_projects(id) on delete cascade,
  villa_type_id   uuid references villa_types(id) on delete set null,
  kind            villa_asset_kind not null,
  title           text not null,
  description     text,
  url             text not null unique,
  mime_type       text,
  -- Section 14 of the agent spec: a render must be labelled as one, never
  -- passed off as a photograph of a built villa.
  is_ai_generated boolean not null default false,
  -- Admin control panel: the AI may only send assets flagged shareable.
  shareable_by_ai boolean not null default true,
  version         integer not null default 1,
  is_current      boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists villa_faqs (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references villa_projects(id) on delete cascade,
  question   text not null,
  answer     text not null,
  tags       text[],
  created_at timestamptz not null default now()
);


-- =============================================================================
-- CRM
-- =============================================================================

create table if not exists villa_contacts (
  id            uuid primary key default gen_random_uuid(),
  name          text,
  phone         text unique not null,
  email         text,
  contact_type  text not null default 'buyer',
  company       text,
  notes         text,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create table if not exists villa_leads (
  id                    uuid primary key default gen_random_uuid(),
  contact_id            uuid references villa_contacts(id) on delete set null,

  phone                 text unique not null,
  name                  text,
  email                 text,
  country               text,
  city                  text,
  is_nri                boolean not null default false,
  preferred_language    text not null default 'en',

  project_interest      uuid references villa_projects(id) on delete set null,
  villa_type_interest   uuid references villa_types(id) on delete set null,
  bedrooms              integer,
  budget_min_inr        bigint,
  budget_max_inr        bigint,
  buyer_purpose         villa_buyer_purpose,
  purchase_timeline     villa_timeline not null default 'unknown',
  financing_preference  villa_financing,
  preferred_location    text,
  facing_preference     text,
  amenities_of_interest text[],
  requirements_notes    text,

  lead_score            integer not null default 0 check (lead_score between 0 and 100),
  lead_temperature      villa_lead_temperature not null default 'cold',
  pipeline_stage        villa_pipeline_stage not null default 'new',
  -- Derived by the AI from conversation tone. Advisory only — it never
  -- overrides the deterministic lead_score.
  sentiment             text,
  ai_summary            text,

  assigned_to           uuid references villa_team_members(id) on delete set null,

  source                text not null default 'whatsapp',
  campaign              text,
  ad_id                 text,
  creative              text,
  keyword               text,
  landing_page          text,
  utm                   jsonb not null default '{}'::jsonb,
  referrer              text,

  brochure_sent         boolean not null default false,
  floor_plan_sent       boolean not null default false,
  price_sheet_sent      boolean not null default false,
  video_sent            boolean not null default false,

  handoff_status        villa_handoff_status not null default 'none',
  handoff_reason        text,
  handoff_at            timestamptz,
  -- Closes the loop the client asked for: after a lead is routed to sales,
  -- someone records whether it actually converted.
  conversion_confirmed  boolean,
  conversion_checked_at timestamptz,
  conversion_notes      text,

  consent_status        text not null default 'implied',
  opted_out             boolean not null default false,
  opted_out_at          timestamptz,
  ai_paused             boolean not null default false,

  -- Casual enquiries parked for a later nudge (15 days / 1-2 months).
  is_future_prospect    boolean not null default false,
  reconnect_at          timestamptz,

  notes                 text,
  first_contact_at      timestamptz not null default now(),
  last_contact_at       timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists villa_leads_temp_idx     on villa_leads (lead_temperature, lead_score desc);
create index if not exists villa_leads_last_idx     on villa_leads (last_contact_at desc);
create index if not exists villa_leads_src_idx      on villa_leads (source, campaign);
create index if not exists villa_leads_stage_idx    on villa_leads (pipeline_stage);
create index if not exists villa_leads_assigned_idx on villa_leads (assigned_to);
create index if not exists villa_leads_created_idx  on villa_leads (created_at desc);
create index if not exists villa_leads_reconnect_idx on villa_leads (is_future_prospect, reconnect_at)
  where is_future_prospect = true;

create table if not exists villa_conversations (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references villa_leads(id) on delete cascade,
  channel         villa_comm_channel not null default 'whatsapp',
  status          text not null default 'open',
  started_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  message_count   integer not null default 0,
  summary         text
);
create index if not exists villa_conv_lead_idx on villa_conversations (lead_id, last_message_at desc);

create table if not exists villa_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references villa_conversations(id) on delete cascade,
  lead_id         uuid not null references villa_leads(id) on delete cascade,
  role            villa_message_role not null,
  channel         villa_comm_channel not null default 'whatsapp',
  body            text,
  media_url       text,
  media_kind      villa_asset_kind,
  -- Meta's id, so a redelivered webhook is ignored rather than answered twice.
  wa_message_id   text unique,
  created_at      timestamptz not null default now()
);
create index if not exists villa_msg_conv_idx on villa_messages (conversation_id, created_at);
create index if not exists villa_msg_lead_idx on villa_messages (lead_id, created_at desc);

create table if not exists villa_tool_calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid references villa_conversations(id) on delete cascade,
  lead_id         uuid references villa_leads(id) on delete cascade,
  tool_name       text not null,
  input           jsonb,
  output          jsonb,
  ok              boolean not null default true,
  error           text,
  duration_ms     integer,
  created_at      timestamptz not null default now()
);

create table if not exists villa_site_visits (
  id                   uuid primary key default gen_random_uuid(),
  lead_id              uuid not null references villa_leads(id) on delete cascade,
  project_id           uuid references villa_projects(id) on delete set null,
  assigned_to          uuid references villa_team_members(id) on delete set null,
  scheduled_at         timestamptz,
  preferred_date       date,
  preferred_time       text,
  completed_at         timestamptz,
  visitor_count        integer,
  visit_type           text not null default 'site',
  status               villa_visit_status not null default 'requested',
  transport_arranged   boolean not null default false,
  outcome              text,
  feedback             text,
  special_requirements text,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists villa_visits_sched_idx on villa_site_visits (scheduled_at desc);

create table if not exists villa_handoffs (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references villa_leads(id) on delete cascade,
  conversation_id uuid references villa_conversations(id) on delete set null,
  assigned_to     uuid references villa_team_members(id) on delete set null,
  reason          text not null,
  payload         text not null,
  notified        boolean not null default false,
  notified_at     timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists villa_tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  description  text,
  lead_id      uuid references villa_leads(id) on delete cascade,
  assigned_to  uuid references villa_team_members(id) on delete set null,
  status       villa_task_status not null default 'pending',
  priority     villa_task_priority not null default 'medium',
  task_type    text not null default 'follow_up',
  due_at       timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists villa_tasks_due_idx on villa_tasks (status, due_at);

create table if not exists villa_follow_ups (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references villa_leads(id) on delete cascade,
  assigned_to   uuid references villa_team_members(id) on delete set null,
  scheduled_at  timestamptz not null,
  completed_at  timestamptz,
  status        villa_followup_status not null default 'pending',
  channel       villa_comm_channel not null default 'whatsapp',
  message       text,
  -- Outside WhatsApp's 24h window only an approved template may be sent, so
  -- free text and template name are stored separately.
  template_name text,
  notes         text,
  ai_generated  boolean not null default false,
  dispatched_at timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists villa_followups_due_idx on villa_follow_ups (status, scheduled_at);


-- =============================================================================
-- SALES & REVENUE
-- =============================================================================

create table if not exists villa_bookings (
  id                uuid primary key default gen_random_uuid(),
  booking_number    text unique not null,
  lead_id           uuid references villa_leads(id) on delete set null,
  contact_id        uuid references villa_contacts(id) on delete set null,
  project_id        uuid references villa_projects(id) on delete set null,
  villa_type_id     uuid references villa_types(id) on delete set null,
  unit_id           uuid references villa_units(id) on delete set null,

  customer_name     text not null,
  customer_phone    text not null,
  customer_email    text,
  kyc_complete      boolean not null default false,

  value_inr         bigint not null default 0,
  token_amount_inr  bigint not null default 0,
  amount_paid_inr   bigint not null default 0,
  booking_date      date not null default current_date,
  agreement_date    date,
  registration_date date,

  status            villa_booking_status not null default 'initiated',
  payment_status    villa_payment_status not null default 'pending',
  assigned_to       uuid references villa_team_members(id) on delete set null,

  -- Copied off the lead at booking time so revenue attribution survives a
  -- later edit to the lead row.
  source            text,
  campaign          text,

  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists villa_bookings_date_idx on villa_bookings (booking_date desc);

create table if not exists villa_payments (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references villa_bookings(id) on delete cascade,
  milestone  text not null,
  amount_inr bigint not null,
  due_date   date,
  paid_date  date,
  status     villa_payment_status not null default 'pending',
  created_at timestamptz not null default now()
);
create index if not exists villa_payments_booking_idx on villa_payments (booking_id);


-- =============================================================================
-- MARKETING
-- =============================================================================

create table if not exists villa_campaigns (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  platform    text not null,
  status      villa_campaign_status not null default 'draft',
  project_id  uuid references villa_projects(id) on delete set null,
  external_id text,
  start_date  date,
  end_date    date,
  budget_inr  bigint not null default 0,
  spent_inr   bigint not null default 0,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (platform, name)
);

create table if not exists villa_content_drafts (
  id                     uuid primary key default gen_random_uuid(),
  project_id             uuid references villa_projects(id) on delete cascade,
  villa_type_id          uuid references villa_types(id) on delete set null,
  format                 villa_content_format not null,
  tone                   villa_content_tone not null default 'ultra_luxury',
  language               text not null default 'en',
  custom_notes           text,

  headline               text not null,
  primary_text           text not null,
  secondary_text         text,
  hashtags               text[] not null default '{}',
  call_to_action         text,
  cta_button_text        text,
  suggested_audio        text,
  video_script           jsonb,
  visual_prompt          text,
  target_audience_advice text,
  target_platforms       text[] not null default '{}',

  -- False when the offline template produced this (no Gemini key, or the call
  -- failed) — surfaced in the UI so nobody mistakes it for AI output.
  generated_by_ai        boolean not null default false,
  status                 villa_content_status not null default 'draft',
  scheduled_for          timestamptz,
  created_at             timestamptz not null default now()
);
create index if not exists villa_drafts_project_idx on villa_content_drafts (project_id, created_at desc);

-- Publish attempts. A row here is a RECORD OF INTENT, not proof of a post:
-- `status` stays 'pending_manual' until a real platform integration exists.
create table if not exists villa_publish_log (
  id           uuid primary key default gen_random_uuid(),
  draft_id     uuid references villa_content_drafts(id) on delete cascade,
  channel      text not null,
  status       text not null default 'pending_manual',
  external_url text,
  error        text,
  published_at timestamptz,
  created_at   timestamptz not null default now()
);

create table if not exists villa_channel_settings (
  id                uuid primary key default gen_random_uuid(),
  channel           text unique not null,
  label             text not null,
  enabled           boolean not null default false,
  credential_status text not null default 'not_connected',
  notes             text,
  updated_at        timestamptz not null default now()
);

create table if not exists villa_integrations (
  id            uuid primary key default gen_random_uuid(),
  provider      text unique not null,
  label         text not null,
  category      text not null,
  is_connected  boolean not null default false,
  status        text not null default 'disconnected',
  last_sync_at  timestamptz,
  error_message text,
  updated_at    timestamptz not null default now()
);

create table if not exists villa_touchpoints (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references villa_leads(id) on delete cascade,
  channel     text not null,
  campaign    text,
  detail      text,
  occurred_at timestamptz not null default now()
);
create index if not exists villa_touchpoints_lead_idx on villa_touchpoints (lead_id, occurred_at);


-- =============================================================================
-- AUTOMATION, INTELLIGENCE, AUDIT
-- =============================================================================

create table if not exists villa_automations (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  description      text,
  is_active        boolean not null default false,
  trigger_event    text not null,
  conditions       jsonb not null default '[]'::jsonb,
  actions          jsonb not null default '[]'::jsonb,
  execution_count  integer not null default 0,
  last_executed_at timestamptz,
  created_at       timestamptz not null default now()
);

create table if not exists villa_automation_runs (
  id            uuid primary key default gen_random_uuid(),
  automation_id uuid not null references villa_automations(id) on delete cascade,
  lead_id       uuid references villa_leads(id) on delete set null,
  ok            boolean not null default true,
  detail        text,
  created_at    timestamptz not null default now()
);

create table if not exists villa_activities (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid references villa_leads(id) on delete cascade,
  actor         text,
  activity_type text not null,
  description   text not null,
  channel       text,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists villa_activities_lead_idx on villa_activities (lead_id, created_at desc);
create index if not exists villa_activities_time_idx on villa_activities (created_at desc);

create table if not exists villa_notifications (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,
  title       text not null,
  description text,
  severity    villa_severity not null default 'info',
  href        text,
  is_read     boolean not null default false,
  lead_id     uuid references villa_leads(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists villa_notif_unread_idx on villa_notifications (is_read, created_at desc);

create table if not exists villa_ai_insights (
  id              uuid primary key default gen_random_uuid(),
  insight_type    text not null default 'recommendation',
  severity        villa_severity not null default 'info',
  title           text not null,
  description     text not null,
  -- The actual numbers the insight was derived from, so any claim it makes
  -- can be checked rather than trusted.
  evidence        jsonb not null default '[]'::jsonb,
  recommendation  text,
  expected_impact text,
  action_label    text,
  action_href     text,
  category        text,
  is_dismissed    boolean not null default false,
  generated_by_ai boolean not null default false,
  created_at      timestamptz not null default now()
);

create table if not exists villa_objections (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid references villa_leads(id) on delete set null,
  conversation_id uuid references villa_conversations(id) on delete set null,
  category        text not null,
  verbatim        text,
  created_at      timestamptz not null default now()
);
create index if not exists villa_obj_cat_idx on villa_objections (category, created_at desc);

create table if not exists villa_questions (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid references villa_leads(id) on delete set null,
  conversation_id uuid references villa_conversations(id) on delete set null,
  topic           text not null,
  verbatim        text,
  unanswered      boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists villa_q_topic_idx on villa_questions (topic, created_at desc);


-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
drop trigger if exists villa_leads_touch on villa_leads;
create trigger villa_leads_touch before update on villa_leads
  for each row execute function villa_touch_updated_at();

drop trigger if exists villa_projects_touch on villa_projects;
create trigger villa_projects_touch before update on villa_projects
  for each row execute function villa_touch_updated_at();

drop trigger if exists villa_bookings_touch on villa_bookings;
create trigger villa_bookings_touch before update on villa_bookings
  for each row execute function villa_touch_updated_at();

drop trigger if exists villa_campaigns_touch on villa_campaigns;
create trigger villa_campaigns_touch before update on villa_campaigns
  for each row execute function villa_touch_updated_at();


-- -----------------------------------------------------------------------------
-- Row Level Security
--
-- Customer data: RLS on, no policy. Only the server-side service_role key can
-- read it, so a leaked anon key returns zero rows.
-- Marketing collateral: public read, write locked.
-- -----------------------------------------------------------------------------
alter table villa_tenant           enable row level security;
alter table villa_team_members     enable row level security;
alter table villa_contacts         enable row level security;
alter table villa_leads            enable row level security;
alter table villa_conversations    enable row level security;
alter table villa_messages         enable row level security;
alter table villa_tool_calls       enable row level security;
alter table villa_site_visits      enable row level security;
alter table villa_handoffs         enable row level security;
alter table villa_tasks            enable row level security;
alter table villa_follow_ups       enable row level security;
alter table villa_bookings         enable row level security;
alter table villa_payments         enable row level security;
alter table villa_campaigns        enable row level security;
alter table villa_content_drafts   enable row level security;
alter table villa_publish_log      enable row level security;
alter table villa_channel_settings enable row level security;
alter table villa_integrations     enable row level security;
alter table villa_touchpoints      enable row level security;
alter table villa_automations      enable row level security;
alter table villa_automation_runs  enable row level security;
alter table villa_activities       enable row level security;
alter table villa_notifications    enable row level security;
alter table villa_ai_insights      enable row level security;
alter table villa_objections       enable row level security;
alter table villa_questions        enable row level security;

alter table villa_projects enable row level security;
alter table villa_types    enable row level security;
alter table villa_units    enable row level security;
alter table villa_assets   enable row level security;
alter table villa_faqs     enable row level security;

do $$ begin
  create policy villa_projects_read on villa_projects for select using (true);
  create policy villa_types_read    on villa_types    for select using (true);
  create policy villa_units_read    on villa_units    for select using (true);
  create policy villa_assets_read   on villa_assets   for select using (true);
  create policy villa_faqs_read     on villa_faqs     for select using (true);
exception when duplicate_object then null; end $$;


-- =============================================================================
-- REPORTING VIEWS
-- =============================================================================

create or replace view villa_funnel as
select
  (select count(*) from villa_conversations)                          as conversations,
  (select count(*) from villa_leads)                                  as leads,
  (select count(*) from villa_leads where lead_score >= 50)           as qualified_leads,
  (select count(*) from villa_leads where lead_temperature = 'hot')   as hot_leads,
  (select count(*) from villa_leads where lead_temperature = 'warm')  as warm_leads,
  (select count(*) from villa_leads where lead_temperature = 'cold')  as cold_leads,
  (select count(*) from villa_site_visits)                            as site_visits_requested,
  (select count(*) from villa_site_visits where status = 'completed') as site_visits_completed,
  (select count(*) from villa_bookings where status <> 'cancelled')   as bookings,
  (select coalesce(sum(value_inr),0) from villa_bookings where status <> 'cancelled') as revenue_inr,
  (select count(*) from villa_handoffs)                               as handoffs;

create or replace view villa_daily_leads as
select
  created_at::date                                 as day,
  count(*)                                         as leads,
  count(*) filter (where lead_score >= 50)         as qualified,
  count(*) filter (where lead_temperature = 'hot') as hot
from villa_leads
group by 1 order by 1 desc;

create or replace view villa_revenue_monthly as
select
  date_trunc('month', booking_date)::date as month,
  count(*)                                as bookings,
  sum(value_inr)                          as booked_value_inr,
  sum(amount_paid_inr)                    as collected_inr
from villa_bookings
where status <> 'cancelled'
group by 1 order by 1 desc;

create or replace view villa_objection_summary as
select category, count(*) as total,
  round(100.0 * count(*) / nullif(sum(count(*)) over (), 0), 1) as pct
from villa_objections group by category order by total desc;

create or replace view villa_source_summary as
select source, campaign,
  count(*)                                         as leads,
  count(*) filter (where lead_temperature = 'hot') as hot,
  count(*) filter (where lead_score >= 50)         as qualified,
  round(avg(lead_score), 1)                        as avg_score
from villa_leads group by source, campaign order by leads desc;

-- Bookings are pre-aggregated in a subquery on purpose: joining them directly
-- alongside leads and site visits fans each booking out across the cartesian
-- product, which count(distinct) hides but sum() cannot undo.
create or replace view villa_team_performance as
select
  t.id, t.name, t.role, t.department, t.quota_inr,
  count(distinct l.id)                                          as assigned_leads,
  count(distinct l.id) filter (where l.lead_temperature = 'hot') as hot_leads,
  count(distinct sv.id)                                         as site_visits,
  coalesce(b.bookings, 0)                                       as bookings,
  coalesce(b.revenue_inr, 0)                                    as revenue_inr,
  case when count(distinct l.id) > 0
       then round(100.0 * coalesce(b.bookings,0) / count(distinct l.id), 1) end as conversion_rate,
  case when t.quota_inr > 0
       then round(100.0 * coalesce(b.revenue_inr,0) / t.quota_inr, 1) end as quota_attainment
from villa_team_members t
left join villa_leads l on l.assigned_to = t.id
left join villa_site_visits sv on sv.lead_id = l.id
left join (
  select assigned_to, count(*) as bookings, sum(value_inr) as revenue_inr
  from villa_bookings where status <> 'cancelled' and assigned_to is not null
  group by assigned_to
) b on b.assigned_to = t.id
group by t.id, t.name, t.role, t.department, t.quota_inr, b.bookings, b.revenue_inr
order by revenue_inr desc;

-- Bookings are pre-aggregated per campaign for the same reason as in
-- villa_team_performance: joining them alongside leads fans each booking out
-- across the lead rows. `sum(distinct value_inr)` was the old defence, and it
-- was wrong — two villas sold at the SAME price are one distinct value, so the
-- second sale silently vanished from revenue and ROAS. Identical prices are
-- the norm here, not the exception: units of one villa type share a list price.
create or replace view villa_campaign_performance as
select
  c.id, c.name, c.platform, c.status, c.budget_inr, c.spent_inr,
  c.impressions, c.clicks,
  case when c.impressions > 0
       then round(100.0 * c.clicks / c.impressions, 2) end        as ctr,
  count(distinct l.id)                                            as leads,
  count(distinct l.id) filter (where l.lead_score >= 50)          as qualified_leads,
  coalesce(b.bookings, 0)                                         as bookings,
  coalesce(b.revenue_inr, 0)                                      as revenue_inr,
  case when count(distinct l.id) > 0
       then round(c.spent_inr::numeric / count(distinct l.id), 0) end as cpl_inr,
  case when c.spent_inr > 0
       then round(coalesce(b.revenue_inr,0)::numeric / c.spent_inr, 2) end as roas
from villa_campaigns c
left join villa_leads l on l.campaign = c.name
left join (
  select l2.campaign, count(*) as bookings, sum(b2.value_inr) as revenue_inr
  from villa_bookings b2
  join villa_leads l2 on l2.id = b2.lead_id
  where b2.status <> 'cancelled' and l2.campaign is not null
  group by l2.campaign
) b on b.campaign = c.name
group by c.id, c.name, c.platform, c.status, c.budget_inr, c.spent_inr,
         c.impressions, c.clicks, b.bookings, b.revenue_inr
order by c.spent_inr desc;

-- Real-time inventory per villa type, for the availability board.
create or replace view villa_inventory_summary as
select
  p.name as project_name,
  vt.name as villa_type,
  vt.id   as villa_type_id,
  count(u.id)                                                as total_units,
  count(u.id) filter (where u.status = 'available')          as available,
  count(u.id) filter (where u.status = 'under_booking')      as under_booking,
  count(u.id) filter (where u.status = 'reserved')           as reserved,
  count(u.id) filter (where u.status = 'sold')               as sold
from villa_types vt
join villa_projects p on p.id = vt.project_id
left join villa_units u on u.villa_type_id = vt.id
group by p.name, vt.name, vt.id
order by p.name, vt.name;

-- Days from first contact to booking — sales velocity.
create or replace view villa_sales_velocity as
select
  b.id as booking_id,
  b.booking_number,
  l.source,
  l.campaign,
  b.value_inr,
  extract(day from (b.created_at - l.first_contact_at))::int as days_to_close
from villa_bookings b
join villa_leads l on l.id = b.lead_id
where b.status <> 'cancelled';


-- =============================================================================
-- VIEW SECURITY  — must come after every view is defined.
--
-- A Postgres view runs with the permissions of its OWNER, not its caller. That
-- means a view over an RLS-protected table happily returns rows the caller
-- could never select directly — Supabase flags these as UNRESTRICTED in the
-- table editor. Verified against the live project: villa_funnel,
-- villa_source_summary, villa_daily_leads and villa_inventory_summary all
-- returned real data to the ANON key, which is public and ships to browsers.
--
-- security_invoker = on makes each view evaluate as the caller, so the base
-- table's RLS applies and anon sees nothing. The app is unaffected: it uses the
-- service_role key, which bypasses RLS as before.
--
-- The explicit revoke is belt and braces — it stops a future `grant select on
-- all tables` from silently re-opening them.
-- =============================================================================
alter view villa_funnel               set (security_invoker = on);
alter view villa_daily_leads          set (security_invoker = on);
alter view villa_revenue_monthly      set (security_invoker = on);
alter view villa_objection_summary    set (security_invoker = on);
alter view villa_source_summary       set (security_invoker = on);
alter view villa_team_performance     set (security_invoker = on);
alter view villa_campaign_performance set (security_invoker = on);
alter view villa_inventory_summary    set (security_invoker = on);
alter view villa_sales_velocity       set (security_invoker = on);

revoke all on
  villa_funnel, villa_daily_leads, villa_revenue_monthly,
  villa_objection_summary, villa_source_summary, villa_team_performance,
  villa_campaign_performance, villa_inventory_summary, villa_sales_velocity
from anon, authenticated;

-- Customer-data tables: RLS already returns zero rows to anon, but revoking
-- removes the surface entirely rather than relying on a policy staying absent.
revoke all on
  villa_leads, villa_messages, villa_conversations, villa_contacts,
  villa_bookings, villa_payments, villa_tool_calls, villa_handoffs,
  villa_site_visits, villa_tasks, villa_follow_ups, villa_team_members,
  villa_tenant, villa_activities, villa_notifications, villa_ai_insights,
  villa_touchpoints, villa_objections, villa_questions,
  villa_automations, villa_automation_runs, villa_campaigns,
  villa_content_drafts, villa_publish_log, villa_channel_settings,
  villa_integrations
from anon, authenticated;

-- >>> 002_seed.sql
-- =============================================================================
-- VillaOS — Glentree Serenity knowledge base.
--
-- Run AFTER 001_schema.sql. Safely re-runnable (every insert upserts or guards).
--
-- SOURCES. Every value here is transcribed from approved collateral:
--   - the customer sales presentation (Glentree Homes Presentation.pdf)
--   - the full and mini brochures (SERENITY Brochure.pdf, SERENITY mini Brochure.pdf)
--   - the site layout (Serenity Layout.pdf)
--   - the live site glentreehomes.in
-- Nothing is inferred. Where the sources are silent the column stays NULL and
-- carries a verification_note — the AI agent treats NULL as "not approved to
-- state" and defers to a human rather than guessing. That unverified state is
-- a deliberate feature of this system, not missing data.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tenant. "Glentree Villas LLP" is the registered entity printed in the
-- brochure footer; "Glentree Homes" is the trading brand on the website.
-- -----------------------------------------------------------------------------
insert into villa_tenant (org_name, legal_entity, currency, timezone, primary_phone, primary_email, address, website)
select 'Glentree Homes', 'Glentree Villas LLP', 'INR', 'Asia/Kolkata',
       '+91 96466 44644', 'sales@glentreehomes.in',
       'H.No 8-2-293/82/A/1130 & 1130/1, Plot No. 1130, Ground Floor, Shreya Towers, Jubilee Hills, Road No. 36, Hyderabad – 500033',
       'https://glentreehomes.in'
where not exists (select 1 from villa_tenant);


-- -----------------------------------------------------------------------------
-- Project
--
-- Columns left NULL on purpose, because no approved source states them:
--   phase, launch_date          — no phasing or launch date published
--   latitude, longitude         — the brochure gives a QR map link, not coords
--   max_price_inr               — only a starting price is published
--   cover_image, gallery        — the /public JPGs are registered as assets
--                                 below; wiring one as the project cover is a
--                                 marketing choice, not a fact, so it is left
--                                 for the team to set in the admin UI. The
--                                 project pages fall back to a gradient.
-- -----------------------------------------------------------------------------
insert into villa_projects (
  slug, name, developer, status, expected_delivery,
  address_line, survey_no, village, mandal, district, state, pincode,
  hmda_permit_no, hmda_permit_date, rera_number, rera_status,
  total_land_acres, total_units, configurations,
  starting_price_inr, price_per_sft_inr, pricing, price_note, positioning,
  usps, amenities, specifications, sustainability, connectivity,
  social_infrastructure, financing_partners
) values (
  'glentree-serenity', 'Glentree Serenity', 'Glentree Villas LLP',
  'Under Construction',
  -- Two official documents say June 2029; the website has shown October 2029.
  -- The documents win, and the conflict is disclosed to the customer by the
  -- "I have seen a different possession date" FAQ further down rather than
  -- being quietly resolved here.
  'June 2029 (T&C Apply)',
  'Sy. No. 578, Nadergul Village, Balapur Mandal, Ranga Reddy, Hyderabad',
  'Survey No. 578', 'Nadergul', 'Balapur', 'Rangareddy', 'Telangana', '501510',
  '012013/LO/HMDA/3194/SMD/2024', '09-Oct-2025', 'P02400010707', 'Registered',
  -- Marketed as 184. The mini-brochure's unit table actually numbers to 185;
  -- unreconciled, so the marketed figure is what the agent quotes.
  18, 184,
  array['3 BHK + Home Theatre', '4 BHK + Home Theatre'],
  -- Lowest base = smallest villa at the current rate: 2836 sft × ₹7,700.
  -- This is BASE ONLY. Amenities, corpus, maintenance, legal and GST are extra,
  -- and any facing/corner premium is on top of that.
  21837200,
  7700,

  '{
    "rate_per_sft_inr": 7700,
    "rate_basis": "saleable / built-up area",
    "offer": {
      "name": "Pre-launch rate",
      "rate_per_sft_inr": 7700,
      "limit": "First 20 customers only",
      "conditions": "Limited pre-launch opportunity, subject to villa availability."
    },
    "payment_schedule_note": "Stage 2 on the price sheet reads 20 percent including the initial amount, so it is CUMULATIVE with the 5 percent booking advance rather than additional to it. Read incrementally the printed figures total 105 percent; treating stage 2 as cumulative gives 100 percent. The percent field below is the incremental amount actually due at each stage; percent_on_sheet is the figure as printed.",
    "payment_schedule": [
      {"stage": 1, "milestone": "Booking advance", "percent": 5, "percent_on_sheet": 5},
      {"stage": 2, "milestone": "At Agreement, or 30 days from booking, whichever is earlier", "percent": 15, "percent_on_sheet": 20, "note": "Sheet shows 20% including the 5% booking advance, so 15% is the further amount due."},
      {"stage": 3, "milestone": "On completion of footings", "percent": 20, "percent_on_sheet": 20},
      {"stage": 4, "milestone": "On completion of 1st floor slab", "percent": 15, "percent_on_sheet": 15},
      {"stage": 5, "milestone": "On completion of 2nd floor slab", "percent": 15, "percent_on_sheet": 15},
      {"stage": 6, "milestone": "On completion of brickwork and plastering", "percent": 15, "percent_on_sheet": 15},
      {"stage": 7, "milestone": "On completion of flooring", "percent": 10, "percent_on_sheet": 10},
      {"stage": 8, "milestone": "Handing over", "percent": 5, "percent_on_sheet": 5}
    ],
    "premium_charges": [
      {"name": "Amenities charges",           "amount_inr": 300,    "unit": "per sft"},
      {"name": "Charges for extra land",      "amount_inr": 60000,  "unit": "per sq yd"},
      {"name": "East facing",                 "amount_inr": 750000, "unit": "one-time"},
      {"name": "Corner plot",                 "amount_inr": 750000, "unit": "one-time"},
      {"name": "North-east corner",           "amount_inr": 1500000,"unit": "one-time"},
      {"name": "Park / clubhouse facing",     "amount_inr": 500000, "unit": "one-time"},
      {"name": "Corpus fund",                 "amount_inr": 500000, "unit": "one-time"},
      {"name": "Maintenance",                 "amount_inr": 350,    "unit": "per sft, covers 2 years"},
      {"name": "Legal and documentation",     "amount_inr": 25000,  "unit": "one-time"},
      {"name": "GST",                         "percent": 5,         "unit": "on applicable value"}
    ],
    "excluded_from_base": [
      "GST at 5%",
      "Registration and stamp duty (as per government rates at the time of registration)",
      "Amenities charges",
      "Corpus fund",
      "Maintenance",
      "Legal and documentation charges",
      "Facing, corner and park-facing premiums where applicable"
    ],
    "disclaimer": "Prices are subject to change without prior notice. T&C apply. The villa-wise total is confirmed on the official cost sheet before booking."
  }'::jsonb,

  'Current pre-launch rate is ₹7,700 per sft on saleable area, for the first 20 customers only. The base villa price is rate × area; amenities (₹300/sft), corpus (₹5 L), maintenance (₹3.50/sft for 2 years), legal (₹25,000) and GST at 5% are additional, as are facing, corner and park-facing premiums where they apply. Registration and stamp duty are at government rates. The exact villa-wise total comes from the official cost sheet. Prices are subject to change without notice.',
  'A premium gated triplex villa community at Nadergul, South Hyderabad — 184 villas across 18 acres, Vastu-compliant, with two clubhouses, five themed parks and direct access to the ORR, Adibatla IT hub and the international airport.',

  '[
    "One of the first premium gated villa communities in this region",
    "18-acre low-density development with only 184 triplex villas",
    "Two clubhouses totalling 42,345+ SFT — Club Serene and Veranda Pavilion",
    "Five themed parks across approximately 5 acres",
    "83,000+ Sq. Ft. of green space",
    "85+ curated amenities for all age groups",
    "Dedicated cycling track",
    "Wide HMDA access roads: 150 ft, 120 ft and 60 ft",
    "Fully underground utility network — no overhead cabling",
    "Dedicated parking for every villa",
    "100% DG power backup",
    "Hydro-pneumatic water supply",
    "CCTV surveillance across common areas",
    "Fiber-to-home connectivity",
    "Internal home lift provision",
    "VRV air conditioning provision",
    "EV charging enabled community",
    "Smart IoT water metering",
    "Targeting IGBC Gold certification",
    "Positioned near the starting zone of the Future City corridor"
  ]'::jsonb,

  '{
    "clubhouse": {
      "total_area_sft": "42,345+",
      "count": 2,
      "club_serene_sft": "29,479",
      "club_serene": ["Triple-height entrance lobby", "Guest lounge", "Banquet hall", "Cafe (provision)", "Covered terrace", "Gymnasium", "Yoga and aerobics studio", "Salon and spa", "Swimming pool", "Poolside deck", "Barbeque terrace", "Indoor kids play area", "Gaming zone", "Library", "Creche", "Co-working area", "Guest house suites (3)"],
      "veranda_pavilion_sft": "12,866",
      "veranda_pavilion": ["Double-height entrance lobby", "Gym / multipurpose hall", "Badminton courts (2)", "Squash court", "Indoor games area", "Board games zone"]
    },
    "sports_and_fitness": ["Gymnasium", "Swimming pool", "Tennis court", "Squash court", "Volleyball court", "Cricket pitch", "Half basketball court", "Pickleball", "Outdoor fitness area", "Yoga deck", "Aerobics studio", "Skating track", "Cycling track"],
    "family_and_recreation": ["Amphitheatre", "Celebration lawn", "Party lawn", "Gaming zone", "Library", "Creche", "Co-working space", "Guest rooms", "Salon and spa", "Banquet hall", "Cloud kitchen"],
    "kids_and_seniors": ["Kids play area", "Toddler zone", "Senior citizen plaza", "Swing lawns", "Seating zones", "Pet park"],
    "themed_parks": {
      "total_acres": 5,
      "green_space_sft": "83,000+",
      "parks": [
        {"name": "Sahavas", "theme": "The Social Park", "features": ["Community interaction spaces", "Celebration lawns", "Seating plazas"]},
        {"name": "Veer Garden", "theme": "The Sports Park", "features": ["Outdoor fitness zones", "Sports and activity areas", "Walking and jogging pathways"]},
        {"name": "Aranya", "theme": "The Forest Park", "features": ["Dense tree plantation", "Natural green buffers", "Forest-themed landscaping"]},
        {"name": "Ekaanth", "theme": "The Serene Garden", "features": ["Meditation lawns", "Yoga spaces", "Quiet seating areas"]},
        {"name": "Ananda Vana", "theme": "The Wellness Garden", "features": ["Wellness landscaping", "Walking trails", "Senior citizen friendly spaces"]}
      ]
    },
    "green_and_open_spaces": ["Walking pathways", "Dense plantation areas", "Meditation lawn", "Celebration lawns", "Yoga spaces", "Water features", "Pergolas", "Seating plazas"]
  }'::jsonb,

  '{
    "structure": ["RCC framed structure", "Designed to withstand wind and seismic loads"],
    "walls": ["8-inch external solid block walls", "4-inch internal solid block walls", "Double coat cement plaster, smooth finish"],
    "doors_and_windows": ["Teak wood main door frame with veneer shutter, melamine polish, premium hardware", "Biometric lock on main door", "Hardwood internal door frames with designer shutters", "UPVC French doors with toughened glass", "UPVC windows with mosquito mesh provision"],
    "flooring": ["800x800mm double-charged vitrified tiles in living, dining, kitchen and bedrooms", "Wooden finish flooring in home theatre", "600x1200mm glazed vitrified wall tiles and anti-skid flooring in toilets", "Granite staircase", "Anti-skid vitrified tiles in sit-out and balconies", "Paver tiles or natural stone in parking and setbacks"],
    "kitchen": ["Granite platform with stainless steel sink", "Electrical points for refrigerator, microwave, mixer, chimney and water purifier", "Municipal, softener and domestic water provision"],
    "bathrooms": ["Wall-hung EWC (Jaquar/Grohe or equivalent) with concealed flush", "Wash basin (Grohe/Jaquar or equivalent)", "Single-lever hot and cold diverter with shower", "Geyser provision in all bathrooms"],
    "electrical": ["3-phase supply per villa", "Concealed copper wiring (Finolex/Polycab/Havells or equivalent)", "Designer modular switches (Legrand/Havells or equivalent)", "Air conditioning provision in all rooms"],
    "paint": ["Two coats acrylic emulsion over putty internally", "Texture and weatherproof exterior emulsion"],
    "underground_infrastructure": ["Underground electrical cabling", "Underground drainage network", "Underground sewage lines", "Underground water distribution", "Underground fiber internet", "Dedicated storm water drainage", "Concealed service corridors"],
    "smart_and_future_ready": ["Internal home lift provision (hydraulic lift shaft provided)", "VRV air conditioning provision", "Fiber-to-home connectivity", "Intercom facility connecting security", "DTH provision", "IoT-based water metering", "EV charging ready infrastructure"],
    "security": ["Gated community with compound wall", "Round-the-clock security", "CCTV surveillance in common areas", "Controlled access"],
    "utilities": ["100% power backup through acoustic DG sets (excluding ACs and geysers)", "Treated water supply", "Hydro-pneumatic water system"],
    "access_roads": ["150 ft HMDA road", "120 ft HMDA road", "60 ft HMDA road"]
  }'::jsonb,

  '{
    "target_certification": "IGBC Gold Rating (Proposed — not yet awarded)",
    "features": ["Water Treatment Plant (WTP)", "Sewage Treatment Plant (STP) with treated water reused for landscaping", "Rainwater harvesting as per norms", "Water recycling systems", "Efficient plumbing fixtures", "Smart IoT water meters", "Solar power", "EV charging enabled parking", "Enhanced natural ventilation", "Daylight optimization"]
  }'::jsonb,

  -- Drive times as published in the brochure. The agent must always add that
  -- actual travel time varies with traffic.
  '[
    {"place": "TSIIC Aerospace SEZ", "minutes": "5"},
    {"place": "DPS Nadergul", "minutes": "5"},
    {"place": "MVSR Engineering College", "minutes": "5"},
    {"place": "Spoorthy Engineering College", "minutes": "10"},
    {"place": "Apollo Clinics (Diagnostics)", "minutes": "10"},
    {"place": "Adibatla IT Hub", "minutes": "12"},
    {"place": "TCS Adibatla", "minutes": "12"},
    {"place": "Narayana Institutions", "minutes": "15"},
    {"place": "Sri Chaitanya Institutions", "minutes": "15"},
    {"place": "Wonderla", "minutes": "16"},
    {"place": "Government Hospital", "minutes": "18"},
    {"place": "Foxconn (KK Park)", "minutes": "20"},
    {"place": "Fab City", "minutes": "23"},
    {"place": "Rajiv Gandhi International Airport", "minutes": "24"},
    {"place": "Karmanghat", "minutes": "24"},
    {"place": "DRDO", "minutes": "24"},
    {"place": "Owaisi Hospital", "minutes": "24"},
    {"place": "Velocity International School", "minutes": "27"},
    {"place": "Sri Sri Academy", "minutes": "27"},
    {"place": "LB Nagar", "minutes": "28"},
    {"place": "Kamineni Hospital", "minutes": "29"},
    {"place": "Rainbow Children''s Hospital", "minutes": "29"},
    {"place": "Aga Khan Academy", "minutes": "30"},
    {"place": "GMR School of Business", "minutes": "30"},
    {"place": "Ramoji Film City", "minutes": "30"},
    {"place": "Statue of Equality", "minutes": "38"},
    {"place": "Yashoda Hospital", "minutes": "39"},
    {"place": "Nehru Zoological Park", "minutes": "42"},
    {"place": "Future City", "minutes": "45"}
  ]'::jsonb,

  '{
    "schools": ["Delhi Public School Nadergul", "MVSR Engineering College", "Narayana Institutions", "Sri Chaitanya Institutions", "Sri Sri Academy", "Aga Khan Academy", "Velocity International School", "GMR School of Business"],
    "hospitals": ["Apollo Clinics", "Kamineni Hospital", "Yashoda Hospital", "Rainbow Children''s Hospital", "Owaisi Hospital"],
    "growth_drivers": ["Future City development", "Adibatla IT expansion", "Aerospace and SEZ growth", "Airport corridor development", "ORR connectivity", "Proposed Bullet Train Hub", "Greenfield Road"]
  }'::jsonb,

  array['HDFC Bank','ICICI Bank','State Bank of India (SBI)','Bajaj Housing Finance','Axis Bank','LIC Housing Finance','IDFC First Bank','PNB Housing Finance']
)
on conflict (slug) do update set
  name = excluded.name, developer = excluded.developer, status = excluded.status,
  expected_delivery = excluded.expected_delivery, rera_number = excluded.rera_number,
  rera_status = excluded.rera_status, starting_price_inr = excluded.starting_price_inr,
  price_note = excluded.price_note, positioning = excluded.positioning,
  usps = excluded.usps, amenities = excluded.amenities,
  specifications = excluded.specifications, sustainability = excluded.sustainability,
  connectivity = excluded.connectivity, social_infrastructure = excluded.social_infrastructure,
  financing_partners = excluded.financing_partners, updated_at = now();


-- -----------------------------------------------------------------------------
-- Villa types.
--
-- The brochure's per-type spec sheets resolve the plot-size → bedroom mapping
-- that the presentation alone left ambiguous: 200 sq yd = 3 BHK,
-- 267 sq yd = 4 BHK, 300 sq yd = 4 BHK + maid room. Built-up areas match the
-- presentation exactly, which corroborates the mapping.
--
-- price_inr is now the BASE price only: built_up_sft × ₹7,700 pre-launch rate,
-- computed rather than hardcoded so it stays consistent if the rate changes.
-- It excludes amenities, corpus, maintenance, legal, GST, registration and any
-- facing/corner premium. The verification_note says so on every row, because a
-- buyer told "₹2.18 Cr" who then sees a ₹2.6 Cr cost sheet is a complaint.
--
-- NULL by design: carpet_area_sft and bathrooms (the brochure gives only gross
-- built-up per floor and never a bathroom count) and floor_plan_url (per-type
-- plans live inside the brochure PDF, not as separate files).
-- -----------------------------------------------------------------------------
insert into villa_types (project_id, name, plot_area_sqyd, built_up_sft, facing, bedrooms, floors, has_home_theatre, has_maid_room, price_inr, verification_note)
select p.id, v.name, v.plot, v.sft, v.facing, v.beds, 3, true, v.maid,
  (v.sft * p.price_per_sft_inr)::bigint,
  'Base price only, at the ₹7,700/sft pre-launch rate (first 20 customers). Excludes amenities ₹300/sft, corpus ₹5 L, maintenance ₹3.50/sft for 2 years, legal ₹25,000, GST 5%, registration and stamp duty, and any east-facing, corner, north-east-corner or park-facing premium. The official cost sheet gives the villa-wise total.'
from villa_projects p
cross join (values
  ('200 Sq. Yards — East Facing', 200, 2876, 'East', 3, false),
  ('200 Sq. Yards — West Facing', 200, 2836, 'West', 3, false),
  ('267 Sq. Yards — East Facing', 267, 3715, 'East', 4, false),
  ('267 Sq. Yards — West Facing', 267, 3685, 'West', 4, false),
  ('300 Sq. Yards — East Facing', 300, 4286, 'East', 4, true),
  ('300 Sq. Yards — West Facing', 300, 4276, 'West', 4, true)
) as v(name, plot, sft, facing, beds, maid)
where p.slug = 'glentree-serenity'
on conflict (project_id, name) do update set
  built_up_sft = excluded.built_up_sft, bedrooms = excluded.bedrooms,
  has_maid_room = excluded.has_maid_room, price_inr = excluded.price_inr,
  verification_note = excluded.verification_note;


-- -----------------------------------------------------------------------------
-- Assets — the real files in /public.
--
-- The six JPGs show a finished, landscaped community for a project completing
-- in 2029, so they are renderings. is_ai_generated = true makes the agent
-- disclose that if a customer asks whether it is a photograph.
-- `url` is UNIQUE, so `do nothing` makes this idempotent.
-- -----------------------------------------------------------------------------
insert into villa_assets (project_id, kind, title, description, url, mime_type, is_ai_generated, shareable_by_ai)
select p.id, a.kind::villa_asset_kind, a.title, a.descr, a.url, a.mime, a.ai, a.shareable
from villa_projects p
cross join (values
  ('brochure','Glentree Serenity — Full Brochure','Community overview, five themed parks, both clubhouses, all six villa-type spec sheets, full specifications.','/SERENITY%20%20Brochure.pdf','application/pdf',false,true),
  ('brochure','Glentree Serenity — Mini Brochure','Condensed brochure plus the full unit-by-unit area statement (plot area, chargeable area, saleable area, facing).','/SERENITY%20mini%20Brochure.pdf','application/pdf',false,true),
  ('master_plan','Glentree Serenity — Site Layout','Master site plan: plot grid, internal roads, clubhouse location, HMDA and RERA permit numbers.','/Serenity%20Layout.pdf','application/pdf',false,true),
  -- shareable_by_ai = false: this is the internal sales script, not customer
  -- collateral. It stays in the library for the team but the agent must never
  -- send it. This is exactly the admin control the client asked for.
  ('other','Glentree Homes — Sales Presentation','Internal sales presentation. Reference material, not customer-facing collateral.','/Glentree%20Homes%20Presentation.pdf','application/pdf',false,false),
  ('image','Aerial masterplan rendering','Conceptual aerial rendering of the completed community. Not a photograph — the project is under construction.','/Glentree%20Serenity.jpg','image/jpeg',true,true),
  ('image','Villa rendering 2','Conceptual rendering, not a photograph.','/Glentree%20Serenity%20(2).jpg','image/jpeg',true,true),
  ('image','Villa rendering 3','Conceptual rendering, not a photograph.','/Glentree%20Serenity%20(3).jpg','image/jpeg',true,true),
  ('image','Villa rendering 4','Conceptual rendering, not a photograph.','/Glentree%20Serenity%20(4).jpg','image/jpeg',true,true),
  ('image','Villa rendering 5','Conceptual rendering, not a photograph.','/Glentree%20Serenity%20(5).jpg','image/jpeg',true,true),
  ('image','Villa rendering 6','Conceptual rendering, not a photograph.','/Glentree%20Serenity%20(6).jpg','image/jpeg',true,true)
) as a(kind, title, descr, url, mime, ai, shareable)
where p.slug = 'glentree-serenity'
on conflict (url) do nothing;


-- -----------------------------------------------------------------------------
-- FAQs. villa_faqs has no unique constraint, so each is guarded on question.
-- -----------------------------------------------------------------------------
insert into villa_faqs (project_id, question, answer, tags)
select p.id, f.q, f.a, f.tags
from villa_projects p
cross join (values
  -- ---- Pricing -------------------------------------------------------------
  ('What is the price?',
   'The current pre-launch rate is ₹7,700 per sft on saleable area, and it applies to the first 20 customers only. The base villa price is that rate multiplied by the villa''s area. On top of the base there are amenities charges of ₹300 per sft, a ₹5 lakh corpus fund, maintenance at ₹3.50 per sft covering two years, ₹25,000 legal and documentation, and GST at 5%. Registration and stamp duty are at government rates. If your villa is east-facing, a corner, a north-east corner or park/clubhouse facing, a premium applies as well. The sales team issues an official cost sheet with the exact villa-wise total. Prices are subject to change without notice.',
   array['price','rate','pre-launch']),
  ('What does a 3 BHK cost?',
   'The 3 BHK is the 200 sq. yard villa, 2,836–2,876 sft depending on facing. At the ₹7,700 per sft pre-launch rate that is roughly ₹2.18–2.21 Cr as a base price. Amenities, corpus, maintenance, legal, GST, registration and any facing or corner premium are additional. The sales team confirms the exact total on the cost sheet.',
   array['price','3 bhk','200 sqyd']),
  ('What does a 4 BHK cost?',
   'There are two 4 BHK options. The 267 sq. yard villa is 3,685–3,715 sft, roughly ₹2.84–2.86 Cr base at ₹7,700 per sft. The 300 sq. yard villa, which adds a maid room, is 4,276–4,286 sft, roughly ₹3.29–3.30 Cr base. Both figures are base price only — amenities, corpus, maintenance, legal, GST, registration and any facing or corner premium are additional, and the cost sheet gives the exact total.',
   array['price','4 bhk','267 sqyd','300 sqyd']),
  ('What is the payment schedule?',
   'It is construction-linked, in eight stages. 5% is the booking advance. At agreement — or 30 days from booking, whichever is earlier — you reach 20% in total, which includes that initial 5%. After that: 20% on completion of footings, 15% on the 1st floor slab, 15% on the 2nd floor slab, 15% on brickwork and plastering, 10% on flooring, and the final 5% at handing over.',
   array['payment','schedule','booking']),
  ('What is the booking amount?',
   'The booking advance is 5% of the villa price. A further 20% is due at agreement, or 30 days from booking, whichever comes earlier — and that 20% includes the initial amount.',
   array['booking','payment']),
  ('What are the extra charges on top of the villa price?',
   'Amenities charges ₹300 per sft; corpus fund ₹5 lakh; maintenance ₹3.50 per sft covering two years; legal and documentation ₹25,000; and GST at 5%. Registration and stamp duty are separate, at government rates. Location premiums where applicable: east facing ₹7.5 lakh, corner plot ₹7.5 lakh, north-east corner ₹15 lakh, park or clubhouse facing ₹5 lakh. Extra land beyond the standard plot is ₹60,000 per sq. yard.',
   array['charges','premium','gst']),
  ('What about corner villas or premium locations?',
   'Premiums apply by position: east facing ₹7.5 lakh, corner plot ₹7.5 lakh, north-east corner ₹15 lakh, and park or clubhouse facing ₹5 lakh. Where a villa has land beyond the standard plot size, that extra area is charged at ₹60,000 per sq. yard. The cost sheet for the specific villa shows exactly which of these apply.',
   array['pricing','corner unit','facing','premium']),
  ('Is there any offer running?',
   'Yes — the ₹7,700 per sft rate is a pre-launch price limited to the first 20 customers, and it is subject to villa availability.',
   array['offer','promotion','pre-launch']),
  ('What are the monthly maintenance charges?',
   'Maintenance is charged at ₹3.50 per sft and covers the first two years. The ongoing arrangement after that period will be confirmed based on the final maintenance plan and community facilities, and shared before handover.',
   array['maintenance','charges']),

  -- ---- Configuration -------------------------------------------------------
  ('What villa sizes and configurations are available?',
   'Three plot sizes, each available east or west facing. 200 sq. yards is a 3 BHK at 2,836–2,876 sft. 267 sq. yards is a 4 BHK at 3,685–3,715 sft. 300 sq. yards is a 4 BHK with a maid room at 4,276–4,286 sft. All are triplex villas with a home theatre.',
   array['sizes','configuration','bhk']),
  ('What is the difference between east-facing and west-facing villas?',
   'East-facing villas are traditionally preferred by many buyers — the main entrance gets morning sunlight and it is often considered favourable from a Vastu perspective, and an east-facing premium of ₹7.5 lakh applies. West-facing villas can offer equally good planning, ventilation and natural light depending on the layout. The real advantage comes down to the individual villa''s design, road position, landscaping and surrounding open space.',
   array['facing','vastu','east','west']),
  ('How many villas are there?',
   'Glentree Serenity is marketed as a community of 184 premium triplex villas across 18 acres. The final villa numbering and approved area statement are as per the sanctioned project documentation.',
   array['project','scale']),

  -- ---- Legal and approvals -------------------------------------------------
  ('Is the project RERA approved?',
   'Yes. The RERA registration has already been received. Glentree Serenity is registered under Telangana RERA number P02400010707, and you can verify it at rera.telangana.gov.in.',
   array['legal','approvals','rera']),
  ('What is the HMDA permit number?',
   'The permit number is 012013/LO/HMDA/3194/SMD/2024.',
   array['legal','approvals','hmda']),
  ('Is the land title clear and free from disputes?',
   'The project land title and related legal documentation are subject to legal due diligence, and the relevant title and approval documents can be shared with you as part of that process. I''d encourage you to have them reviewed independently — the sales team can provide the full set.',
   array['legal','title','due diligence']),
  ('Are there any litigation cases on the project?',
   'The project is being developed on the basis of the applicable approvals and documentation, and the relevant legal and title documents are available for you to review as part of due diligence. For anything specific on this, the sales team is the right point of contact.',
   array['legal','litigation']),
  ('Are there penalties for delayed handover?',
   'Provisions relating to delayed handover are governed by the terms of the Agreement for Sale and the applicable RERA regulations. The specific clauses will be in the agreement you review before booking.',
   array['legal','possession','delay']),
  ('Can I resell the villa later?',
   'Resale is subject to the terms of the Agreement for Sale, applicable laws, RERA regulations and the required documentation and clearances.',
   array['resale','legal']),
  ('What is the cancellation or refund policy?',
   'Cancellation and refund terms are governed by the booking terms, the Agreement for Sale and applicable RERA regulations. The exact deductions and process are communicated before booking — I''ll have the sales team share the specifics with you.',
   array['cancellation','refund']),

  -- ---- Timeline and site ---------------------------------------------------
  ('When is possession?',
   'The expected possession timeline is June 2029, subject to the terms and conditions of the Agreement for Sale and applicable regulatory provisions.',
   array['possession','timeline']),
  ('When will the model villa be ready?',
   'The model villa is currently under construction and is expected to be ready for customer viewing within about a month.',
   array['model villa','site visit']),
  ('Can I visit the site now?',
   'Yes — site visits are available now, and you can see the location, the development and construction in progress. The model villa and community areas open for viewing as they are completed; the model villa is expected within about a month.',
   array['site visit','model villa']),
  ('When do registrations start?',
   'Villa registrations commence once all applicable statutory and documentation requirements are complete.',
   array['registration','timeline']),
  ('Who manages the community after handover?',
   'The community will be managed through the project''s maintenance and association structure. The detailed arrangement is communicated before handover.',
   array['maintenance','community','handover']),
  ('Are there extra charges for the clubhouse, gym or sports facilities?',
   'Use of the common amenities is governed by the project''s final terms and community policies. Any additional charges that apply will be communicated clearly — nothing is hidden at handover.',
   array['amenities','clubhouse','charges']),
  ('Is there app-based visitor management?',
   'Visitor management and security systems are planned as part of the community management setup. The final app-based features will be confirmed based on the technology implemented at the project.',
   array['security','technology','amenities']),

  -- ---- Financing -----------------------------------------------------------
  ('Is home loan support available?',
   'Yes. The project has home-loan support from major banks and financial institutions including ICICI Bank, HDFC Bank, State Bank of India and Bajaj Housing Finance, among others. Loan eligibility, documentation and approval always rest with the bank. The finance team will guide you to the most suitable option for your situation.',
   array['financing','home loan','apf']),

  -- ---- Location and amenities ----------------------------------------------
  ('How far is the airport?',
   'Rajiv Gandhi International Airport is about a 24-minute drive. Actual travel time varies with traffic.',
   array['location','connectivity']),
  ('What are the clubhouses like?',
   'There are two, totalling 42,345+ sft. Club Serene at 29,479 sft covers leisure and wellness — swimming pool, gymnasium, salon and spa, banquet hall, library, creche, co-working area and three guest suites. Veranda Pavilion at 12,866 sft covers sport — badminton courts, a squash court, indoor games and a multipurpose hall.',
   array['amenities','clubhouse']),
  ('Is it a green building?',
   'The project targets IGBC Gold certification. That is a stated target rather than an awarded rating. Sustainability features include a water treatment plant, a sewage treatment plant with water reused for landscaping, rainwater harvesting, smart IoT water meters, solar power and EV-charging-enabled parking.',
   array['sustainability','igbc']),

  -- ---- Disclosure ----------------------------------------------------------
  ('Are the images real photographs?',
   'No. The images in the brochure, presentation and marketing material represent the proposed and conceptual development — they are renderings, not photographs of a completed project. Genuine site-progress photographs are shared separately, and you are welcome to visit the site to see the actual construction.',
   array['images','disclosure']),
  ('I have seen a different possession date — which is correct?',
   'The project documents state June 2029, subject to terms and conditions, and that is what we quote. Because possession is a commitment, the sales team confirms the current committed date in writing in the Agreement for Sale before you book.',
   array['possession','timeline','discrepancy']),

  -- ---- Company -------------------------------------------------------------
  ('Who is the developer?',
   'The project is developed by Glentree Villas LLP, trading as Glentree Homes, based in Jubilee Hills, Hyderabad.',
   array['developer','company']),
  ('How do I contact the sales team?',
   'I can arrange for the sales team to call you back — just let me know a convenient time. They can also walk you through the cost sheet, the master layout and a site visit.',
   array['contact','sales']),
  ('Do you have other projects?',
   'Yes. Alongside Glentree Serenity, which is the villa project at Nadergul, Glentree Homes has Glentree Onyx and Halcyon Fuji — both apartment projects rather than villas — and has completed the Silverleaf, Green Park and Pharma County plot developments. I can have the sales team share details on any of those.',
   array['projects','portfolio']),
  ('Is Glentree Serenity the same as Glentree Onyx?',
   'No, they are different projects. Glentree Serenity is the premium triplex villa community at Nadergul. Glentree Onyx is a separate high-rise apartment project at RTC X Roads. If you are looking at villas, Serenity is the one.',
   array['projects','disambiguation'])
) as f(q, a, tags)
where p.slug = 'glentree-serenity'
  and not exists (select 1 from villa_faqs x where x.question = f.q);


-- -----------------------------------------------------------------------------
-- Channels and integrations. Everything starts disconnected — the admin
-- control panel is what turns a channel on, and nothing claims to be
-- connected until its credentials actually exist.
-- -----------------------------------------------------------------------------
insert into villa_channel_settings (channel, label) values
  ('whatsapp',        'WhatsApp'),
  ('instagram',       'Instagram'),
  ('youtube',         'YouTube'),
  ('whatsapp_status', 'WhatsApp Status')
on conflict (channel) do nothing;

insert into villa_integrations (provider, label, category) values
  ('whatsapp_cloud', 'WhatsApp Cloud API', 'messaging'),
  ('instagram',      'Instagram',          'messaging'),
  ('meta_ads',       'Meta Ads',           'advertising'),
  ('google_ads',     'Google Ads',         'advertising'),
  ('youtube',        'YouTube',            'messaging'),
  ('gemini',         'Google Gemini',      'analytics'),
  ('anthropic',      'Anthropic Claude',   'analytics'),
  ('groq',           'Groq',               'analytics'),
  ('supabase',       'Supabase',           'crm')
on conflict (provider) do nothing;

-- >>> 003_platform.sql
-- =============================================================================
-- 003 — Conversation platform. ADDITIVE: run this AFTER 001 and 002.
--
-- Adds what a WhatsApp/Instagram business platform needs beyond a single agent:
--   * a lease-based lock so two messages from one customer never run the agent
--     twice in parallel
--   * message templates, broadcasts and a per-recipient send queue
--   * drip sequences with enrollments
--   * interactive flows (button/list menus and forms) and their responses
--   * Instagram as a first-class channel alongside WhatsApp
--
-- Safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Concurrency: lease-based locks.
--
-- Postgres advisory locks are session-scoped, and Supabase pools connections —
-- a lock taken in one PostgREST call is not held in the next. So the lock lives
-- in a table instead, keyed by conversation, with an expiry so a crashed worker
-- cannot wedge a customer's thread forever.
-- -----------------------------------------------------------------------------
create table if not exists villa_locks (
  key         text primary key,
  holder      uuid not null,
  acquired_at timestamptz not null default now(),
  expires_at  timestamptz not null
);
alter table villa_locks enable row level security;
create index if not exists villa_locks_expires_idx on villa_locks (expires_at);

-- Atomic take-or-steal-if-expired. Returns true only to the caller that holds
-- it. `on conflict do update ... where` makes the expiry check part of the same
-- statement, so two racing callers cannot both succeed.
create or replace function villa_acquire_lock(
  p_key text, p_holder uuid, p_ttl_seconds integer default 60
) returns boolean language plpgsql as $$
declare v_holder uuid;
begin
  insert into villa_locks (key, holder, acquired_at, expires_at)
  values (p_key, p_holder, now(), now() + make_interval(secs => p_ttl_seconds))
  on conflict (key) do update
    set holder = excluded.holder, acquired_at = now(), expires_at = excluded.expires_at
    where villa_locks.expires_at < now()
  returning holder into v_holder;
  return v_holder is not distinct from p_holder;
end $$;

create or replace function villa_release_lock(p_key text, p_holder uuid)
returns void language sql as $$
  delete from villa_locks where key = p_key and holder = p_holder;
$$;

-- -----------------------------------------------------------------------------
-- Atomic lead upsert.
--
-- The app previously did select-then-insert, which races: two webhooks for the
-- same new phone number both see "no lead" and both insert, and the unique
-- index turns the loser into a hard error that drops a real customer message.
-- One statement removes the window entirely.
--
-- `p_name` only ever fills a NULL name — a name the customer actually told us
-- must never be overwritten by a WhatsApp profile name.
-- -----------------------------------------------------------------------------
create or replace function villa_upsert_lead(
  p_phone text, p_name text, p_source text, p_campaign text, p_ad_id text,
  p_creative text, p_keyword text, p_landing_page text, p_referrer text,
  p_utm jsonb default '{}'::jsonb
) returns table (lead villa_leads, created boolean) language plpgsql as $$
declare v_lead villa_leads; v_created boolean := false;
begin
  insert into villa_leads (phone, name, source, campaign, ad_id, creative,
                           keyword, landing_page, referrer, utm)
  values (p_phone, p_name, coalesce(p_source,'whatsapp'), p_campaign, p_ad_id,
          p_creative, p_keyword, p_landing_page, p_referrer, coalesce(p_utm,'{}'::jsonb))
  on conflict (phone) do nothing
  returning * into v_lead;

  if found then
    v_created := true;
  else
    update villa_leads set name = coalesce(name, p_name)
    where phone = p_phone returning * into v_lead;
  end if;

  return query select v_lead, v_created;
end $$;

-- Same race on conversations: two messages, no open thread yet, two threads.
-- A partial unique index makes "at most one open conversation per lead and
-- channel" a database rule rather than an application hope.
create unique index if not exists villa_one_open_conversation
  on villa_conversations (lead_id, channel) where status = 'open';

create or replace function villa_upsert_conversation(
  p_lead_id uuid, p_channel text default 'whatsapp'
) returns villa_conversations language plpgsql as $$
declare v_conv villa_conversations;
begin
  -- channel is an enum, so the text parameter needs an explicit cast; without
  -- it Postgres refuses the insert outright rather than coercing.
  insert into villa_conversations (lead_id, channel)
  values (p_lead_id, p_channel::villa_comm_channel)
  on conflict (lead_id, channel) where status = 'open' do nothing
  returning * into v_conv;

  if not found then
    select * into v_conv from villa_conversations
    where lead_id = p_lead_id
      and channel = p_channel::villa_comm_channel
      and status = 'open'
    order by last_message_at desc nulls last limit 1;
  end if;
  return v_conv;
end $$;

-- -----------------------------------------------------------------------------
-- Channels. Instagram DMs run the same agent over a different transport.
-- -----------------------------------------------------------------------------
alter table villa_leads add column if not exists instagram_id text;
alter table villa_leads add column if not exists last_channel  text;

create unique index if not exists villa_leads_instagram_idx
  on villa_leads (instagram_id) where instagram_id is not null;

-- An Instagram lead usually has no phone number — Meta gives an opaque IGSID
-- and the customer may never share a number. phone was `not null`, which made
-- such a lead impossible to store at all. It becomes nullable, and a check
-- takes over the job the not-null was really doing: every lead must be
-- reachable by *something*.
alter table villa_leads alter column phone drop not null;

alter table villa_leads drop constraint if exists villa_leads_has_identity;
alter table villa_leads add constraint villa_leads_has_identity
  check (phone is not null or instagram_id is not null or email is not null);

-- Upsert keyed on the Instagram id, mirroring villa_upsert_lead.
create or replace function villa_upsert_lead_instagram(
  p_instagram_id text, p_name text, p_source text default 'instagram'
) returns table (lead villa_leads, created boolean) language plpgsql as $$
declare v_lead villa_leads; v_created boolean := false;
begin
  insert into villa_leads (instagram_id, name, source, last_channel)
  values (p_instagram_id, p_name, coalesce(p_source,'instagram'), 'instagram')
  on conflict (instagram_id) where instagram_id is not null do nothing
  returning * into v_lead;

  if found then
    v_created := true;
  else
    update villa_leads
       set name = coalesce(name, p_name), last_channel = 'instagram'
     where instagram_id = p_instagram_id
    returning * into v_lead;
  end if;

  return query select v_lead, v_created;
end $$;

-- -----------------------------------------------------------------------------
-- Templates. Outside the 24-hour service window Meta rejects free-form text,
-- so re-engagement must go through a template Meta has already approved.
-- `status` mirrors Meta's own review state — we never invent it.
-- -----------------------------------------------------------------------------
do $$ begin create type villa_template_status as enum
  ('draft','pending','approved','rejected','paused','disabled');
exception when duplicate_object then null; end $$;

do $$ begin create type villa_template_category as enum
  ('marketing','utility','authentication');
exception when duplicate_object then null; end $$;

create table if not exists villa_templates (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  language      text not null default 'en',
  category      villa_template_category not null default 'marketing',
  status        villa_template_status not null default 'draft',
  -- Meta's own id, once submitted. NULL means it exists only here.
  meta_id       text,
  header_kind   text check (header_kind in ('none','text','image','video','document')) default 'none',
  header_text   text,
  header_media_url text,
  body          text not null,
  footer        text,
  -- [{type:'quick_reply'|'url'|'phone', text:..., url:..., phone:...}]
  buttons       jsonb not null default '[]'::jsonb,
  -- Number of {{n}} placeholders in body, so a broadcast can validate its
  -- variable count before Meta rejects the whole send.
  variables     integer not null default 0,
  rejection_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (name, language)
);
alter table villa_templates enable row level security;
drop trigger if exists villa_templates_touch on villa_templates;
create trigger villa_templates_touch before update on villa_templates
  for each row execute function villa_touch_updated_at();

-- -----------------------------------------------------------------------------
-- Broadcasts. A broadcast fans out into one villa_broadcast_recipients row per
-- lead, each independently retryable — a single bad number must not stall or
-- silently truncate a 5,000-recipient send.
-- -----------------------------------------------------------------------------
do $$ begin create type villa_broadcast_status as enum
  ('draft','scheduled','sending','paused','completed','failed','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin create type villa_delivery_status as enum
  ('queued','sent','delivered','read','failed','skipped');
exception when duplicate_object then null; end $$;

create table if not exists villa_broadcasts (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  channel       villa_comm_channel not null default 'whatsapp',
  template_id   uuid references villa_templates(id) on delete restrict,
  status        villa_broadcast_status not null default 'draft',
  -- Saved lead filter, e.g. {"temperature":["hot"],"stage":["qualified"]}
  audience      jsonb not null default '{}'::jsonb,
  -- Positional {{1}}..{{n}} values; supports @name style lead-field tokens.
  variables     jsonb not null default '[]'::jsonb,
  scheduled_for timestamptz,
  started_at    timestamptz,
  completed_at  timestamptz,
  total         integer not null default 0,
  sent          integer not null default 0,
  delivered     integer not null default 0,
  read          integer not null default 0,
  failed        integer not null default 0,
  created_by    uuid references villa_team_members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table villa_broadcasts enable row level security;
drop trigger if exists villa_broadcasts_touch on villa_broadcasts;
create trigger villa_broadcasts_touch before update on villa_broadcasts
  for each row execute function villa_touch_updated_at();

create table if not exists villa_broadcast_recipients (
  id            uuid primary key default gen_random_uuid(),
  broadcast_id  uuid not null references villa_broadcasts(id) on delete cascade,
  lead_id       uuid not null references villa_leads(id) on delete cascade,
  phone         text not null,
  status        villa_delivery_status not null default 'queued',
  wa_message_id text,
  error         text,
  attempts      integer not null default 0,
  sent_at       timestamptz,
  delivered_at  timestamptz,
  read_at       timestamptz,
  unique (broadcast_id, lead_id)
);
alter table villa_broadcast_recipients enable row level security;
create index if not exists villa_bcast_rcpt_pending_idx
  on villa_broadcast_recipients (broadcast_id, status);
create index if not exists villa_bcast_rcpt_wamid_idx
  on villa_broadcast_recipients (wa_message_id) where wa_message_id is not null;

-- Claims a batch and marks it in-flight in one statement, so two workers
-- running at once cannot both grab the same recipient. skip locked is what
-- makes this safe under concurrency rather than merely unlikely to collide.
create or replace function villa_claim_broadcast_batch(
  p_broadcast_id uuid, p_limit integer default 50
) returns setof villa_broadcast_recipients language sql as $$
  update villa_broadcast_recipients r
  set status = 'sent', attempts = r.attempts + 1
  where r.id in (
    select id from villa_broadcast_recipients
    where broadcast_id = p_broadcast_id and status = 'queued'
    order by id limit p_limit for update skip locked
  )
  returning r.*;
$$;

-- -----------------------------------------------------------------------------
-- Drip sequences. Steps fire relative to enrollment, so "day 3" means three
-- days after this lead joined, not a fixed calendar date.
-- -----------------------------------------------------------------------------
create table if not exists villa_sequences (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  channel     villa_comm_channel not null default 'whatsapp',
  active      boolean not null default false,
  -- Lead filter that auto-enrolls, e.g. {"stage":["new"]}. Empty = manual only.
  entry       jsonb not null default '{}'::jsonb,
  -- Stop the drip the moment the lead does what it was pushing for.
  exit_on     text[] not null default array['booked','lost']::text[],
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table villa_sequences enable row level security;
drop trigger if exists villa_sequences_touch on villa_sequences;
create trigger villa_sequences_touch before update on villa_sequences
  for each row execute function villa_touch_updated_at();

create table if not exists villa_sequence_steps (
  id           uuid primary key default gen_random_uuid(),
  sequence_id  uuid not null references villa_sequences(id) on delete cascade,
  position     integer not null,
  delay_hours  integer not null default 24,
  template_id  uuid references villa_templates(id) on delete set null,
  -- Used when the lead is still inside the 24h window (no template needed).
  body         text,
  asset_id     uuid references villa_assets(id) on delete set null,
  unique (sequence_id, position)
);
alter table villa_sequence_steps enable row level security;

do $$ begin create type villa_enrollment_status as enum
  ('active','completed','exited','failed');
exception when duplicate_object then null; end $$;

create table if not exists villa_sequence_enrollments (
  id            uuid primary key default gen_random_uuid(),
  sequence_id   uuid not null references villa_sequences(id) on delete cascade,
  lead_id       uuid not null references villa_leads(id) on delete cascade,
  status        villa_enrollment_status not null default 'active',
  current_step  integer not null default 0,
  next_run_at   timestamptz not null default now(),
  enrolled_at   timestamptz not null default now(),
  completed_at  timestamptz,
  exit_reason   text,
  unique (sequence_id, lead_id)
);
alter table villa_sequence_enrollments enable row level security;
create index if not exists villa_seq_enroll_due_idx
  on villa_sequence_enrollments (next_run_at) where status = 'active';

-- -----------------------------------------------------------------------------
-- Interactive flows: button menus, list pickers and multi-question forms.
-- Answers land in villa_flow_responses and can map onto lead columns.
-- -----------------------------------------------------------------------------
do $$ begin create type villa_flow_kind as enum ('menu','form','qualifier');
exception when duplicate_object then null; end $$;

create table if not exists villa_flows (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  kind        villa_flow_kind not null default 'menu',
  active      boolean not null default false,
  -- Keywords that open this flow, matched case-insensitively.
  triggers    text[] not null default '{}',
  -- [{id, prompt, type:'buttons'|'list'|'text'|'number', options:[...],
  --   maps_to:'budget_max_inr', next:'step-id'}]
  steps       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table villa_flows enable row level security;
drop trigger if exists villa_flows_touch on villa_flows;
create trigger villa_flows_touch before update on villa_flows
  for each row execute function villa_touch_updated_at();

create table if not exists villa_flow_responses (
  id            uuid primary key default gen_random_uuid(),
  flow_id       uuid not null references villa_flows(id) on delete cascade,
  lead_id       uuid not null references villa_leads(id) on delete cascade,
  step_id       text not null,
  answer        text,
  answered_at   timestamptz not null default now()
);
alter table villa_flow_responses enable row level security;
create index if not exists villa_flow_resp_lead_idx on villa_flow_responses (lead_id);

-- Where a lead currently sits in a flow. One active flow per lead at a time —
-- two half-finished questionnaires in one thread is worse than none.
create table if not exists villa_flow_sessions (
  lead_id       uuid primary key references villa_leads(id) on delete cascade,
  flow_id       uuid not null references villa_flows(id) on delete cascade,
  step_id       text not null,
  started_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table villa_flow_sessions enable row level security;

-- -----------------------------------------------------------------------------
-- Delivery receipts. Meta reports sent/delivered/read/failed against the
-- message id, for agent replies and broadcasts alike.
-- -----------------------------------------------------------------------------
alter table villa_messages add column if not exists delivery_status villa_delivery_status;
alter table villa_messages add column if not exists delivered_at timestamptz;
alter table villa_messages add column if not exists read_at timestamptz;
alter table villa_messages add column if not exists error text;

-- -----------------------------------------------------------------------------
-- Reporting
-- -----------------------------------------------------------------------------
create or replace view villa_broadcast_performance as
select b.id, b.name, b.status, b.channel, b.created_at, b.total,
       count(*) filter (where r.status in ('sent','delivered','read')) as sent,
       count(*) filter (where r.status in ('delivered','read'))        as delivered,
       count(*) filter (where r.status = 'read')                       as read,
       count(*) filter (where r.status = 'failed')                     as failed,
       round(100.0 * count(*) filter (where r.status = 'read')
             / nullif(count(*) filter (where r.status in ('delivered','read')), 0), 1) as read_rate
from villa_broadcasts b
left join villa_broadcast_recipients r on r.broadcast_id = b.id
group by b.id;

-- Same rule as every other view in this database: evaluate as the caller so
-- the base tables' RLS applies, and keep anon off it entirely.
alter view villa_broadcast_performance set (security_invoker = on);

revoke all on
  villa_locks, villa_templates, villa_broadcasts, villa_broadcast_recipients,
  villa_sequences, villa_sequence_steps, villa_sequence_enrollments,
  villa_flows, villa_flow_responses, villa_flow_sessions,
  villa_broadcast_performance
from anon, authenticated;

-- >>> 004_auth_rbac.sql
-- =============================================================================
-- 004 — SUPABASE AUTH + ROLE-BASED ACCESS CONTROL
--
-- Replaces the single shared DASHBOARD_PASSWORD with per-user identity, so the
-- application can finally answer "who is asking?" — which every role-specific
-- dashboard, every permission check and every audit row depends on.
--
-- Design decisions worth stating, because they are not obvious:
--
--  1. villa_team_members is REUSED, not replaced. It already carries name,
--     email, role, department and is_active. This migration adds one column
--     (auth_user_id) to link a row to a Supabase Auth user. No second users
--     table is created.
--
--  2. villa_user_role is EXTENDED, not redefined. Existing rows hold values
--     like 'property_consultant'; dropping and recreating the type would break
--     them. New values are appended.
--
--  3. Permissions are DATA, not code. villa_role_permissions is keyed by a TEXT
--     role rather than the enum, so adding a role later is an INSERT, not a
--     schema migration. The trade-off — a typo is not caught by the type system
--     — is accepted deliberately in exchange for configurability.
--
--  4. The app currently reaches Postgres through the service_role key, which
--     bypasses RLS entirely. The policies below therefore do nothing until the
--     request-scoped (anon-key + user JWT) client is used. That client is added
--     in src/lib/auth/. Both paths coexist during the migration, which is why
--     these policies are additive and break nothing on the way in.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Roles
--
-- This repository contains TWO conflicting definitions of villa_user_role:
--
--   supabase/legacy/0009_business_os.sql
--     owner, admin, manager, sales_manager, sales_agent,
--     marketing_manager, marketing_agent, viewer
--   supabase/migrations/001_schema.sql
--     super_admin, sales_director, sales_manager, property_consultant,
--     marketing_manager, marketing_agent, viewer
--
-- Both are guarded by `exception when duplicate_object then null`, so whichever
-- ran first on a given database won. Which one is live cannot be determined
-- from the repository alone, and src/lib/team.ts targets the legacy set.
--
-- Two consequences, both handled below:
--   * each ADD VALUE gets its OWN exception handler. Grouped in one block, a
--     single failure would silently skip every value after it.
--   * the permission matrix in section 4 seeds BOTH vocabularies. A role with
--     no rows there has no permissions, so missing one would lock out every
--     existing user of that role — the failure mode is total, not partial.
--
-- ALTER TYPE ... ADD VALUE cannot be *used* in the same transaction that adds
-- it, so nothing below writes these literals into an enum-typed column. The
-- permission matrix is keyed by text for exactly this reason.
-- -----------------------------------------------------------------------------
do $$ begin alter type villa_user_role add value if not exists 'admin';        exception when others then null; end $$;
do $$ begin alter type villa_user_role add value if not exists 'front_desk';   exception when others then null; end $$;
do $$ begin alter type villa_user_role add value if not exists 'loan_officer'; exception when others then null; end $$;
do $$ begin alter type villa_user_role add value if not exists 'construction'; exception when others then null; end $$;
do $$ begin alter type villa_user_role add value if not exists 'auditor';      exception when others then null; end $$;


-- -----------------------------------------------------------------------------
-- 2. Link team members to Supabase Auth
-- -----------------------------------------------------------------------------
alter table villa_team_members
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

alter table villa_team_members
  add column if not exists last_login_at timestamptz;

-- Partial index: the lookup on every authenticated request is
-- "auth user -> member", and only linked rows can ever match.
create index if not exists villa_team_members_auth_user_idx
  on villa_team_members (auth_user_id)
  where auth_user_id is not null;

-- Email is how an admin-created Supabase user is matched to a pre-existing
-- team member, so two rows differing only by case would create two identities
-- for one person.
--
-- Attempted as a UNIQUE index and downgraded to a plain one if existing data
-- already contains such a pair. Failing the whole migration over it would block
-- access control entirely; the application matches case-insensitively either
-- way, so the index is an integrity guard rather than a correctness dependency.
-- The NOTICE names the rows to clean up.
do $$
begin
  create unique index if not exists villa_team_members_email_lower_idx
    on villa_team_members (lower(email)) where email is not null;
exception when unique_violation or duplicate_table then
  raise notice
    'villa_team_members contains emails differing only by case; created a non-unique index instead. Resolve the duplicates, then: create unique index concurrently villa_team_members_email_lower_idx on villa_team_members (lower(email)) where email is not null;';
  create index if not exists villa_team_members_email_lower_idx
    on villa_team_members (lower(email)) where email is not null;
end $$;

comment on column villa_team_members.auth_user_id is
  'Supabase Auth user. NULL means the member exists operationally but cannot sign in yet.';


-- -----------------------------------------------------------------------------
-- 3. Permission catalogue
--
-- Coarse capabilities, not per-row rules. Row scoping (a salesperson sees only
-- their own leads) is handled by the RLS policies further down; this table
-- answers "may this role open this area at all".
-- -----------------------------------------------------------------------------
create table if not exists villa_permissions (
  key         text primary key,
  label       text not null,
  description text not null default '',
  category    text not null default 'general',
  created_at  timestamptz not null default now()
);

insert into villa_permissions (key, label, description, category) values
  ('leads:read',          'View leads',              'See lead and inquiry records',                       'sales'),
  ('leads:write',         'Manage leads',            'Create and update leads, notes, stages',             'sales'),
  ('leads:read_all',      'View all leads',          'See leads owned by other people',                    'sales'),
  ('leads:assign',        'Assign leads',            'Route or reassign leads between people',             'sales'),
  ('contacts:read',       'View contacts',           'See customer contact details',                       'sales'),
  ('contacts:write',      'Manage contacts',         'Create and edit customer records',                   'sales'),
  ('walkins:write',       'Record walk-ins',         'Register visitors and check-in/check-out',           'front_desk'),
  ('conversations:read',  'View conversations',      'Read WhatsApp and message history',                  'sales'),
  ('conversations:write', 'Reply to customers',      'Send messages and take over from the assistant',     'sales'),
  ('tasks:read',          'View tasks',              'See assigned tasks and follow-ups',                  'general'),
  ('tasks:write',         'Manage tasks',            'Create, complete and reassign tasks',                'general'),
  ('pricing:read',        'View pricing',            'See quotations and price components',                'sales'),
  ('pricing:write',       'Change pricing',          'Edit price components and produce quotations',       'sales'),
  ('loan:read',           'View loan cases',         'See loan case status and progress',                  'loan'),
  ('loan:write',          'Manage loan cases',       'Change case state, checklists and ownership',        'loan'),
  ('documents:read',      'View documents',          'See customer-submitted documents',                   'loan'),
  ('documents:download',  'Download documents',      'Retrieve document files',                            'loan'),
  ('documents:review',    'Review documents',        'Accept or reject submitted documents',               'loan'),
  ('marketing:read',      'View marketing',          'See content, campaigns and publishing history',       'marketing'),
  ('marketing:write',     'Manage marketing',        'Create content and publish to connected channels',   'marketing'),
  ('integrations:write',  'Manage integrations',     'Connect and disconnect external accounts',           'marketing'),
  ('construction:read',   'View construction',       'See site updates and progress media',                'construction'),
  ('construction:write',  'Record construction',     'Check in/out and post daily site updates',           'construction'),
  ('analytics:read',      'View analytics',          'See operational dashboards',                         'admin'),
  ('analytics:financial', 'View financials',         'See revenue, profit, cost and margin figures',       'admin'),
  ('team:read',           'View team',               'See the list of users and their roles',              'admin'),
  ('team:write',          'Manage team',             'Create users, assign roles, enable and disable',     'admin'),
  ('audit:read',          'View audit log',          'Inspect the immutable record of actions',            'admin'),
  ('settings:write',      'Change settings',         'Edit workflow and organisation configuration',       'admin')
on conflict (key) do update
  set label = excluded.label,
      description = excluded.description,
      category = excluded.category;


-- -----------------------------------------------------------------------------
-- 4. Role -> permission matrix (configuration, editable at runtime)
-- -----------------------------------------------------------------------------
create table if not exists villa_role_permissions (
  role           text not null,
  permission_key text not null references villa_permissions(key) on delete cascade,
  allowed        boolean not null default true,
  updated_at     timestamptz not null default now(),
  primary key (role, permission_key)
);

comment on table villa_role_permissions is
  'Role capabilities as data. Adding a role is an INSERT here plus an enum value, not a code change.';

-- Seeded defaults. Every grant below is a decision:
--   * front_desk gets walk-ins and contact lookup but NOT financial analytics —
--     reception must be able to register a visitor without seeing margin.
--   * sales roles get pricing and loan:read (so they can answer "where is my
--     application?") but NOT documents:* — a customer's bank statements are the
--     loan department's records, not the sales team's.
--   * auditor is read-only everywhere, including audit, and holds no :write.
--   * construction is scoped to site reporting only.
insert into villa_role_permissions (role, permission_key) values
  -- Admin / super_admin: everything.
  ('admin','leads:read'),('admin','leads:write'),('admin','leads:read_all'),('admin','leads:assign'),
  ('admin','contacts:read'),('admin','contacts:write'),('admin','walkins:write'),
  ('admin','conversations:read'),('admin','conversations:write'),
  ('admin','tasks:read'),('admin','tasks:write'),
  ('admin','pricing:read'),('admin','pricing:write'),
  ('admin','loan:read'),('admin','loan:write'),
  ('admin','documents:read'),('admin','documents:download'),('admin','documents:review'),
  ('admin','marketing:read'),('admin','marketing:write'),('admin','integrations:write'),
  ('admin','construction:read'),('admin','construction:write'),
  ('admin','analytics:read'),('admin','analytics:financial'),
  ('admin','team:read'),('admin','team:write'),('admin','audit:read'),('admin','settings:write'),

  ('super_admin','leads:read'),('super_admin','leads:write'),('super_admin','leads:read_all'),('super_admin','leads:assign'),
  ('super_admin','contacts:read'),('super_admin','contacts:write'),('super_admin','walkins:write'),
  ('super_admin','conversations:read'),('super_admin','conversations:write'),
  ('super_admin','tasks:read'),('super_admin','tasks:write'),
  ('super_admin','pricing:read'),('super_admin','pricing:write'),
  ('super_admin','loan:read'),('super_admin','loan:write'),
  ('super_admin','documents:read'),('super_admin','documents:download'),('super_admin','documents:review'),
  ('super_admin','marketing:read'),('super_admin','marketing:write'),('super_admin','integrations:write'),
  ('super_admin','construction:read'),('super_admin','construction:write'),
  ('super_admin','analytics:read'),('super_admin','analytics:financial'),
  ('super_admin','team:read'),('super_admin','team:write'),('super_admin','audit:read'),('super_admin','settings:write'),

  -- Front desk: register and route visitors. No financials, no loan documents.
  ('front_desk','leads:read'),('front_desk','leads:write'),('front_desk','leads:assign'),
  ('front_desk','contacts:read'),('front_desk','contacts:write'),('front_desk','walkins:write'),
  ('front_desk','tasks:read'),('front_desk','conversations:read'),

  -- Sales roles: own pipeline, pricing, and loan *status* only.
  ('property_consultant','leads:read'),('property_consultant','leads:write'),
  ('property_consultant','contacts:read'),('property_consultant','contacts:write'),
  ('property_consultant','conversations:read'),('property_consultant','conversations:write'),
  ('property_consultant','tasks:read'),('property_consultant','tasks:write'),
  ('property_consultant','pricing:read'),('property_consultant','loan:read'),
  ('property_consultant','construction:read'),

  ('sales_manager','leads:read'),('sales_manager','leads:write'),('sales_manager','leads:read_all'),('sales_manager','leads:assign'),
  ('sales_manager','contacts:read'),('sales_manager','contacts:write'),
  ('sales_manager','conversations:read'),('sales_manager','conversations:write'),
  ('sales_manager','tasks:read'),('sales_manager','tasks:write'),
  ('sales_manager','pricing:read'),('sales_manager','pricing:write'),
  ('sales_manager','loan:read'),('sales_manager','construction:read'),('sales_manager','analytics:read'),

  ('sales_director','leads:read'),('sales_director','leads:write'),('sales_director','leads:read_all'),('sales_director','leads:assign'),
  ('sales_director','contacts:read'),('sales_director','contacts:write'),
  ('sales_director','conversations:read'),('sales_director','conversations:write'),
  ('sales_director','tasks:read'),('sales_director','tasks:write'),
  ('sales_director','pricing:read'),('sales_director','pricing:write'),
  ('sales_director','loan:read'),('sales_director','construction:read'),
  ('sales_director','analytics:read'),('sales_director','analytics:financial'),

  -- Marketing: content and channels. No customer financial data.
  ('marketing_agent','marketing:read'),('marketing_agent','marketing:write'),
  ('marketing_agent','construction:read'),('marketing_agent','tasks:read'),
  ('marketing_manager','marketing:read'),('marketing_manager','marketing:write'),
  ('marketing_manager','integrations:write'),('marketing_manager','construction:read'),
  ('marketing_manager','tasks:read'),('marketing_manager','tasks:write'),('marketing_manager','analytics:read'),

  -- Loan officer: cases and documents. Sales context read-only.
  ('loan_officer','loan:read'),('loan_officer','loan:write'),
  ('loan_officer','documents:read'),('loan_officer','documents:download'),('loan_officer','documents:review'),
  ('loan_officer','leads:read'),('loan_officer','contacts:read'),
  ('loan_officer','conversations:read'),('loan_officer','conversations:write'),
  ('loan_officer','tasks:read'),('loan_officer','tasks:write'),

  -- Construction: site reporting only.
  ('construction','construction:read'),('construction','construction:write'),('construction','tasks:read'),

  -- Auditor: read-only, including the audit log. Deliberately no :write anywhere.
  ('auditor','leads:read'),('auditor','leads:read_all'),('auditor','contacts:read'),
  ('auditor','conversations:read'),('auditor','tasks:read'),('auditor','loan:read'),
  ('auditor','documents:read'),('auditor','marketing:read'),('auditor','construction:read'),
  ('auditor','analytics:read'),('auditor','team:read'),('auditor','audit:read'),

  -- Viewer: the least-privileged existing role.
  ('viewer','leads:read'),('viewer','contacts:read'),('viewer','tasks:read'),

  -- ---------------------------------------------------------------------------
  -- Legacy vocabulary (supabase/legacy/0009_business_os.sql, still targeted by
  -- src/lib/team.ts). Seeded so an existing deployment does not wake up with
  -- every user holding zero permissions.
  -- ---------------------------------------------------------------------------
  ('owner','leads:read'),('owner','leads:write'),('owner','leads:read_all'),('owner','leads:assign'),
  ('owner','contacts:read'),('owner','contacts:write'),('owner','walkins:write'),
  ('owner','conversations:read'),('owner','conversations:write'),
  ('owner','tasks:read'),('owner','tasks:write'),
  ('owner','pricing:read'),('owner','pricing:write'),
  ('owner','loan:read'),('owner','loan:write'),
  ('owner','documents:read'),('owner','documents:download'),('owner','documents:review'),
  ('owner','marketing:read'),('owner','marketing:write'),('owner','integrations:write'),
  ('owner','construction:read'),('owner','construction:write'),
  ('owner','analytics:read'),('owner','analytics:financial'),
  ('owner','team:read'),('owner','team:write'),('owner','audit:read'),('owner','settings:write'),

  -- 'manager' is an operations lead: broad visibility, no financial totals and
  -- no loan documents unless an admin grants them explicitly.
  ('manager','leads:read'),('manager','leads:write'),('manager','leads:read_all'),('manager','leads:assign'),
  ('manager','contacts:read'),('manager','contacts:write'),('manager','walkins:write'),
  ('manager','conversations:read'),('manager','conversations:write'),
  ('manager','tasks:read'),('manager','tasks:write'),
  ('manager','pricing:read'),('manager','loan:read'),
  ('manager','marketing:read'),('manager','construction:read'),
  ('manager','analytics:read'),('manager','team:read'),

  -- 'sales_agent' is the legacy equivalent of property_consultant.
  ('sales_agent','leads:read'),('sales_agent','leads:write'),
  ('sales_agent','contacts:read'),('sales_agent','contacts:write'),
  ('sales_agent','conversations:read'),('sales_agent','conversations:write'),
  ('sales_agent','tasks:read'),('sales_agent','tasks:write'),
  ('sales_agent','pricing:read'),('sales_agent','loan:read'),('sales_agent','construction:read')
on conflict (role, permission_key) do nothing;


-- -----------------------------------------------------------------------------
-- 5. Audit log — append-only
--
-- Distinct from villa_activities, which is the customer-facing timeline. This
-- table records who did what to the system: role changes, document decisions,
-- price edits, sign-ins. It is never updated or deleted.
-- -----------------------------------------------------------------------------
create table if not exists villa_audit_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references villa_team_members(id) on delete set null,
  actor_email text,
  actor_type  text not null default 'human' check (actor_type in ('human','ai','system','customer')),
  action      text not null,
  entity      text not null,
  entity_id   text,
  metadata    jsonb not null default '{}'::jsonb,
  ip          text,
  created_at  timestamptz not null default now()
);

create index if not exists villa_audit_log_entity_idx on villa_audit_log (entity, entity_id, created_at desc);
create index if not exists villa_audit_log_actor_idx  on villa_audit_log (actor_id, created_at desc);
create index if not exists villa_audit_log_action_idx on villa_audit_log (action, created_at desc);

-- Enforced at the database, not by convention: an audit trail that the
-- application can rewrite is not evidence of anything.
create or replace function villa_audit_immutable() returns trigger
  language plpgsql as $$
begin
  raise exception 'villa_audit_log is append-only';
end $$;

drop trigger if exists villa_audit_log_no_change on villa_audit_log;
create trigger villa_audit_log_no_change
  before update or delete on villa_audit_log
  for each row execute function villa_audit_immutable();


-- -----------------------------------------------------------------------------
-- 6. Helper functions used by every RLS policy
--
-- SECURITY DEFINER so a policy can read villa_team_members without that read
-- itself being subject to a policy — otherwise the lookup recurses. search_path
-- is pinned to stop a caller shadowing the tables with their own.
-- -----------------------------------------------------------------------------
create or replace function villa_member_id() returns uuid
  language sql stable security definer set search_path = public as $$
    select id from villa_team_members
    where auth_user_id = auth.uid() and is_active
    limit 1
  $$;

create or replace function villa_member_role() returns text
  language sql stable security definer set search_path = public as $$
    select role::text from villa_team_members
    where auth_user_id = auth.uid() and is_active
    limit 1
  $$;

create or replace function villa_can(permission text) returns boolean
  language sql stable security definer set search_path = public as $$
    select exists (
      select 1
      from villa_team_members m
      join villa_role_permissions rp on rp.role = m.role::text
      where m.auth_user_id = auth.uid()
        and m.is_active
        and rp.permission_key = permission
        and rp.allowed
    )
  $$;

comment on function villa_can(text) is
  'Server-side permission check. The single source of truth for both RLS policies and API guards.';


-- -----------------------------------------------------------------------------
-- 7. RLS
--
-- These are additive. The existing service_role client bypasses RLS, so nothing
-- currently working changes; they take effect for the request-scoped client
-- introduced alongside this migration.
-- -----------------------------------------------------------------------------
alter table villa_permissions      enable row level security;
alter table villa_role_permissions enable row level security;
alter table villa_audit_log        enable row level security;

-- A signed-in user may read their own row, and anyone with team:read may read
-- the roster. Nobody edits the roster through this client — user management
-- goes through a service_role endpoint that checks team:write first, because
-- creating a Supabase Auth user requires the admin API anyway.
drop policy if exists villa_team_members_self_read on villa_team_members;
create policy villa_team_members_self_read on villa_team_members
  for select using (auth_user_id = auth.uid() or villa_can('team:read'));

drop policy if exists villa_permissions_read on villa_permissions;
create policy villa_permissions_read on villa_permissions
  for select using (auth.uid() is not null);

drop policy if exists villa_role_permissions_read on villa_role_permissions;
create policy villa_role_permissions_read on villa_role_permissions
  for select using (auth.uid() is not null);

drop policy if exists villa_audit_read on villa_audit_log;
create policy villa_audit_read on villa_audit_log
  for select using (villa_can('audit:read'));

-- Leads: owners see their own; leads:read_all lifts that to the whole pipeline.
-- villa_leads.assigned_to is the existing ownership column.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'villa_leads' and column_name = 'assigned_to') then
    execute 'alter table villa_leads enable row level security';
    execute 'drop policy if exists villa_leads_scoped_read on villa_leads';
    execute $p$
      create policy villa_leads_scoped_read on villa_leads
        for select using (
          villa_can('leads:read_all')
          or (villa_can('leads:read') and assigned_to = villa_member_id())
        )
    $p$;
    execute 'drop policy if exists villa_leads_scoped_write on villa_leads';
    execute $p$
      create policy villa_leads_scoped_write on villa_leads
        for update using (
          villa_can('leads:assign')
          or (villa_can('leads:write') and assigned_to = villa_member_id())
        )
    $p$;
  end if;
end $$;
commit;
