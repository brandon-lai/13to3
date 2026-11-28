-- Verified catches. A run is its seed and input log; the score is what the server's re-flight
-- produced, never what the browser claimed. No IP address is stored: `submitter` is an HMAC
-- of the address and the UTC day (see lib/server/submitter.ts).
create table if not exists runs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 2 and 20),
  assist smallint not null check (assist between 0 and 2),
  condition smallint not null check (condition between 0 and 4),
  seed bigint not null check (seed between 0 and 4294967295),
  day date not null,
  score integer not null check (score >= 0),
  outcome smallint not null,
  log bytea not null check (octet_length(log) <= 65536),
  hash text not null,
  version smallint not null,
  submitter text not null
);

create unique index if not exists runs_same_flight on runs (hash, seed, condition, assist);
create index if not exists runs_board on runs (assist, condition, day, score desc);
create index if not exists runs_submitter_recent on runs (submitter, created_at desc);
