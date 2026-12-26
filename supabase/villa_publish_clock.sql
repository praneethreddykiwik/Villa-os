-- The clock for scheduled posts: every five minutes the database asks the
-- dashboard to send whatever is due. Run AFTER villa_app_records.sql.
-- The address must be the site that uses THIS database. Change it if the site moves.
--
-- First store the shared secret once (same value as CRON_SECRET on the host).
-- Type it in the SQL editor yourself and do not save it in a file:
--   select vault.create_secret('PASTE_CRON_SECRET_HERE', 'villa_cron_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('villa-publish-clock', '*/5 * * * *', $job$
  select net.http_get(
    url := 'https://villa-os-lvbv.vercel.app/api/publish/tick',
    headers := jsonb_build_object('Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'villa_cron_secret')),
    timeout_milliseconds := 290000
  );
$job$);
-- To stop it: select cron.unschedule('villa-publish-clock');
