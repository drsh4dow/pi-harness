-- Write: one key of the switch row, merged. A rerun writes the same row.
-- psql -X -v value=<true|false> -v by=<login> -f write.sql
update feature_switch
   set configs = configs || jsonb_build_object('auto_refund', :'value'::boolean),
       updated_by = :'by', updated_at = now()
 where name = 'refunds';
