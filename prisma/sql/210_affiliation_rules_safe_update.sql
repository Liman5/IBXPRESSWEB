-- 210 : Supabase safeupdate requires a WHERE even on singleton tables.
-- Preserve the live function, grants and all other operations verbatim.
begin;
do $patch$
declare original text; patched text;
 old_fragment text := 'ends=nullif(args->>''ends'','''')::timestamptz, updated_at=clock_timestamp();';
 new_fragment text := 'ends=nullif(args->>''ends'','''')::timestamptz, updated_at=clock_timestamp() WHERE singleton = true AND version = r.version;';
begin
 select pg_get_functiondef('public.ibx_aff_action(uuid,text,jsonb)'::regprocedure) into strict original;
 if strpos(original,new_fragment)>0 then return; end if;
 if (length(original)-length(replace(original,old_fragment,'')))/length(old_fragment)<>1 then
   raise exception 'Unexpected ibx_aff_action definition; no automatic patch applied';
 end if;
 patched:=replace(original,old_fragment,new_fragment);
 execute patched;
end;
$patch$;
commit;
notify pgrst, 'reload schema';
