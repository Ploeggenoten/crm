-- ═══════════════════════════════════════════════════════════════
-- VERKOOPKAART — koude bedrijven (16 dec 2026)
--
-- Tjeerd: "een soort Google Maps-kaart waarin je alle koude bedrijven kunt
-- zien … welke we gebeld hebben en welke niet."
--
-- crm_bedrijven  één rij per bedrijf dat nog nooit benaderd is en niet (meer)
--                op de Leadradar staat. Gevuld met de hoofdlijst van de
--                ochtendroutine (routines/bedrijven_naar_sql.py) en later met
--                Overture Maps / KvK. De kaart in Sales leest hier uit; wie
--                gebeld wordt of "→ Lead" krijgt, gaat naar clients en krijgt
--                hier status in_crm.
--
-- Veilig opnieuw te draaien. Bevat GEEN bedrijfsgegevens: die staan in een
-- los importbestand buiten deze (openbare) repository.
-- ═══════════════════════════════════════════════════════════════

create table if not exists crm_bedrijven (
  id            text primary key,               -- 'bd_' + bron-id (osm-id, kvk-vestigingsnummer, overture-id)
  naam          text not null,
  plaats        text default '',
  adres         text default '',
  postcode      text default '',
  lat           double precision,
  lng           double precision,
  km_alphen     numeric,
  sector        text default '',                -- productie | food | logistiek | techniek | kassen | bouw | overig
  soort         text default '',                -- ruwe categorie uit de bron (osm-tag, overture-categorie)
  website       text default '',
  telefoon      text default '',
  werkzame_personen integer,                    -- uit KvK, als die er later bij komt
  kvk           text default '',
  rechtsvorm    text default '',                -- eenmanszaak / vof niet koud bellen (Telecommunicatiewet)
  bron          text default '',                -- hoofdlijst | overture | kvk | handmatig
  status        text default 'nieuw',           -- nieuw | nog_niet_bekeken | geen_signaal | … | genegeerd | in_crm
  notitie       text default '',
  aangemaakt    timestamptz default now(),
  bijgewerkt    timestamptz default now()
);
create index if not exists crm_bedrijven_status on crm_bedrijven(status);

do $$
begin
  execute 'alter table crm_bedrijven enable row level security';
  execute 'drop policy if exists team_all on crm_bedrijven';
  execute 'create policy team_all on crm_bedrijven for all to authenticated using (true) with check (true)';
end $$;

-- Realtime, zodat "Niet relevant" of "→ Lead" bij een collega meteen meekomt.
do $$ begin
  execute 'alter publication supabase_realtime add table crm_bedrijven';
exception when duplicate_object then null; end $$;
