-- ═══════════════════════════════════════════════════════════════════
-- LEADRAPPORT + POORTWACHTER · 8 dec 2026
-- ═══════════════════════════════════════════════════════════════════
-- Waarom: op 7-8 dec kwam een halve dag lang geen lead in het CRM en werd dat
-- pas 's ochtends gezien. Tjeerd wil (1) een alarm als de keten of de bot
-- stilvalt en (2) elke ochtend een dagmail per persoon (Tjeerd, Bryan, Rajesh,
-- Tjerk, Daan) met de leads op hun naam, opvolging, bot-kwaliteit per vacature,
-- Meta-uitgaven en trend; op vrijdag een weekafsluiting (leads → voorgesteld →
-- gesprekken).
--
-- n8n leest dit uit via twee RPC's, net als bot_routing: alleen mét het gedeelde
-- geheim (bot_config.inbox_secret) en alleen TELLINGEN — geen namen, nummers of
-- e-mailadressen van leads.
--
-- Plakken in Supabase → SQL Editor (project gyhrwjdlwamyjhxtdypw) → Run.
-- Er staat GEEN geheim in dit bestand.
-- ═══════════════════════════════════════════════════════════════════

-- Wakkere uren (07:00-23:00 NL) tussen twee tijdstippen; bestaat mogelijk al
-- uit lead-alarm.sql, hier opnieuw zodat dit script op zichzelf staat.
create or replace function wakker_uren_stil(vanaf timestamptz, tot timestamptz)
returns numeric language sql stable
set search_path = public
as $$
  select coalesce(sum(
           extract(epoch from (least(tot, d.e) - greatest(vanaf, d.s))) / 3600
         ) filter (where least(tot, d.e) > greatest(vanaf, d.s)), 0)::numeric
  from (
    select ((dag + time '07:00') at time zone 'Europe/Amsterdam') as s,
           ((dag + time '23:00') at time zone 'Europe/Amsterdam') as e
    from generate_series(
           (vanaf at time zone 'Europe/Amsterdam')::date::timestamp,
           (tot   at time zone 'Europe/Amsterdam')::date::timestamp,
           interval '1 day') as dag
  ) d
$$;

