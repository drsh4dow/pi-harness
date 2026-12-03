update feature_switch
   set configs = configs || jsonb_build_object('auto_refund', :'value'::boolean),
       updated_by = :'by', updated_at = now()
 where name = 'refunds';
