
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
  check (
    status = any (
      array['pendente', 'aceito', 'entregue', 'falhou']
    )
  );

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
set search_path = ''
as $$
declare
  v_id uuid;
  v_bloqueado boolean;
begin
  -- Validacao dos parametros
  if p_user_id is null or p_user_id <= 0 then
    raise exception 'p_user_id invalido';
  end if;

  if p_tipo_alerta is null or pg_catalog.btrim(p_tipo_alerta) = '' then
    raise exception 'p_tipo_alerta invalido';
  end if;

  if p_sensacao_termica is null then
    raise exception 'p_sensacao_termica invalida';
  end if;

  if p_janela_horas is null or p_janela_horas <= 0 then
    raise exception 'p_janela_horas deve ser maior que zero';
  end if;

  -- Serializa reservas do mesmo usuario
  perform pg_catalog.pg_advisory_xact_lock(p_user_id);

  -- Expira reservas pendentes abandonadas ha mais de 15 minutos
  update public.historico_alertas_clima
  set
    status = 'falhou',
    erro = 'Reserva expirada sem conclusao',
    atualizado_em = pg_catalog.now()
  where user_id = p_user_id
    and tipo_alerta = p_tipo_alerta
    and status = 'pendente'
    and enviado_em < pg_catalog.now() - interval '15 minutes';

  -- Verifica se existe alerta recente ou reserva pendente
  select exists (
    select 1
    from public.historico_alertas_clima
    where user_id = p_user_id
      and tipo_alerta = p_tipo_alerta
      and (
        (
          status in ('aceito', 'entregue')
          and enviado_em >= pg_catalog.now()
            - pg_catalog.make_interval(hours => p_janela_horas)
        )
        or status = 'pendente'
      )
  ) into v_bloqueado;

  if v_bloqueado then
    return null;
  end if;

  -- Cria nova reserva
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
    pg_catalog.now(),
    pg_catalog.now()
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Restricao de execucao: somente service_role
revoke all on function
  public.reservar_alerta_clima(bigint, text, numeric, integer)
from public, anon, authenticated;

grant execute on function
  public.reservar_alerta_clima(bigint, text, numeric, integer)
to service_role;