-- ─── 1. Dagrapport ──────────────────────────────────────────────────
-- dag = de dag waarover gerapporteerd wordt (standaard gisteren, NL-tijd).
-- Voor de vrijdag-weekafsluiting roept n8n aan met dag = vandaag.
create or replace function leadrapport(geheim text, dag date default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  echt text;
  vandaag date := (now() at time zone 'Europe/Amsterdam')::date;
  d  date;
  d0 timestamptz; d1 timestamptz; w0 timestamptz; m0 timestamptz;
  fases text[] := array['Voorgesteld','O&O sessie','Eerste gesprek','Tweede gesprek',
                        'Meeloopdag','In de wacht','Offer','Contract ondertekenen',
                        'Contract getekend','Gestart'];
  r jsonb := '{}'::jsonb;
  botvac text[];   -- vacatures waar de bot de 14 dagen tot en met de rapportdag welkomstberichten stuurde
  ls text[] := array['Nieuw','Geen gehoor','Info opgevraagd','Potentieel'];   -- 'open' leadstatussen
begin
  select bc.v into echt from bot_config bc where bc.k = 'inbox_secret';
  if echt is null or echt = '' or geheim is distinct from echt then
    raise exception 'invalid secret';
  end if;

  d  := coalesce(dag, vandaag - 1);
  d0 := (d::timestamp)     at time zone 'Europe/Amsterdam';
  d1 := ((d+1)::timestamp) at time zone 'Europe/Amsterdam';
  w0 := (date_trunc('week', d::timestamp)) at time zone 'Europe/Amsterdam';   -- maandag
  m0 := w0 - interval '21 days';                                             -- 4 weken

  -- Veel vacatures hebben geen bot; bot-cijfers tellen alleen leads van vacatures waar de
  -- bot echt actief is (bot_fase 'welkom' = welkomstbericht verstuurd). Review 8 dec.
  select coalesce(array_agg(distinct l.vacature_id::text), '{}') into botvac
    from crm_leads l
   where coalesce(l.bot_fase,'') <> '' and coalesce(l.vacature_id::text,'') <> ''
     and l.binnen_op >= d1 - interval '14 days' and l.binnen_op < d1;

  r := r || jsonb_build_object('dag', d, 'vandaag', vandaag, 'week_vanaf', (w0 at time zone 'Europe/Amsterdam')::date);

  -- 1a. Nieuwe leads op de dag, per eigenaar (bot-cijfers zonder handmatig aangevulde leads)
  r := r || jsonb_build_object('per_am', coalesce((
    select jsonb_object_agg(eig, x) from (
      select coalesce(nullif(l.eigenaar,''),'(niemand)') as eig, jsonb_build_object(
        'nieuw',          count(*),
        'via_bot',        count(*) filter (where coalesce(l.agent_notitie,'') <> 'leadketen-dagcheck'
                                            and l.vacature_id::text = any(botvac)),
        'bot_bereikt',    count(*) filter (where coalesce(l.agent_notitie,'') <> 'leadketen-dagcheck'
                                            and l.vacature_id::text = any(botvac)
                                            and coalesce(l.bot_fase,'') <> ''),
        'bot_reactie',    count(*) filter (where l.bot_reactie_op is not null),
        'gekwalificeerd', count(*) filter (where l.bot_status = 'Gekwalificeerd'),
        'twijfel',        count(*) filter (where l.bot_status in ('Twijfelgeval','Potentieel andere vacature')),
        'dubbel',         count(*) filter (where l.bot_status = 'Dubbel')
      ) as x
      from crm_leads l
      where l.binnen_op >= d0 and l.binnen_op < d1
      group by 1
    ) s), '{}'::jsonb));

  -- 1b. Openstaand werk per eigenaar (leads van de laatste 30 dagen, stand van nu)
  r := r || jsonb_build_object('open_am', coalesce((
    select jsonb_object_agg(eig, x) from (
      select coalesce(nullif(l.eigenaar,''),'(niemand)') as eig, jsonb_build_object(
        'niet_gebeld',      count(*) filter (where l.status = 'Nieuw'),
        'bel_eerst',        count(*) filter (where l.status in ('Nieuw','Geen gehoor')
                                               and l.bot_status in ('Gekwalificeerd','Twijfelgeval','Potentieel andere vacature')),
        -- opvolging: alleen open leads zonder kandidaat (zelfde als het CRM)
        'opvolgen_vandaag', count(*) filter (where left(l.opvolgen_op::text,10) = vandaag::text
                                               and l.status = any(ls) and nullif(l.kandidaat_id::text,'') is null),
        'te_laat_7d',       count(*) filter (where left(l.opvolgen_op::text,10) <  vandaag::text
                                               and left(l.opvolgen_op::text,10) >= (vandaag - 7)::text
                                               and l.status = any(ls) and nullif(l.kandidaat_id::text,'') is null),
        'stapel',           count(*) filter (where left(l.opvolgen_op::text,10) <  (vandaag - 7)::text
                                               and coalesce(l.opvolgen_op::text,'') <> ''
                                               and l.status = any(ls) and nullif(l.kandidaat_id::text,'') is null)
      ) as x
      from crm_leads l
      where l.binnen_op >= now() - interval '30 days' or nullif(l.opvolgen_op::text,'') is not null
      group by 1
    ) s), '{}'::jsonb));

  -- 1c. Wat iedereen op de dag deed (wie belde/appte, ongeacht eigenaar van de lead)
  r := r || jsonb_build_object('actie_am', coalesce((
    select jsonb_object_agg(s.door, jsonb_build_object('gebeld', s.gebeld, 'geappt', s.geappt))
    from (
      select a.door,
             count(distinct a.ref) filter (where a.soort = 'bel') as gebeld,
             count(distinct a.ref) filter (where a.soort = 'app') as geappt
      from crm_activiteiten a
      where a.entiteit = 'lead' and a.op >= d0 and a.op < d1
        and a.door in (select p.naam from profiles p)
      group by a.door
    ) s
  ), '{}'::jsonb));

  -- 1d. Intakes ingepland op de dag, per eigenaar
  r := r || jsonb_build_object('intakes_am', coalesce((
    select jsonb_object_agg(coalesce(nullif(l.eigenaar,''),'(niemand)'), n) from (
      select l.eigenaar, count(*) as n
      from crm_leads l
      where l.status = 'Intake ingepland'
        and l.laatst_actie::text ~ '^\d{4}-\d\d-\d\d[T ]'
        and l.laatst_actie::text::timestamptz >= d0
        and l.laatst_actie::text::timestamptz <  d1
      group by l.eigenaar
    ) l), '{}'::jsonb));

  -- 1e. Per vacature: de dag tegen het gemiddelde van de 7 dagen ervoor + botkwaliteit (8 dagen)
  r := r || jsonb_build_object('vacatures', coalesce((
    select jsonb_agg(x order by g desc, n8 desc) from (
      select jsonb_build_object(
          'vacature_id', l.vid,
          'functie',  coalesce(max(v.functie::text), max(nullif(l.functie,'')), max(nullif(l.campagne,'')), 'Onbekend formulier'),
          'klant',    coalesce(max(v.klant::text), max(nullif(l.klant,'')), max(nullif(l.campagne,'')), ''),
          'eigenaar', coalesce(max(v.eigenaar::text), max(l.eigenaar), ''),
          'dag',      count(*) filter (where l.binnen_op >= d0),
          'gem7',     round(count(*) filter (where l.binnen_op < d0) / 7.0, 1),
          'n8',       count(*),
          'bot_actief', l.vid = any(botvac),
          'via_bot8', count(*) filter (where coalesce(l.agent_notitie,'') <> 'leadketen-dagcheck'),
          'bereikt8', count(*) filter (where coalesce(l.agent_notitie,'') <> 'leadketen-dagcheck'
                                        and coalesce(l.bot_fase,'') <> ''),
          'reactie8', count(*) filter (where l.bot_reactie_op is not null),
          'gekw8',    count(*) filter (where l.bot_status = 'Gekwalificeerd'),
          'twijfel8', count(*) filter (where l.bot_status in ('Twijfelgeval','Potentieel andere vacature')),
          'nietgekw8',count(*) filter (where l.bot_status = 'Niet gekwalificeerd')
        ) as x,
        count(*) filter (where l.binnen_op >= d0) as g,
        count(*) as n8
      from (select l.*, coalesce(nullif(l.vacature_id::text,''),'—') as vid
              from crm_leads l
             where l.binnen_op >= d0 - interval '7 days' and l.binnen_op < d1) l
      left join vacatures v on v.id::text = l.vacature_id::text
      group by l.vid
    ) s), '[]'::jsonb));

  -- 1f. Meta: uitgaven en leads per campagne op de dag + 7-daags gemiddelde
  r := r || jsonb_build_object('meta', jsonb_build_object(
    'laatst_gesynct', (select max(synced_at) from mkt_meta_stats),
    'dag_compleet',   coalesce((select max(synced_at) from mkt_meta_stats) >= d1, false),
    'dag_uitgegeven', (select round(coalesce(sum(uitgegeven),0)::numeric, 2) from mkt_meta_stats where datum::date = d),
    'dag_leads',      (select coalesce(sum(leads),0) from mkt_meta_stats where datum::date = d),
    'gem7_uitgegeven',(select round(coalesce(sum(uitgegeven),0)::numeric / 7, 2) from mkt_meta_stats
                        where datum::date >= d - 7 and datum::date < d),
    'gem7_leads',     (select round(coalesce(sum(leads),0)::numeric / 7, 1) from mkt_meta_stats
                        where datum::date >= d - 7 and datum::date < d),
    'campagnes', coalesce((
      select jsonb_agg(jsonb_build_object('campagne', c.campagne, 'uitgegeven', c.u, 'leads', c.le,
                                          'uitgegeven7', c.u7, 'leads7', c.le7) order by c.u desc)
      from (select campagne,
                   round(coalesce(sum(uitgegeven) filter (where datum::date = d),0)::numeric, 2) as u,
                   coalesce(sum(leads) filter (where datum::date = d),0) as le,
                   round(coalesce(sum(uitgegeven) filter (where datum::date < d),0)::numeric, 2) as u7,
                   coalesce(sum(leads) filter (where datum::date < d),0) as le7
              from mkt_meta_stats
             where datum::date >= d - 7 and datum::date <= d
             group by campagne
            having coalesce(sum(uitgegeven),0) > 0) c
    ), '[]'::jsonb)));

  -- 1g. Funnel per persoon (8 dec, besluit Tjeerd): leads van deze week en van de laatste 4 weken.
  --   leads       = leads op naam van die persoon
  --   gebeld      = leads uit het cohort die DIE persoon belde (ook leads van een ander)
  --   kandidaat+  = kandidaten uit het cohort met die persoon als recruiter (candidates.rec)
  --   in_traject  = kandidaat staat nu actief bij een klant (Voorgesteld t/m Contract ondertekenen)
  --   voorgesteld / gesprekken / offer / geplaatst = hoogste fase die ooit bereikt is
  --   'Totaal' = iedereen samen (gebeld telt elke lead één keer)
  r := r || jsonb_build_object('funnel', (
    with cohort as (
      select l.id::text as id, coalesce(nullif(l.eigenaar,''),'(niemand)') as eig,
             nullif(l.kandidaat_id::text,'') as kand, (l.binnen_op >= w0) as deze_week
        from crm_leads l
       where l.binnen_op >= m0 and l.binnen_op < d1
    ),
    bel as (
      select distinct coalesce(initcap(lower(trim(nullif(a.door,'')))),'(onbekend)') as door, a.ref::text as ref
        from crm_activiteiten a
       where a.entiteit = 'lead' and a.soort = 'bel' and a.op >= m0
    ),
    cand as (
      select c.id::text as kid, nullif(c.lead_id::text,'') as lid,
             coalesce(initcap(lower(trim(nullif(c.rec::text,'')))),'(niemand)') as rec, c.fase, c.voorgesteld_op
        from candidates c
    ),
    koppel as (
      select distinct on (x.id) x.* from (
        select co.id, co.deze_week, k.kid, k.rec, k.fase, k.voorgesteld_op, 1 as prio
          from cohort co join cand k on k.kid = co.kand
        union all
        select co.id, co.deze_week, k.kid, k.rec, k.fase, k.voorgesteld_op, 2 as prio
          from cohort co join cand k on k.lid = co.id
      ) x order by x.id, x.prio
    ),
    traj as (
      select t.kandidaat_id::text as kid,
             max(greatest(coalesce(array_position(fases, t.hoogste_fase), 0),
                          coalesce(array_position(fases, t.fase), 0))) as pos
        from crm_trajecten t group by 1
    ),
    kp as (
      select k.deze_week, k.rec, k.voorgesteld_op,
             greatest(coalesce(array_position(fases, k.fase), 0), coalesce(t.pos, 0)) as pos,
             coalesce(array_position(fases, k.fase), 0) between 1 and 8 as actief
        from koppel k left join traj t on t.kid = k.kid
    ),
    rijen as (
      select deze_week, case when grouping(eig) = 1 then 'Totaal' else eig end as wie, 'leads'::text as k, count(*) as n
        from cohort group by grouping sets ((deze_week, eig), (deze_week))
      union all
      select co.deze_week, case when grouping(b.door) = 1 then 'Totaal' else b.door end, 'gebeld', count(distinct co.id)
        from cohort co join bel b on b.ref = co.id
       group by grouping sets ((co.deze_week, b.door), (co.deze_week))
      union all
      select g.deze_week, case when g.totaal = 1 then 'Totaal' else g.rec end, v.k, v.n
        from (select deze_week, rec, grouping(rec) as totaal,
                     count(*) as kandidaat,
                     count(*) filter (where pos >= 1 or voorgesteld_op is not null) as voorgesteld,
                     count(*) filter (where actief) as in_traject,
                     count(*) filter (where pos >= 3) as eerste_gesprek,
                     count(*) filter (where pos >= 4) as tweede_gesprek,
                     count(*) filter (where pos >= 7) as offer,
                     count(*) filter (where pos >= 9) as geplaatst
                from kp group by grouping sets ((deze_week, rec), (deze_week))) g
        cross join lateral (values ('kandidaat'::text, g.kandidaat), ('voorgesteld', g.voorgesteld),
                                   ('in_traject', g.in_traject), ('eerste_gesprek', g.eerste_gesprek),
                                   ('tweede_gesprek', g.tweede_gesprek), ('offer', g.offer),
                                   ('geplaatst', g.geplaatst)) v(k, n)
    )
    select jsonb_build_object(
      'week', coalesce((
        select jsonb_object_agg(b.wie, b.obj) from (
          select a.wie, jsonb_object_agg(a.k, a.n) as obj from (
            select wie, k, sum(n) as n from rijen where deze_week group by wie, k) a
          group by a.wie) b), '{}'::jsonb),
      'vier_weken', coalesce((
        select jsonb_object_agg(b.wie, b.obj) from (
          select a.wie, jsonb_object_agg(a.k, a.n) as obj from (
            select wie, k, sum(n) as n from rijen group by wie, k) a
          group by a.wie) b), '{}'::jsonb)
    )));

  -- 1h. Eigenaarsoverzicht (8 dec, Tjeerd: "alles in 1 mail, zodat ik kan meten en de
  --     processen kan verbeteren"). Wat iedereen op de dag dééd, uit de tijdlijn.
  r := r || jsonb_build_object('dag_am', coalesce((
    select jsonb_object_agg(s.door, jsonb_build_object(
             'gebeld', s.gebeld, 'geappt', s.geappt, 'potentieel', s.potentieel,
             'intake_gepland', s.intake_gepland, 'niet_geschikt', s.niet_geschikt,
             'kandidaat', s.kandidaat, 'intake_gehad', s.intake_gehad, 'voorgesteld', s.voorgesteld))
    from (
      select a.door,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.soort = 'bel') as gebeld,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.soort = 'app') as geappt,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.extra->>'naar' in ('Potentieel','Info opgevraagd')) as potentieel,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.extra->>'naar' = 'Intake ingepland') as intake_gepland,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.extra->>'naar' = 'Niet geschikt') as niet_geschikt,
        count(distinct a.ref) filter (where a.entiteit = 'lead' and a.soort = 'systeem'
                                        and a.tekst like 'Kandidaat aangemaakt%') as kandidaat,
        count(distinct a.ref) filter (where a.entiteit = 'kandidaat' and a.soort = 'gesprek'
                                        and (a.tekst ilike 'Intake%' or a.tekst ilike 'Video-intake%')) as intake_gehad,
        count(distinct a.ref) filter (where a.entiteit = 'kandidaat' and a.soort = 'fase'
                                        and a.tekst like '%→ Voorgesteld%') as voorgesteld
      from crm_activiteiten a
      where a.op >= d0 and a.op < d1
        and a.door in (select p.naam from profiles p)
      group by a.door
    ) s), '{}'::jsonb));

  -- 1i. Snelheid: leads van de 7 dagen t/m de rapportdag, per eigenaar — hoeveel kregen
  --     contact (bel of appje van een mens), hoeveel binnen 24 uur, mediaan in uren.
  r := r || jsonb_build_object('snelheid_am', coalesce((
    select jsonb_object_agg(s.eig, jsonb_build_object('leads', s.n, 'contact', s.contact,
                                                      'binnen_24u', s.b24, 'mediaan_uur', s.med))
    from (
      select coalesce(nullif(l.eigenaar,''),'(niemand)') as eig,
             count(*) as n,
             count(f.eerste) as contact,
             count(*) filter (where f.eerste < l.binnen_op + interval '24 hours') as b24,
             round((percentile_cont(0.5) within group (
                     order by extract(epoch from (f.eerste - l.binnen_op)) / 3600.0))::numeric, 1) as med
        from crm_leads l
        left join lateral (
          select min(a.op) as eerste from crm_activiteiten a
           where a.entiteit = 'lead' and a.ref = l.id::text and a.soort in ('bel','app')
             and a.door in (select p.naam from profiles p)
        ) f on true
       where l.binnen_op >= d1 - interval '7 days' and l.binnen_op < d1
         and coalesce(l.agent_notitie,'') <> 'leadketen-dagcheck'
       group by 1
    ) s), '{}'::jsonb));

  -- 1j. Wat kost het: Meta-uitgaven van 28 dagen t/m de rapportdag tegenover wat de
  --     Meta-leads van die 28 dagen opleverden (cohort, net als de funnel).
  r := r || jsonb_build_object('kosten28', (
    with co as (
      select l.id::text as id, nullif(l.kandidaat_id::text,'') as kand
        from crm_leads l
       where l.bron = 'Meta' and l.binnen_op >= d1 - interval '28 days' and l.binnen_op < d1
    ),
    ck as (
      select distinct co.id, c.id::text as kid, nullif(c.voorgesteld_op::text,'') as vo
        from co join candidates c on c.id::text = co.kand or nullif(c.lead_id::text,'') = co.id
    )
    select jsonb_build_object(
      'uitgegeven', (select round(coalesce(sum(uitgegeven),0)::numeric, 0) from mkt_meta_stats
                      where datum::date > d - 28 and datum::date <= d),
      'meta_leads', (select coalesce(sum(leads),0) from mkt_meta_stats
                      where datum::date > d - 28 and datum::date <= d),
      'crm_leads',  (select count(*) from co),
      'kandidaten', (select count(distinct id) from ck),
      'voorgesteld',(select count(distinct ck.id) from ck
                      where ck.vo is not null
                         or exists (select 1 from crm_trajecten t
                                     where t.kandidaat_id::text = ck.kid
                                       and (t.fase = any(fases) or t.hoogste_fase = any(fases))))
    )));

  -- 1k. Uitkomst van de leadketen-dagcheck van vandaag (routine op Tjeerds Mac, ±08:50;
  --     schrijft zelf naar crm_activiteiten). null = vandaag (nog) niet gedraaid.
  r := r || jsonb_build_object('dagcheck', (
    select jsonb_build_object('op', a.op, 'tekst', a.tekst, 'extra', a.extra)
      from crm_activiteiten a
     where a.entiteit = 'systeem' and a.ref = 'leadketen-dagcheck'
       and a.op >= (vandaag::timestamp at time zone 'Europe/Amsterdam')
     order by a.op desc limit 1));

  -- 1l. Meta per campagne (8 dec, Tjeerd: AM's zien de Meta-cijfers van hun eigen accounts
  --     en toetsen zelf wat goed en mis gaat). Campagne → AM = eigenaar van de meeste
  --     CRM-leads uit die campagne; zonder leads: eigenaar van de vacature bij die klant.
  --     Cohort: Meta-leads van 28 dagen t/m de rapportdag, net als kosten28.
  r := r || jsonb_build_object('meta_campagnes', coalesce((
    with mc as (
      select m.campagne,
             round(coalesce(sum(m.uitgegeven) filter (where m.datum::date = d),0)::numeric, 2) as ud,
             coalesce(sum(m.leads) filter (where m.datum::date = d),0) as mld,
             round(coalesce(sum(m.uitgegeven) filter (where m.datum::date > d - 7),0)::numeric, 2) as u7,
             coalesce(sum(m.leads) filter (where m.datum::date > d - 7),0) as ml7,
             round(coalesce(sum(m.uitgegeven),0)::numeric, 2) as u28,
             coalesce(sum(m.leads),0) as ml28
        from mkt_meta_stats m
       where m.datum::date > d - 28 and m.datum::date <= d and coalesce(m.campagne,'') <> ''
       group by m.campagne
      having coalesce(sum(m.uitgegeven),0) > 0
    ),
    co as (
      select l.id::text as id, l.eigenaar, l.status, nullif(l.kandidaat_id::text,'') as kand,
             (select mc.campagne from mc
               where lower(trim(l.campagne)) = lower(trim(mc.campagne))
                  or lower(trim(l.campagne)) like lower(trim(mc.campagne)) || ' %'
               order by length(mc.campagne) desc limit 1) as campagne
        from crm_leads l
       where l.bron = 'Meta' and coalesce(l.campagne,'') <> ''
         and l.binnen_op >= d1 - interval '28 days' and l.binnen_op < d1
    ),
    cs as (
      select co.campagne, co.id, co.eigenaar, co.status,
             exists (select 1 from crm_activiteiten a
                      where a.entiteit = 'lead' and a.ref = co.id and a.soort in ('bel','app')
                        and a.door in (select p.naam from profiles p)) as contact,
             k.kid, coalesce(k.vo, false) as vo
        from co
        left join lateral (
          select c.id::text as kid,
                 (nullif(c.voorgesteld_op::text,'') is not null
                  or exists (select 1 from crm_trajecten t
                              where t.kandidaat_id::text = c.id::text
                                and (t.fase = any(fases) or t.hoogste_fase = any(fases)))) as vo
            from candidates c
           where c.id::text = co.kand or nullif(c.lead_id::text,'') = co.id
           limit 1) k on true
       where co.campagne is not null
    ),
    agg as (
      select cs.campagne,
             count(*) as crm28,
             count(*) filter (where cs.contact) as contact28,
             count(*) filter (where cs.status = 'Niet geschikt') as nietgeschikt28,
             count(*) filter (where cs.kid is not null) as kand28,
             count(*) filter (where cs.vo) as voorg28,
             mode() within group (order by nullif(cs.eigenaar,'')) as am
        from cs group by cs.campagne
    )
    select jsonb_agg(jsonb_build_object(
             'campagne', mc.campagne,
             'am', coalesce(agg.am, (select v.eigenaar::text from vacatures v
                                      where coalesce(v.eigenaar::text,'') <> '' and coalesce(v.klant::text,'') <> ''
                                        and (lower(v.klant::text) = lower(mc.campagne)
                                             or lower(v.klant::text) like lower(mc.campagne) || '%'
                                             or lower(mc.campagne) like lower(v.klant::text) || '%')
                                      order by v.aangemaakt desc nulls last limit 1), ''),
             'ud', mc.ud, 'mld', mc.mld, 'u7', mc.u7, 'ml7', mc.ml7, 'u28', mc.u28, 'ml28', mc.ml28,
             'crm28', coalesce(agg.crm28,0), 'contact28', coalesce(agg.contact28,0),
             'nietgeschikt28', coalesce(agg.nietgeschikt28,0),
             'kand28', coalesce(agg.kand28,0), 'voorg28', coalesce(agg.voorg28,0))
           order by mc.u28 desc)
      from mc left join agg on agg.campagne = mc.campagne
  ), '[]'::jsonb));

  return r;
