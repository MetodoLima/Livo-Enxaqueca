-- Estrutura de persistencia para notificacoes climaticas:
--   1. preferencias_notificacao: preferencia de alertas por usuario (extensivel a futuras categorias)
--   2. dispositivos_push:        tokens Expo Push por dispositivo (multi-dispositivo, sem duplicatas por usuario)
--   3. localizacao_usuario:      ultima localizacao aproximada autorizada (sem historico de deslocamento)
--   4. historico_alertas_clima:  registro de alertas enviados (acesso exclusivo do backend/service_role)
--
-- Todas as tabelas referenciam public.usuarios(id) (bigint), seguindo o padrao do schema
-- existente e a indirecao das politicas RLS via usuarios.user_id = auth.uid().
-- Grants explicitos aplicados conforme explicit_table_grants (regra 9 do ARCHITECTURE.md).

create table public.preferencias_notificacao (
  user_id     bigint      not null references public.usuarios(id) on delete cascade,
  clima_ativo boolean     not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint preferencias_notificacao_pkey primary key (user_id)
);

create index idx_preferencias_notificacao_clima_ativo
  on public.preferencias_notificacao (user_id)
  where clima_ativo = true;

create table public.dispositivos_push (
  id              uuid        not null default gen_random_uuid(),
  user_id         bigint      not null references public.usuarios(id) on delete cascade,
  expo_push_token text        not null,
  plataforma      text        not null,
  ativo           boolean     not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint dispositivos_push_pkey primary key (id),
  constraint dispositivos_push_user_token_unique unique (user_id, expo_push_token),
  constraint dispositivos_push_token_nao_vazio check (char_length(trim(expo_push_token)) > 0),
  constraint dispositivos_push_plataforma_check check (plataforma = any (array['android', 'ios']))
);

create index idx_dispositivos_push_user_ativo
  on public.dispositivos_push (user_id)
  where ativo = true;

create table public.localizacao_usuario (
  user_id    bigint           not null references public.usuarios(id) on delete cascade,
  latitude   double precision not null,
  longitude  double precision not null,
  updated_at timestamptz      not null default now(),
  constraint localizacao_usuario_pkey primary key (user_id),
  constraint localizacao_usuario_latitude_check check (latitude >= -90 and latitude <= 90),
  constraint localizacao_usuario_longitude_check check (longitude >= -180 and longitude <= 180)
);

create table public.historico_alertas_clima (
  id               uuid          not null default gen_random_uuid(),
  user_id          bigint        not null references public.usuarios(id) on delete cascade,
  tipo_alerta      text          not null,
  sensacao_termica numeric(5, 2) not null,
  enviado_em       timestamptz   not null default now(),
  constraint historico_alertas_clima_pkey primary key (id),
  constraint historico_alertas_clima_tipo_check check (char_length(trim(tipo_alerta)) > 0)
);

create index idx_historico_alertas_clima_user_enviado_em
  on public.historico_alertas_clima (user_id, enviado_em desc);

alter table public.preferencias_notificacao enable row level security;
alter table public.dispositivos_push        enable row level security;
alter table public.localizacao_usuario      enable row level security;
alter table public.historico_alertas_clima  enable row level security;

create policy "Usuario pode ver suas preferencias de notificacao"
  on public.preferencias_notificacao for select to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode criar suas preferencias de notificacao"
  on public.preferencias_notificacao for insert to authenticated
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode atualizar suas preferencias de notificacao"
  on public.preferencias_notificacao for update to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()))
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode ver seus dispositivos push"
  on public.dispositivos_push for select to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode registrar seus dispositivos push"
  on public.dispositivos_push for insert to authenticated
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode atualizar seus dispositivos push"
  on public.dispositivos_push for update to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()))
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode ver sua localizacao"
  on public.localizacao_usuario for select to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode registrar sua localizacao"
  on public.localizacao_usuario for insert to authenticated
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

create policy "Usuario pode atualizar sua localizacao"
  on public.localizacao_usuario for update to authenticated
  using (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()))
  with check (user_id in (select usuarios.id from public.usuarios where usuarios.user_id = auth.uid()));

revoke all on table
  public.preferencias_notificacao,
  public.dispositivos_push,
  public.localizacao_usuario,
  public.historico_alertas_clima
from anon, authenticated, service_role;

grant select, insert, update on table
  public.preferencias_notificacao,
  public.dispositivos_push,
  public.localizacao_usuario
to authenticated, service_role;

grant select, insert, update, delete on table
  public.historico_alertas_clima
to service_role;
