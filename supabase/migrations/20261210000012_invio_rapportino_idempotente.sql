-- =============================================================================
-- EDILCONTROL — Invio del rapportino idempotente (pacchetto 4b, coda offline)
-- =============================================================================
-- submit_daily_report non è idempotente: se il server registra l'invio ma la
-- risposta si perde (rete assente, timeout), il reinvio dalla coda del telefono
-- riceverebbe «EC_STATO: già inviato» e l'operazione risulterebbe rifiutata.
--
-- submit_daily_report_once(p_report, p_operation_key) invia il rapportino una
-- volta sola per chiave:
-- - chiave nuova: chiama submit_daily_report e registra la chiave nella stessa
--   transazione (report_submissions);
-- - stessa chiave e stesso rapportino: { movements, duplicate: true }, nulla di
--   nuovo registrato;
-- - stessa chiave su un altro rapportino: EC_CHIAVE.
--
-- report_submissions è un registro: UPDATE, DELETE e TRUNCATE falliscono sempre
-- (stessi trigger di stock_movements, 0006), con la sola eccezione della
-- cancellazione a cascata di un'organizzazione con il consenso esplicito
-- `edilcontrol.allow_org_delete = 'on'`. Nessun accesso diretto dalle API:
-- si scrive solo dalla funzione.
-- submit_daily_report resta invariata.
-- =============================================================================

create table public.report_submissions (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  operation_key   text not null,
  report_id       uuid not null references public.daily_reports(id),
  movements       integer not null default 0 check (movements >= 0),
  submitted_by    uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  primary key (organization_id, operation_key)
);

create index report_submissions_report_idx on public.report_submissions (report_id);

alter table public.report_submissions enable row level security;
-- Nessuna policy: dalle API non si legge e non si scrive (solo la funzione, SECURITY DEFINER).
revoke all on table public.report_submissions from public, anon, authenticated;

create trigger report_submissions_00_immutable before update or delete on public.report_submissions
  for each row execute function public.guard_ledger_immutable();
create trigger report_submissions_00_no_truncate before truncate on public.report_submissions
  for each statement execute function public.guard_ledger_immutable();

create or replace function public.submit_daily_report_once(p_report uuid, p_operation_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org      uuid := public.auth_org_id();
  v_key      text;
  v_existing public.report_submissions;
  v_moves    integer;
begin
  -- Stesso lock di submit_daily_report (rientrante nella stessa sessione): due invii
  -- simultanei con la stessa chiave non passano entrambi il controllo.
  perform pg_advisory_xact_lock(hashtext('mov:' || coalesce(v_org::text, '')));
  if v_org is null then
    perform public._fail('EC_PERMESSO', 'utente non autenticato o profilo non attivo');
  end if;
  if p_report is null then
    perform public._fail('EC_DATI', 'rapportino non trovato');
  end if;
  v_key := public._op_key('submit', p_operation_key);

  select * into v_existing from public.report_submissions where organization_id = v_org and operation_key = v_key;
  if found then
    if v_existing.report_id <> p_report then
      perform public._fail('EC_CHIAVE', 'questa operazione risulta già registrata per un altro rapportino: nulla è stato modificato');
    end if;
    return jsonb_build_object('movements', v_existing.movements, 'duplicate', true);
  end if;

  v_moves := public.submit_daily_report(p_report);
  insert into public.report_submissions (organization_id, operation_key, report_id, movements, submitted_by)
  values (v_org, v_key, p_report, v_moves, public.auth_profile_id());
  return jsonb_build_object('movements', v_moves, 'duplicate', false);
end $$;

revoke all on function public.submit_daily_report_once(uuid, text) from public, anon;
grant execute on function public.submit_daily_report_once(uuid, text) to authenticated;