end $$;
revoke all on function leadrapport(text, date) from public, anon, authenticated;
grant execute on function leadrapport(text, date) to anon;
-- Aanroep vanuit n8n: POST /rest/v1/rpc/leadrapport, body {"geheim":"…","dag":null}

-- ─── 2. Poortwachter ────────────────────────────────────────────────
-- Geeft alleen meetwaarden; n8n beslist met drempels of er een alarmmail gaat.
create or replace function leadketen_poort(geheim text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  echt text;
  laatste timestamptz;
  botvac text[];
  nacht0 timestamptz := (((now() at time zone 'Europe/Amsterdam')::date - 1) + time '23:00') at time zone 'Europe/Amsterdam';
begin
  select bc.v into echt from bot_config bc where bc.k = 'inbox_secret';
  if echt is null or echt = '' or geheim is distinct from echt then
    raise exception 'invalid secret';
  end if;

  -- Laatste lead die via de keten binnenkwam (handmatig aangevulde leads van de dagcheck
  -- tellen niet: die hebben een oude binnen_op en lieten het alarm te vroeg 'opgelost' zien).
  select max(binnen_op) into laatste from crm_leads
   where bron = 'Meta' and coalesce(agent_notitie,'') <> 'leadketen-dagcheck';

  -- Vacatures waar de bot de 14 dagen vóór het meetvenster welkomstberichten stuurde.
  -- Zonder deze beperking gaf het bot-alarm in 3 weken 42× vals alarm (veel vacatures
  -- hebben geen bot); met de beperking 6×, allemaal in de echte storing 23 nov–1 dec.
  select coalesce(array_agg(distinct vacature_id::text), '{}') into botvac
    from crm_leads
   where coalesce(bot_fase,'') <> '' and coalesce(vacature_id::text,'') <> ''
     and binnen_op >= now() - interval '14 days' and binnen_op < now() - interval '4 hours';

  return jsonb_build_object(
    'nu',               now(),
    'laatste_lead',     laatste,
    'stil_wakker_uur',  round(wakker_uren_stil(coalesce(laatste, now() - interval '7 days'), now()), 1),
    -- leads via de keten sinds 23:00 gisteravond (normaal 2 tot 17 per nacht)
    'nacht_n',          (select count(*) from crm_leads
                          where bron = 'Meta' and coalesce(agent_notitie,'') <> 'leadketen-dagcheck'
                            and binnen_op >= nacht0),
    -- bot: leads van bot-vacatures die 30 min tot 4 uur geleden via de keten binnenkwamen
    'bot_n',            (select count(*) from crm_leads
                          where bron = 'Meta'
                            and binnen_op between now() - interval '4 hours' and now() - interval '30 minutes'
                            and coalesce(agent_notitie,'') <> 'leadketen-dagcheck'
                            and vacature_id::text = any(botvac)),
    'bot_bereikt',      (select count(*) from crm_leads
                          where bron = 'Meta'
                            and binnen_op between now() - interval '4 hours' and now() - interval '30 minutes'
                            and coalesce(agent_notitie,'') <> 'leadketen-dagcheck'
                            and vacature_id::text = any(botvac)
                            and coalesce(bot_fase,'') <> ''),
    'bot_laatst_bereikt', (select max(binnen_op) from crm_leads where coalesce(bot_fase,'') <> ''),
    -- leads van het laatste etmaal zonder vacature-koppeling (nieuw formulier niet gekoppeld)
    'ongekoppeld_24u',  (select count(*) from crm_leads
                          where bron = 'Meta' and binnen_op >= now() - interval '24 hours'
                            and coalesce(vacature_id::text,'') = ''),
    'ongekoppeld_forms',(select coalesce(jsonb_agg(distinct form_id), '[]'::jsonb) from crm_leads
                          where bron = 'Meta' and binnen_op >= now() - interval '24 hours'
                            and coalesce(vacature_id::text,'') = '' and coalesce(form_id::text,'') <> ''),
    'meta_gesynct',     (select max(synced_at) from mkt_meta_stats)
  );
end $$;
revoke all on function leadketen_poort(text) from public, anon, authenticated;
grant execute on function leadketen_poort(text) to anon;

-- ─── 3. Meta-cijfers elke ochtend vers (06:45 NL) ───────────────────
-- De oude meta-sync-taak draait niet meer; de ad-guard-taak wel. We nemen de
-- werkende ad-guard-aanroep over (zelfde sleutel en login-header) en wijzen hem
-- naar meta-sync. Zo staan de uitgaven van gisteren compleet klaar vóór de
-- dagmail van 08:00. Geen sleutel in dit bestand.
do $$
declare c text;
begin
  select command into c from cron.job where command like '%/functions/v1/ad-guard%' order by jobid limit 1;
  if c is null then
    raise notice 'Geen werkende ad-guard-taak gevonden — meta-sync-ochtend NIET ingepland';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'meta-sync-ochtend';
  -- pg_cron rekent in UTC: 05:45 UTC = 06:45 NL (winter) / 07:45 NL (zomer)
  perform cron.schedule('meta-sync-ochtend', '45 5 * * *',
                        replace(c, '/functions/v1/ad-guard', '/functions/v1/meta-sync'));
  raise notice 'meta-sync-ochtend ingepland';
  -- Eén keer direct draaien, zodat de Meta-cijfers nu al vers zijn (en de aanroep getest is).
  execute (select command from cron.job where jobname = 'meta-sync-ochtend');
end $$;

-- ─── Controle (laat geen namen of sleutels zien) ────────────────────
select jobname, schedule, active from cron.job order by jobname;
select jsonb_pretty(leadketen_poort((select v from bot_config where k = 'inbox_secret'))) as poort;
select (leadrapport((select v from bot_config where k = 'inbox_secret')) -> 'per_am') as gisteren_per_am;
select (leadrapport((select v from bot_config where k = 'inbox_secret')) -> 'funnel' -> 'vier_weken') as funnel_4_weken;
