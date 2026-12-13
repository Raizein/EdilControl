-- =============================================================================
-- EDILCONTROL — 02 · Un utente (capocantiere o operaio) collegato al suo account
-- =============================================================================
-- Si esegue UNA VOLTA PER PERSONA, dopo 01-azienda-e-titolare.sql.
--
-- Prima di eseguirlo:
--   1. Authentication → Users → Add user → Create new user: e-mail della persona, password scelta da lei,
--      «Auto Confirm User» attivo. (Nessuna password in questo file.)
--   2. Sostituisci i valori <<...>> qui sotto. Finché restano, lo script si ferma senza scrivere nulla.
--
-- Crea il dipendente (costo orario 0: lo imposta il titolare dall'app) e il profilo con il ruolo scelto.
-- Il capocantiere vede solo i cantieri a lui assegnati e l'operaio solo i propri lavori: le assegnazioni si
-- fanno poi dall'app. I cantieri si creano dall'app: qui non servono.
-- =============================================================================
begin;

do $$
declare
  v_ruolo      text := '<<capocantiere oppure operaio>>';
  v_nome       text := '<<NOME>>';
  v_cognome    text := '<<COGNOME>>';
  v_email      text := '<<EMAIL>>';
  v_mansione   text := '';   -- facoltativa, es. «Muratore»
  v_org        uuid;
  v_user       uuid;
  v_emp        uuid;
begin
  if v_ruolo like '%<<%' or v_nome like '%<<%' or v_cognome like '%<<%' or v_email like '%<<%' then
    raise exception 'Sostituisci i valori <<...>> all''inizio dello script prima di eseguirlo.';
  end if;
  if v_ruolo not in ('capocantiere', 'operaio') then
    raise exception 'Il ruolo deve essere capocantiere oppure operaio (il titolare si crea con il file 01).';
  end if;
  select id into v_org from public.organizations;
  if v_org is null or (select count(*) from public.organizations) <> 1 then
    raise exception 'Serve esattamente un''azienda: esegui prima 01-azienda-e-titolare.sql.';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(v_email));
  if v_user is null then
    raise exception 'Nessun utente con l''e-mail % in Authentication → Users: crealo prima (con «Auto Confirm User»).', v_email;
  end if;
  if exists (select 1 from public.profiles where user_id = v_user) then
    raise exception 'Questa e-mail è già collegata a un profilo.';
  end if;

  insert into public.employees (organization_id, first_name, last_name, job_title, email, status)
  values (v_org, trim(v_nome), trim(v_cognome), trim(v_mansione), lower(trim(v_email)), 'attivo')
  returning id into v_emp;

  insert into public.profiles (user_id, organization_id, full_name, email, role, employee_id, title, active)
  values (v_user, v_org, trim(v_nome) || ' ' || trim(v_cognome), lower(trim(v_email)), v_ruolo, v_emp, trim(v_mansione), true);
end $$;

commit;

-- Controllo: un profilo in più, collegato (colonna «collegato» = true).
select p.full_name, p.role, p.email, p.user_id is not null as collegato, e.first_name || ' ' || e.last_name as dipendente
  from public.profiles p left join public.employees e on e.id = p.employee_id
 order by p.role, p.full_name;
