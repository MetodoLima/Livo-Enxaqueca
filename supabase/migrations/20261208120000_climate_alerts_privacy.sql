create policy "Usuario pode apagar sua localizacao"
  on public.localizacao_usuario for delete to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

grant delete on table public.localizacao_usuario to authenticated;

create or replace function public.registrar_dispositivo_push(
  p_token text,
  p_plataforma text
)
returns public.dispositivos_push
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario bigint;
  v_token text;
  v_dispositivo public.dispositivos_push;
begin
  select usuarios.id
    into v_usuario
    from public.usuarios
   where usuarios.user_id = auth.uid();

  if v_usuario is null then
    raise exception 'perfil do usuario nao encontrado';
  end if;

  v_token := pg_catalog.btrim(coalesce(p_token, ''));
  if v_token = '' then
    raise exception 'p_token invalido';
  end if;

  if p_plataforma is null or p_plataforma not in ('android', 'ios') then
    raise exception 'p_plataforma invalida';
  end if;

  update public.dispositivos_push
     set ativo = false,
         updated_at = pg_catalog.now()
   where expo_push_token = v_token
     and user_id <> v_usuario
     and ativo;

  insert into public.dispositivos_push (user_id, expo_push_token, plataforma, ativo, updated_at)
  values (v_usuario, v_token, p_plataforma, true, pg_catalog.now())
  on conflict (user_id, expo_push_token) do update
    set plataforma = excluded.plataforma,
        ativo = true,
        updated_at = pg_catalog.now()
  returning * into v_dispositivo;

  return v_dispositivo;
end;
$$;

revoke execute on function public.registrar_dispositivo_push(text, text) from public;
revoke execute on function public.registrar_dispositivo_push(text, text) from anon;
grant execute on function public.registrar_dispositivo_push(text, text) to authenticated;
