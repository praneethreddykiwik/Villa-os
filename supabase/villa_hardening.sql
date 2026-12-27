-- =============================================================================
-- VILLA HARDENING — closes the gaps found by the December 2026 security test.
--
-- Run once in the SQL editor, after villa_complete.sql. Safe to run again.
-- It only tightens rules and adds checks. It changes no customer data.
-- =============================================================================

begin;

-- 1. Chat attachments followed "same company", so any member of staff could open
--    or delete a photo from somebody else's private chat. They now follow the
--    message they belong to, or the person who uploaded them. Nothing in the app
--    deletes one, so nobody can.
drop policy if exists message_media_delete on storage.objects;
drop policy if exists message_media_read on storage.objects;
create policy message_media_read on storage.objects for select
  using (
    bucket_id = 'message-media'
    and public.app_active()
    and (storage.foldername(name))[1] = public.app_org()::text
    and (
      owner = auth.uid()
      -- The messages table's own rules apply inside this lookup.
      or exists (
        select 1 from public.messages m
        where m.deleted_at is null and strpos(m.body, storage.objects.name) > 0
      )
    )
  );

-- 2. The audit log is written by the server only. Staff could add entries to it,
--    with any date and no name attached.
drop policy if exists audit_insert on public.audit_logs;
revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated;

-- 3. Notifications likewise: any member of staff could raise a "critical" one to
--    anybody. They may still read their own and mark them read.
drop policy if exists notifications_own on public.notifications;
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select
  using (org_id = public.app_org() and (recipient_id = auth.uid()
         or recipient_role in (select role_id from public.user_roles where profile_id = auth.uid())));
drop policy if exists notifications_mark on public.notifications;
create policy notifications_mark on public.notifications for update
  using (org_id = public.app_org() and recipient_id = auth.uid())
  with check (org_id = public.app_org() and recipient_id = auth.uid());
revoke insert, update, delete, truncate on public.notifications from anon, authenticated;
grant update (read) on public.notifications to authenticated;

-- 4. Records about a customer were visible to roles that cannot see the customer.
--    The customers table's own rules apply inside each lookup.
do $$
declare t text;
begin
  foreach t in array array['conversations','conversation_messages','sentiment_events','followups','workflow_tasks'] loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t and column_name = 'customer_id') then
      execute format('drop policy if exists %I on public.%I', t || '_customer_visible', t);
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated '
        'using (customer_id is null or exists (select 1 from public.customers c where c.id = customer_id)) '
        'with check (customer_id is null or exists (select 1 from public.customers c where c.id = customer_id))',
        t || '_customer_visible', t);
    end if;
  end loop;
end $$;

-- 5. Reading the loan document list also allowed deleting from it.
drop policy if exists requirements_rw on public.document_requirements;
drop policy if exists requirements_read on public.document_requirements;
create policy requirements_read on public.document_requirements for select
  using (org_id = public.app_org() and public.app_has('loans.read'));
drop policy if exists requirements_write on public.document_requirements;
create policy requirements_write on public.document_requirements for all
  using (org_id = public.app_org() and public.app_has('loans.write'))
  with check (org_id = public.app_org() and public.app_has('loans.write'));

-- 6. A sent message could be redirected to someone else or given another date.
--    The writer may change the words or delete it, and deleting removes the words.
revoke update, delete, truncate on public.messages from anon, authenticated;
grant update (body, edited_at, deleted_at) on public.messages to authenticated;
create or replace function public.message_delete_blanks() returns trigger
  language plpgsql set search_path = public as $$ begin
    if new.deleted_at is not null then new.body := ''; end if;
    return new;
  end $$;
drop trigger if exists message_delete_blanks on public.messages;
create trigger message_delete_blanks before update on public.messages
  for each row execute function public.message_delete_blanks();

-- 7. The audit log refused every change, including the one the database makes
--    itself when a person is removed, so removing them failed. Clearing the link
--    to a removed person is now the only change it accepts.
create or replace function public.audit_append_only() returns trigger
  language plpgsql set search_path = public as $$ begin
    if tg_op = 'UPDATE'
       and (to_jsonb(new) - 'actor_id' - 'customer_id') = (to_jsonb(old) - 'actor_id' - 'customer_id')
       and (new.actor_id is null or new.actor_id = old.actor_id)
       and (new.customer_id is null or new.customer_id = old.customer_id)
    then return new; end if;
    raise exception 'audit_logs is append-only';
  end $$;

-- 8. One villa, one live booking; and no negative money. "not valid" means rows
--    already there are left alone and every new or changed row is checked.
do $$ begin
  if exists (select 1 from public.villa_bookings
             where unit_id is not null and status::text <> 'cancelled' group by unit_id having count(*) > 1) then
    raise warning 'Some villas already have two live bookings. Settle those, then run this file again.';
  else
    create unique index if not exists villa_bookings_one_live_per_unit
      on public.villa_bookings (unit_id) where unit_id is not null and status <> 'cancelled';
  end if;
end $$;
alter table public.villa_bookings drop constraint if exists villa_bookings_money_check;
alter table public.villa_bookings add constraint villa_bookings_money_check
  check (value_inr >= 0 and token_amount_inr >= 0 and amount_paid_inr >= 0) not valid;
alter table public.villa_payments drop constraint if exists villa_payments_money_check;
alter table public.villa_payments add constraint villa_payments_money_check check (amount_inr >= 0) not valid;

-- 9. Limits the storage service enforces even when an upload skips the app.
update storage.buckets set file_size_limit = 15728640,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic','audio/webm','audio/ogg','audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-m4a']
  where id = 'message-media';

-- 10. Private buckets the app writes to. The first was in no setup file, so on a
--     fresh database every photo and voice note a customer sent was lost.
insert into storage.buckets (id, name, public) values
  ('inbound-media', 'inbound-media', false),
  ('customer-documents', 'customer-documents', false)
on conflict (id) do update set public = false;

-- 11. A table added later starts closed to the browser instead of open.
alter default privileges in schema public revoke all on tables from anon, authenticated;

commit;
