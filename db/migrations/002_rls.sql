-- The app reads and writes only through its own server, connected as the tables' owner, which
-- row-level security doesn't restrict. Hosted Postgres such as Supabase also serves public
-- tables over a REST API to anyone holding the project's anon key; with RLS on and no
-- policies, that path sees and changes nothing.
alter table runs enable row level security;
alter table schema_migrations enable row level security;
