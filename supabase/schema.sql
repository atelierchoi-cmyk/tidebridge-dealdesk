-- Tide Bridge Deal Desk — Supabase schema
-- Supabase 대시보드 → SQL Editor에 붙여넣고 Run.
-- 모든 접근은 Vercel 서버 함수(/api/db)가 service_role 키로만 합니다.
-- RLS를 켜고 정책을 만들지 않으므로, 브라우저용 anon 키로는 어떤 행도 읽거나 쓸 수 없습니다.

create table if not exists projects (id text primary key, name text, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists ips      (id text primary key, name text, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists shows    (id text primary key, ip_id text, project_id text, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists research (id text primary key, ip_id text, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists results  (id text primary key, ip_id text, project_id text, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists docs     (id text primary key, project_id text, data jsonb not null, updated_at timestamptz not null default now());

create table if not exists config   (id text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists logs     (id text primary key, data jsonb not null, updated_at timestamptz not null default now());

create index if not exists shows_ip on shows(ip_id);
create index if not exists research_ip on research(ip_id);
create index if not exists results_ip on results(ip_id);
create index if not exists results_project on results(project_id);
create index if not exists docs_project on docs(project_id);

alter table projects enable row level security;
alter table ips      enable row level security;
alter table shows    enable row level security;
alter table research enable row level security;
alter table results  enable row level security;
alter table docs     enable row level security;
alter table config   enable row level security;
alter table logs     enable row level security;
