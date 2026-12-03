-- Read-only: psql -X -At -F' | ' -v ref=<order ref> -f read.sql
-- Prints enum words, staff logins, times, id prefixes and lengths. A review note prints as its length.
begin read only;
select 'auto_refund', coalesce(configs->>'auto_refund', 'absent'), updated_by, updated_at
  from feature_switch where name = 'refunds';
select 'holds', reason, count(*) from order_holds group by reason order by reason;
select 'review', left(run_id, 8), decision, 'note_len=' || coalesce(length(note), 0), reviewer
  from refund_reviews where order_ref = :'ref' order by decided_at;
rollback;
