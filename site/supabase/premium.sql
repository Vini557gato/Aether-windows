-- ═══════════════════════════════════════════════════════════════════════
--  AETHER PREMIUM — migration (rodar UMA vez no Supabase → SQL Editor)
--
--  O plano é guardado na tabela `profiles`:
--    premium_until  → data/hora em que o Premium expira (NULL = plano grátis)
--    premium_plan   → 'monthly' | 'yearly' | 'lifetime' | 'grant' (informativo)
--
--  SEGURANÇA: o usuário consegue fazer upsert na própria linha de `profiles`
--  (nome, avatar, settings…). Sem proteção, qualquer um poderia se dar
--  Premium pelo console do navegador. O trigger abaixo ignora qualquer
--  tentativa de alterar essas duas colunas vinda do navegador (roles
--  `authenticated`/`anon`). Só o SQL Editor, o service_role (webhook de
--  pagamento / função da Vercel) e as funções abaixo conseguem mudar.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.profiles add column if not exists premium_until timestamptz;
alter table public.profiles add column if not exists premium_plan  text;

create or replace function public.protect_premium_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.premium_until := null;
      new.premium_plan  := null;
    else
      new.premium_until := old.premium_until;
      new.premium_plan  := old.premium_plan;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_premium_columns on public.profiles;
create trigger trg_protect_premium_columns
  before insert or update on public.profiles
  for each row execute function public.protect_premium_columns();

-- Concede/estende Premium. Soma `p_days` a partir do maior entre agora e a
-- expiração atual (renovar antes de vencer não perde dias).
-- Uso manual (SQL Editor):  select public.grant_premium('UUID-DO-USUARIO', 30, 'grant');
-- Uso pelo webhook de pagamento: chamar com a chave service_role.
create or replace function public.grant_premium(p_uid uuid, p_days int, p_plan text default 'grant')
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare v_until timestamptz;
begin
  update public.profiles
     set premium_until = greatest(coalesce(premium_until, now()), now()) + make_interval(days => p_days),
         premium_plan  = p_plan
   where id = p_uid
   returning premium_until into v_until;
  return v_until;
end;
$$;

-- só o backend (service_role) e o SQL Editor podem chamar — nunca o navegador
revoke all on function public.grant_premium(uuid, int, text) from public, anon, authenticated;
