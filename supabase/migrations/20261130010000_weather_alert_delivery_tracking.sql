-- Evolucao de historico_alertas_clima para controle de idempotencia,
-- ciclo de vida de tickets/receipts da Expo Push API e prevencao de
-- duplicidades em execucoes concorrentes.

alter table public.historico_alertas_clima
  add column status text not null default 'pendente',
  add column tickets jsonb not null default '[]'::jsonb,
  add column erro text,
  add column atualizado_em timestamptz not null default now();

alter table public.historico_alertas_clima
  add constraint historico_alertas_clima_status_check
  check (status = any (array['pendente', 'aceito', 'entregue', 'falhou']));

create unique index idx_historico_alertas_clima_pendente_unico
  on public.historico_alertas_clima (user_id, tipo_alerta)
  where status = 'pendente';

create index idx_historico_alertas_clima_aceitos
  on public.historico_alertas_clima (enviado_em desc)
  where status = 'aceito';

create or replace function public.reservar_alerta_clima(
  p_user_id bigint,
  p_tipo_alerta text,
  p_sensacao_termica numeric,
  p_janela_horas integer default 24
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_bloqueado boolean;
begin
  perform pg_advisory_xact_lock(p_user_id);

  update public.historico_alertas_clima
  set
    status = 'falhou',
    erro = 'Reserva expirada sem conclusao',
    atualizado_em = now()
  where user_id = p_user_id
    and tipo_alerta = p_tipo_alerta
    and status = 'pendente'
    and enviado_em < now() - interval '15 minutes';

  select exists (
    select 1
    from public.historico_alertas_clima
    where user_id = p_user_id
      and tipo_alerta = p_tipo_alerta
      and (
        (status in ('aceito', 'entregue') and enviado_em >= now() - make_interval(hours => p_janela_horas))
        or status = 'pendente'
      )
  ) into v_bloqueado;

  if v_bloqueado then
    return null;
  end if;

  insert into public.historico_alertas_clima (
    user_id,
    tipo_alerta,
    sensacao_termica,
    status,
    enviado_em,
    atualizado_em
  )
  values (
    p_user_id,
    p_tipo_alerta,
    p_sensacao_termica,
    'pendente',
    now(),
    now()
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.reservar_alerta_clima(bigint, text, numeric, integer) from public, anon, authenticated;
grant execute on function public.reservar_alerta_clima(bigint, text, numeric, integer) to service_role;
