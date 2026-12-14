begin;
alter table public.messages add column if not exists listened_at timestamptz;
alter table public.messages add column if not exists voice_nonce uuid;
create unique index if not exists chat_audio_retry on public.messages(conversation_id,sender_id,voice_nonce) where voice_nonce is not null;
create or replace function public.guard_voice_fields() returns trigger language plpgsql set search_path=public as $$
begin
 if current_user in ('anon','authenticated') then
 if tg_op='INSERT' then new.listened_at:=null;new.voice_nonce:=null;
 else new.listened_at:=old.listened_at;new.voice_nonce:=old.voice_nonce;end if;
 end if;
 return new;
end;$$;
drop trigger if exists guard_voice_fields on public.messages;
create trigger guard_voice_fields before insert or update on public.messages for each row execute function public.guard_voice_fields();
commit;
