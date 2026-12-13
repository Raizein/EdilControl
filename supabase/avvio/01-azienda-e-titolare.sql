-- =============================================================================
-- EDILCONTROL — 01 · Azienda, titolare e magazzino principale (progetto NUOVO)
-- =============================================================================
-- Un database senza il seed non ha né azienda né profili: senza questo file nessuno può entrare.
-- Si esegue UNA SOLA volta, nel SQL Editor, dopo le migrazioni e dopo 00-controllo-progetto-pulito.sql.
--
-- Prima di eseguirlo:
--   1. Authentication → Users → Add user → Create new user: e-mail del titolare, password scelta da lui,
--      «Auto Confirm User» attivo. (La password non va scritta in nessun file.)
--   2. Sostituisci i tre valori <<...>> qui sotto. Finché restano, lo script si ferma senza scrivere nulla.
--
-- Non modifica né le migrazioni né il registro dei movimenti. Tutto o niente (una sola transazione).
-- =============================================================================
begin;

do $$
declare
  v_azienda    text := '<<NOME_AZIENDA>>';
  v_titolare   text := '<<NOME_E_COGNOME_DEL_TITOLARE>>';
  v_email      text := '<<EMAIL_DEL_TITOLARE>>';
  -- Facoltativi: nome e codice del magazzino principale (codice: lettere, cifre e trattino, fino a 20).
  v_mag_nome   text := 'Magazzino centrale';
  v_mag_codice text := 'MC';
  v_org        uuid;
  v_user       uuid;
begin
  if v_azienda like '%<<%' or v_titolare like '%<<%' or v_email like '%<<%' then
    raise exception 'Sostituisci i valori <<...>> all''inizio dello script prima di eseguirlo.';
  end if;
  if exists (select 1 from public.organizations) then
    raise exception 'Esiste già un''azienda in questo database: questo file si esegue una sola volta, su un progetto nuovo.';
  end if;
  select id into v_user from auth.users where lower(email) = lower(trim(v_email));
  if v_user is null then
    raise exception 'Nessun utente con l''e-mail % in Authentication → Users: crealo prima (con «Auto Confirm User»).', v_email;
  end if;

  insert into public.organizations (name) values (trim(v_azienda)) returning id into v_org;

  insert into public.profiles (user_id, organization_id, full_name, email, role, title, active)
  values (v_user, v_org, trim(v_titolare), lower(trim(v_email)), 'admin', 'Titolare', true);

  insert into public.warehouses (organization_id, name, code, address, is_main, kind)
  values (v_org, trim(v_mag_nome), trim(v_mag_codice), '', true, 'principale');
end $$;

commit;

-- Controllo (atteso: 1 azienda, 1 profilo admin collegato, 1 magazzino principale, 0 movimenti).
select (select count(*) from public.organizations)                                   as aziende,
       (select count(*) from public.profiles where role = 'admin' and user_id is not null) as titolari_collegati,
       (select count(*) from public.warehouses where kind = 'principale' and active)  as magazzini_principali,
       (select count(*) from public.stock_movements)                                  as movimenti;
