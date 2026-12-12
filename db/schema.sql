-- Production schema for the item store (Postgres 15+ with pgvector).
-- The app talks to storage through ItemRepository; a Postgres adapter
-- implements it against these tables. Not applied automatically yet.

create extension if not exists vector;

create table workspaces (
  id          text primary key,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table workspace_members (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id      text not null,
  role         text not null check (role in ('owner', 'editor', 'viewer')),
  primary key (workspace_id, user_id)
);

create table items (
  id           uuid primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  purpose_id   text not null,
  title        text not null,
  category     text not null,
  status       text not null check (status in ('draft', 'ready', 'listed', 'sold', 'removed')),
  attributes   jsonb not null default '{}',
  photos       text[] not null default '{}',
  -- Dimension must match the embedding model in use.
  embedding    vector(768),
  confidence   real not null,
  sightings    integer not null default 1,
  price        jsonb,
  enrichment   jsonb not null default '{}',
  listings     jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index items_workspace_purpose on items (workspace_id, purpose_id, updated_at desc)
  where status <> 'removed';
-- Nearest-neighbour lookup for dedupe across frames and sessions.
create index items_embedding on items using hnsw (embedding vector_cosine_ops);

-- One row per tool call, for audits, debugging and replaying sessions.
create table tool_calls (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  workspace_id text not null,
  purpose_id   text not null,
  session_id   text,
  tool         text not null,
  ok           boolean not null,
  duration_ms  integer not null,
  error        text,
  args         jsonb not null
);

create index tool_calls_session on tool_calls (session_id, at);
