-- The example's local stack: the three tables read.sql and write.sql touch, with synthetic rows.
create table feature_switch (
  id uuid primary key default gen_random_uuid(), name varchar not null unique,
  enabled boolean not null default true, configs jsonb not null default '{}',
  updated_by varchar, updated_at timestamptz not null default now());
create table order_holds (
  order_ref text primary key, reason text not null, held_since timestamptz not null default now());
create table refund_reviews (
  id uuid primary key default gen_random_uuid(), order_ref varchar not null,
  run_id varchar not null, decision varchar not null, note varchar,
  reviewer varchar not null, decided_at timestamptz not null default now());
insert into feature_switch (name, configs, updated_by)
  values ('refunds', '{"mode": "on", "auto_refund": true}', 'ops.alice');
insert into order_holds (order_ref, reason)
  values ('ORD-0000', 'awaiting_stock'), ('ORD-0001', 'awaiting_stock'), ('ORD-0002', 'fraud_check');
insert into refund_reviews (order_ref, run_id, decision, note, reviewer)
  values ('ORD-0000', '5f2c81aa-0000-7000-8000-000000000000', 'dismissed', 'a person typed this: it may hold personal data', 'ops.bob');
