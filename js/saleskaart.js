/* ═══════════════════════════════════════════════════════════════
   SALES — VERKOOPKAART (tab "Kaart" in Sales)

   Tjeerd, 16 dec 2026: "een soort Google Maps-kaart waarin we kunnen zien
   welke bedrijven openstaande vacatures hebben, welke productie of
   logistiek … maar voornamelijk welke we gebeld hebben en welke niet, met
   kleuren. Dat we daar een werkwijze in vinden en elke dag gewoon afbellen.
   Dat gebeurt nu te weinig."

   Hoort bij de module Sales (eigenaar: js/sales.js + css/sales.css).
   js/sales.js laadt dit bestand pas als je de tab Kaart opent (of als er
   een opvolging op een koud bedrijf staat) en geeft een klein api-object
   mee met zijn radar- en opvolghelpers, zodat er één waarheid blijft over
   radarrijen, contactpersonen, opvolgingen en "naar lead".

   WAT ER OP DE KAART STAAT — één stip per bedrijf, samengevoegd op naam:
     · Leadradar-rijen (werven nu)            bron: crm_leadradar
     · Relaties in de pijplijn en klanten     bron: clients
     · Koude bedrijven (nooit benaderd)       bron: crm_bedrijven
                                              (zie supabase/saleskaart.sql)
     · Beschikbare kandidaten per woonplaats  bron: candidates

   KLEUR EN VORM = BELSTATUS. Oranje vol = nog nooit gebeld, oranje hol =
   lang geleden (weer bellen), groen = onlangs gebeld, vaag = vandaag al
   gedaan. Vorm én kleur, zodat het ook met kleurenblindheid leesbaar is
   (review 16 dec). Een donkere ring om de stip = werft nu.

   BELRONDE (rechts, op de telefoon het standaardbeeld). Volgorde op wat
   verkoopt (routines/lessen.md: een beslisser met naam schuift door, koud
   bellen zonder naam zelden):
     1. opvolgingen die vandaag of eerder moesten (uit Opvolgingen)
     2. werft nu én beslisser bekend   3. beslisser bekend
     4. werft nu                        5. nooit gebeld, binnen 30 km
     6. de rest van wat nog gebeld moet, daarna wat al gebeld is
   Gebeld gaat via CRM.salesmeter: telt mee voor het dagdoel, maakt de
   nabeltaak en sluit de opvolging waar je vandaan belde.

   KOUDE BEDRIJVEN gaan dezelfde weg als de Leadradar: geen gehoor en
   receptie blijven op het koude bedrijf (poging 1-3, nabeltaak), pas een
   echt gesprek maakt er een lead van. Zo loopt de pijplijn niet vol met
   onbeantwoorde nummers (les van 27 okt: 91 van 105 radarleads bleven op
   Lead hangen).

   BESLISSER. Bij "receptie" vraagt salesmeter de naam van de beslisser; die
   staat in de belregel ("— beslisser: Jan, ops-manager"). De kaart leest
   hem terug, zodat er de volgende keer "Vraag naar Jan" staat.

   LIVE. Bij een realtime-wijziging tekent core heel Sales opnieuw; op deze
   tab niet (sales.js zet herlaadBijSync uit), want dan zou de kaart bij elk
   belletje van Daan opnieuw opbouwen en sluit je popup. De kaart kijkt zelf
   elke paar seconden of er iets veranderd is en tekent dan alleen de
   stippen en de lijst opnieuw, met de open popup erbij.

   LOCATIES. Volgorde: (1) lat/lng op de klant, (2) lat/lng op het koude
   bedrijf, (3) PDOK-adres op postcode + huisnummer, (4) de plaats uit
   CRM.PLAATSEN, (5) de plaats via PDOK. PDOK-uitkomsten worden per apparaat
   bewaard (localStorage), zodat het maar één keer gebeurt.
   ═══════════════════════════════════════════════════════════════ */
(function(){
'use strict';
const h = CRM.h;

const ALPHEN = [52.1131, 4.6408];
const OPSLAG = 'crm_saleskaart_v1';
const GEO_OPSLAG = 'crm_geo_v1';
const PDOK = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';
const TEGELS = 'https://service.pdok.nl/kadaster/brt-achtergrondkaart/wmts/v2_0/grijs/EPSG:3857/{z}/{x}/{y}.png';
const LF = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
const mobiel = () => window.matchMedia('(max-width:900px)').matches;

/* ─── Sectoren: afgeleid uit functies, branche of soort ──────────
   Volgorde telt: "productiemedewerker bakkerij" is food, "orderpicker
   kwekerij" is glastuinbouw. */
const SECTOREN = [
  {k:'food',      lbl:'Food',          re:/food|voeding|bakker|brood|kaas|zuivel|vlees|slager|\bvis\b|agf|groente|fruit|drank|brouwer|zoetwar|chocola|snack|koffie|meel|maaltijd/i},
  {k:'kassen',    lbl:'Glastuinbouw',  re:/\bkas\b|kassen|kweker|tuinbouw|horticultur|garden_centre|potplant|plant(en|s)\b|bloem|greenhouse|nursery|teelt|glastuin|paprika|tomaat|orchid/i},
  {k:'logistiek', lbl:'Logistiek',     re:/logist|orderpick|heftruck|reachtruck|magazijn|warehouse|distributie|transport|verlad|expeditie|koerier|chauffeur|groothandel|wholesal|opslag|fulfil|logistics|freight|courier|storage/i},
  {k:'techniek',  lbl:'Techniek',      re:/techni|monteur|metaal|staal|lasser|lassen|elektr|installat|onderhoud|engineering|\bcnc\b|draaier|frees|constructie|machinebouw|metal|welder|electric|plumb|hvac|mechanic/i},
  {k:'productie', lbl:'Productie',     re:/productie|operator|machine|fabriek|maakindustrie|verpakk|inpak|kunststof|plastic|assemblage|industri|manufactur|\bworks\b|chemie|drukkerij/i},
  {k:'bouw',      lbl:'Bouw',          re:/\bbouw|aannem|infra|grondverzet|beton|timmer|dakdek|stukadoor|schilder/i}
];
const SECTOR_LBL = Object.fromEntries(SECTOREN.map(s => [s.k, s.lbl]).concat([['overig','Overig']]));
function sectorVan(tekst){
  const t = String(tekst||'');
  for(const s of SECTOREN) if(s.re.test(t)) return s.k;
  return 'overig';
}

/* ─── Belstatus = kleur én vorm van de stip ──────────────────────
   vorm: vol | hol (rand in de kleur, wit binnen) | vaag (klein, doorzichtig) */
const BEL = [
  {k:'nooit',   lbl:'Nog nooit gebeld',        v:'--oranje', vorm:'vol'},
  {k:'lang',    lbl:'Lang geleden (> 2 mnd)',  v:'--oranje', vorm:'hol'},
  {k:'oud',     lbl:'2 weken – 2 maanden',     v:'--olive-l',vorm:'vol'},
  {k:'recent',  lbl:'Gebeld, < 2 weken',       v:'--olive',  vorm:'vol'},
  {k:'vandaag', lbl:'Vandaag gebeld',          v:'--olive',  vorm:'vaag'},
  {k:'warm',    lbl:'Afspraak of verder',      v:'--blue',   vorm:'vol'},
  {k:'klant',   lbl:'Klant',                   v:'--green',  vorm:'vol'},
  {k:'weg',     lbl:'Geen interesse',          v:'--muted',  vorm:'vaag'}
];
const BELK = Object.fromEntries(BEL.map(b => [b.k, b]));
const BEL_VOLGORDE = {nooit:0, lang:1, oud:2, recent:3, vandaag:4, warm:5, klant:6, weg:7};
const TE_BELLEN = ['nooit','lang','oud'];
/* Fases waarin je nog koud belt (zelfde lijst als js/salesmeter.js). */
const KOUD = (CRM.salesmeter && CRM.salesmeter.KOUDE_FASES) || ['Lead','Suspect','Prospect','In afwachting kennismaking'];

const LAGEN = [
  {k:'radar',    lbl:'Leadradar (werft nu)'},
  {k:'pijplijn', lbl:'Relaties in de pijplijn'},
  {k:'koud',     lbl:'Koude bedrijven'},
  {k:'klant',    lbl:'Klanten'},
  {k:'weg',      lbl:'Geen interesse / genegeerd'}
];

/* Koude statussen die op de kaart horen. in_crm telt alleen nog als
   locatiebron voor de relatie die eruit voortkwam (zie bouwPunten). */
const KOUD_TONEN = ['nieuw','nog_niet_bekeken','geen_signaal','receptie_bellen','net_niet','twijfel','klantkans'];
/* Telecommunicatiewet: eenmanszaak en vof niet ongevraagd bellen. */
const NIET_BELLEN_RV = /eenmanszaak|v\.?\s?o\.?\s?f\b|vennootschap onder firma|maatschap/i;

/* ─── Filters onthouden (per apparaat) ───────────────────────── */
const STD = {
  lagen:{radar:true, pijplijn:true, koud:true, klant:false, weg:false},
  kand:false, pool:'beschikbaar',
  sectoren:[], bel:[], werftNu:false, mijn:false, straal:60, zoek:'',
  inBeeld:true, view:null, focus:null, filtersOpen:false, mob:'lijst'
};
const kopie = o => JSON.parse(JSON.stringify(o));
function laadF(){
  try{
    const r = JSON.parse(localStorage.getItem(OPSLAG) || 'null');
    if(!r) return kopie(STD);
    return Object.assign(kopie(STD), r, {lagen:Object.assign({}, STD.lagen, r.lagen||{})});
  }catch(e){ return kopie(STD); }
}
let F = laadF();
const bewaarF = () => { try{ localStorage.setItem(OPSLAG, JSON.stringify(F)); }catch(e){} };

/* ─── Geocache ───────────────────────────────────────────────── */
let GEO = (() => { try{ return JSON.parse(localStorage.getItem(GEO_OPSLAG) || '{}') || {}; }catch(e){ return {}; } })();
const bewaarGeo = () => { try{ localStorage.setItem(GEO_OPSLAG, JSON.stringify(GEO)); }catch(e){} };
const wachtrij = new Map();          // sleutel → {type, q, plaats}
let geoBezig = false, geoTeller = 0;
const GEO_MAX = 400;                 // per sessie, PDOK is gratis maar we zijn netjes

const norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim();

function geoVraag(type, q, plaats){
  const sleutel = type + ':' + norm(q);
  if(Object.prototype.hasOwnProperty.call(GEO, sleutel)) return GEO[sleutel] || null;
  if(geoTeller < GEO_MAX && !wachtrij.has(sleutel)) wachtrij.set(sleutel, {type, q, plaats});
  return null;
}
async function geoZoek({type, q, plaats}){
  const r = await fetch(PDOK + '?rows=1&fl=centroide_ll,woonplaatsnaam&fq=type:' + type + '&q=' + encodeURIComponent(q));
  if(!r.ok) throw new Error('PDOK ' + r.status);
  const d = await r.json();
  const doc = d && d.response && d.response.docs && d.response.docs[0];
  if(!doc || !doc.centroide_ll) return 0;
  /* Liever geen punt dan een fout punt: de gevonden plaats moet kloppen. */
  const gezocht = norm(plaats), gevonden = norm(doc.woonplaatsnaam);
  if(gezocht && gevonden && gevonden !== gezocht && !gevonden.includes(gezocht) && !gezocht.includes(gevonden)) return 0;
  const m = String(doc.centroide_ll).match(/POINT\(([\d.]+)\s+([\d.]+)\)/);
  return m ? [Number(m[2]), Number(m[1])] : 0;
}
async function geoVerwerk(){
  if(geoBezig || !wachtrij.size) return;
  geoBezig = true;
  const taken = Array.from(wachtrij.entries()).slice(0, 60);
  taken.forEach(([k]) => wachtrij.delete(k));
  let i = 0;
  const werker = async () => {
    while(i < taken.length){
      const [sleutel, t] = taken[i++];
      geoTeller++;
      try{ GEO[sleutel] = await geoZoek(t); }
      catch(e){ /* netwerkfout: niet bewaren, volgende keer opnieuw */ }
    }
  };
  await Promise.all([werker(), werker(), werker(), werker()]);
  bewaarGeo();
  geoBezig = false;
  if(K && K.levend()) teken();
  if(wachtrij.size && geoTeller < GEO_MAX) setTimeout(geoVerwerk, 300);
}

/* Plaatsnaam → coördinaat uit de vaste tabel (dezelfde als Sourcing). */
function plaatsCoord(naam){
  const ruw = String(naam||'').split(/[,;/]/)[0].trim();
  if(!ruw) return null;
  let s = CRM.plaatsSleutel(ruw);
  if(!s) return null;
  if(!CRM.PLAATSEN[s] && CRM.PLAATS_ALIAS && CRM.PLAATS_ALIAS[s]) s = CRM.PLAATS_ALIAS[s];
  return CRM.PLAATSEN[s] || geoVraag('woonplaats', ruw, ruw);
}

/* Kleine vaste verschuiving voor stippen op plaatsniveau. */
function hash(s){ let x = 0; for(const c of String(s)) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x); }
function spreid(ll, sleutel){
  const n = hash(sleutel), hoek = (n % 360) * Math.PI / 180, r = 0.003 + (n % 97) / 97 * 0.009;
  return [ll[0] + Math.cos(hoek) * r, ll[1] + Math.sin(hoek) * r * 1.6];
}

const R_AARDE = 6371, rad = d => d * Math.PI / 180;
function km(a, b){
  if(!a || !b) return null;
  const dLat = rad(b[0]-a[0]), dLon = rad(b[1]-a[1]);
  const x = Math.sin(dLat/2)**2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon/2)**2;
  return 2 * R_AARDE * Math.asin(Math.sqrt(x));
}

/* ─── Koude bedrijven (crm_bedrijven) ────────────────────────── */
let koud = [], koudStatus = '';      // '' | laden | ok | mist | fout
let koudLaden = null, koudKanaal = null;
function laadKoud(force){
  if(!force && (koudStatus === 'ok' || koudStatus === 'mist')) return Promise.resolve();
  if(koudLaden) return koudLaden;
  koudLaden = (async () => {
    koudStatus = 'laden';
    if(CRM.demo){ koud = demoKoud(); koudStatus = 'ok'; return; }
    try{
      const alles = [];
      for(let van = 0; van < 20000; van += 1000){
        const r = await CRM.sb.from('crm_bedrijven').select('*').order('id').range(van, van + 999);
        if(r.error){
          koudStatus = /does not exist|schema cache|relation/i.test(r.error.message||'') ? 'mist' : 'fout';
          if(koudStatus === 'fout') console.warn('Laden crm_bedrijven', r.error);
          koud = []; return;
        }
        alles.push(...(r.data||[]));
        if(!r.data || r.data.length < 1000) break;
      }
      koud = alles; koudStatus = 'ok';
      koudLive();
    }catch(e){ console.warn('Laden crm_bedrijven', e); koud = []; koudStatus = 'fout'; }
  })().finally(() => { koudLaden = null; });
  return koudLaden;
}
/* "Niet relevant" of een belpoging van een collega meteen zien. */
function koudLive(){
  if(CRM.demo || koudKanaal || !CRM.sb || !CRM.sb.channel) return;
  try{
    koudKanaal = CRM.sb.channel('crm-bedrijven')
      .on('postgres_changes', {event:'*', schema:'public', table:'crm_bedrijven'}, p => {
        if(p.eventType === 'DELETE'){ const id = p.old && p.old.id; koud = koud.filter(b => b.id !== id); }
        else if(p.new && p.new.id != null){
          const b = koud.find(x => x.id === p.new.id);
          if(b) Object.assign(b, p.new); else koud.push(p.new);
        }
      }).subscribe();
  }catch(e){ console.warn('Live crm_bedrijven', e); }
}
function demoKoud(){
  const rij = (naam, plaats, sector, tel) => {
    const ll = plaatsCoord(plaats);
    return {id:'bd_demo_' + hash(naam), naam, plaats, sector, telefoon:tel, website:'',
            lat: ll ? ll[0] + ((hash(naam) % 50) - 25) / 4000 : null,
            lng: ll ? ll[1] + ((hash(naam + 'x') % 50) - 25) / 2500 : null,
            status:'nog_niet_bekeken', bron:'demo'};
  };
  return [
    rij('Metaalbewerking Hazerswoude', 'Hazerswoude-Dorp', 'techniek', '0172 555 101'),
    rij('Rijnland Verpakkingen', 'Alphen aan den Rijn', 'productie', '0172 555 102'),
    rij('Kwekerij Het Groene Hart', 'Boskoop', 'kassen', '0172 555 103'),
    rij('Distributiecentrum Gouwe', 'Waddinxveen', 'logistiek', '0182 555 104'),
    rij('Bakkerij Bodegraafse Molen', 'Bodegraven', 'food', '0172 555 105'),
    rij('Kunststofspuiterij Leimuiden', 'Leimuiden', 'productie', '0172 555 106'),
    rij('Transportbedrijf Zoeterwoude', 'Zoeterwoude', 'logistiek', '071 555 107'),
    rij('Installatietechniek Nieuwkoop', 'Nieuwkoop', 'techniek', '0172 555 108'),
    rij('Potplantenkwekerij Aarlanderveen', 'Aarlanderveen', 'kassen', '0172 555 109'),
    rij('Vleesverwerking Woerden', 'Woerden', 'food', '0348 555 110'),
    rij('Groothandel Kaag & Braassem', 'Roelofarendsveen', 'logistiek', '071 555 111'),
    rij('Machinefabriek Gouda-Noord', 'Gouda', 'techniek', '0182 555 112'),
    rij('Snackproductie Leiderdorp', 'Leiderdorp', 'food', '071 555 113'),
    rij('Orchideeënkwekerij Bleiswijk', 'Bleiswijk', 'kassen', '010 555 114'),
    rij('Palletfabriek Zwammerdam', 'Zwammerdam', 'productie', '0172 555 115')
  ].filter(r => r.lat);
}
async function koudBijwerken(b, velden){
  Object.assign(b, velden);
  if(CRM.demo) return true;
  const {error} = await CRM.sb.from('crm_bedrijven').update(Object.assign({bijgewerkt:new Date().toISOString()}, velden)).eq('id', b.id);
  if(error){ CRM.fout('Bijwerken mislukt', error); return false; }
  return true;
}
/* Alleen een exacte naam telt als "staat al in het CRM": een losse
   deelmatch ("Bakker" ↔ "Bakkerij X") zou de stip van een klant verplaatsen
   of je naar de verkeerde relatie sturen (data-review 16 dec). */
const klantExact = naam => { const n = CRM.normKlant(naam); return n ? (CRM.state.clients||[]).find(k => CRM.normKlant(k.naam) === n) || null : null; };

/* Koud bedrijf → Lead in de pijplijn (alleen na een echt gesprek of "→ Lead"). */
async function koudNaarLead(b){
  const bestaand = klantExact(b.naam);
  if(bestaand){ await koudBijwerken(b, {status:'in_crm'}); return bestaand.naam; }
  const vandaag = CRM.todayISO();
  const rij = {
    naam:b.naam, fase:'Lead', eigenaar:CRM.me(), branche:SECTOR_LBL[b.sector] || '',
    locatie:String(b.plaats||'').trim(), aangemaakt:vandaag, fase_sinds:vandaag, laatst_contact:null,
    telefoon:b.telefoon||'', email:'', website:b.website||'',
    note:`Gevonden op de verkoopkaart (koud bedrijf${b.bron ? ', bron ' + b.bron : ''}).`
  };
  CRM.state.clients.push(rij);
  if(!CRM.demo){
    /* insert, geen upsert: een upsert op naam kan een relatie van een
       collega overschrijven als de eigen lijst net achterloopt. */
    let {error} = await CRM.sb.from('clients').insert(rij);
    if(error && /aangemaakt/i.test(error.message||'')){
      const zonder = Object.assign({}, rij); delete zonder.aangemaakt;
      ({error} = await CRM.sb.from('clients').insert(zonder));
    }
    if(error){
      CRM.state.clients.pop();
      if(String(error.code) === '23505'){ await koudBijwerken(b, {status:'in_crm'}); return b.naam; }
      CRM.fout('Lead opslaan mislukt', error); return null;
    }
  }
  CRM.logActiviteit('klant', b.naam, 'systeem', 'Toegevoegd vanaf de verkoopkaart (koud bedrijf)');
  await koudBijwerken(b, {status:'in_crm'});
  return b.naam;
}
/* Gebeld-context voor een koud bedrijf: zelfde route als een radarrij
   (opRadar), zodat geen gehoor/receptie op het koude bedrijf blijft. */
function koudCtx(b, taakId){
  return {naam:b.naam, telefoon:b.telefoon||'', taakId,
    radar:{id:b.id, opRadar:true,
      naarKlant: () => koudNaarLead(b),
      negeer: reden => koudBijwerken(b, {status:'genegeerd', notitie:[reden, b.notitie].filter(Boolean).join(' · ')})}};
}

/* ─── Belgeschiedenis: laatste belletje en beslisser per bedrijf ── */
const isBel = a => a.soort === 'bel' || (a.soort === 'notitie' && /^\s*(gespreksverslag|gebeld)\b/i.test(a.tekst||''));
function belIndex(){
  const laatst = new Map(), besl = new Map();
  const ctKlant = new Map((CRM.state.contacten||[]).map(c => [String(c.id), c.klant]));
  for(const a of (CRM.state.activiteiten||[])){
    if(!isBel(a)) continue;
    let s = null;
    if(a.entiteit === 'klant') s = 'k:' + CRM.normKlant(a.ref);
    else if(a.entiteit === 'contact'){ const k = ctKlant.get(String(a.ref)); if(k) s = 'k:' + CRM.normKlant(k); }
    else if(a.entiteit === 'radar') s = 'r:' + a.ref;
    if(!s) continue;
    const v = laatst.get(s);
    if(!v || String(a.op) > String(v.op)) laatst.set(s, a);
    const m = String(a.tekst||'').match(/beslisser:\s*(.+)$/i);
    if(m && m[1].trim()){
      const b = besl.get(s);
      if(!b || String(a.op) > String(b.op)) besl.set(s, {naam:m[1].trim().replace(/[.\s]+$/, ''), op:a.op});
    }
  }
  return {laatst, besl};
}
const lokaalDag = op => { const d = new Date(op); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };

/* ─── Kandidaten per woonplaats ──────────────────────────────── */
function kandGroepen(){
  const weg = c => !!(CRM.kandVerwijder && CRM.kandVerwijder.isGeanonimiseerd && CRM.kandVerwijder.isGeanonimiseerd(c));
  const inPool = c => F.pool === 'voorraad'
    ? (CRM.klaarOmVoorTeStellen(c) || CRM.isBeschikbaar(c)) : CRM.isBeschikbaar(c);
  const groepen = new Map();
  CRM.kandidaten().forEach(c => {
    if(weg(c) || !inPool(c) || !c.woonplaats) return;
    const ll = plaatsCoord(c.woonplaats); if(!ll) return;
    const s = ll[0].toFixed(3) + ',' + ll[1].toFixed(3);
    let g = groepen.get(s);
    if(!g) groepen.set(s, g = {ll, plaats:String(c.woonplaats).trim(), leden:[]});
    g.leden.push(c);
  });
  return Array.from(groepen.values());
}

/* ─── Alle bedrijven samenvoegen tot punten ──────────────────── */
function bouwPunten(){
  const per = new Map();
  const nieuw = (sleutel, naam) => {
    let p = per.get(sleutel);
    if(!p) per.set(sleutel, p = {id:sleutel, naam, klant:null, radar:[], koud:null, taken:[]});
    return p;
  };
  (CRM.state.clients||[]).forEach(k => {
    const n = CRM.normKlant(k.naam); if(!n) return;
    nieuw('k:' + n, k.naam).klant = k;
  });
  /* Radar: dezelfde koppeling als de tab Leadradar (radarKlant). */
  const klantSleutel = naam => { const k = api.radarKlant(naam); return k ? 'k:' + CRM.normKlant(k.naam) : null; };
  api.radar().forEach(r => {
    if(!r.bedrijf) return;
    const s = klantSleutel(r.bedrijf) || ('r:' + (CRM.normKlant(r.bedrijf) || r.id));
    nieuw(s, r.bedrijf).radar.push(r);
  });
  /* Koud: alleen op exacte naam samenvoegen. in_crm hangt alleen nog als
     locatiebron aan de relatie die eruit voortkwam, nooit als eigen stip. */
  koud.forEach(b => {
    const st = b.status || 'nieuw';
    if(!b.naam || NIET_BELLEN_RV.test(b.rechtsvorm||'')) return;
    const n = CRM.normKlant(b.naam);
    const s = per.has('k:' + n) ? 'k:' + n : per.has('r:' + n) ? 'r:' + n : null;
    if(st === 'in_crm'){ if(s && !per.get(s).koud) per.get(s).koud = b; return; }
    if(!KOUD_TONEN.includes(st) && st !== 'genegeerd') return;
    const p = nieuw(s || 'b:' + (n || b.id), b.naam);
    if(!p.koud) p.koud = b;
  });

  /* Open opvolgingen (de lijst van de tab Opvolgingen) aan hun bedrijf. */
  const radarNaarPunt = new Map(), koudNaarPunt = new Map();
  per.forEach(p => { p.radar.forEach(r => radarNaarPunt.set(String(r.id), p)); if(p.koud) koudNaarPunt.set(String(p.koud.id), p); });
  (api.opvolgingen ? api.opvolgingen() : []).forEach(t => {
    const p = (t.radarId && radarNaarPunt.get(String(t.radarId)))
           || (t.koudId && koudNaarPunt.get(String(t.koudId)))
           || (t.klantNaam && per.get('k:' + CRM.normKlant(t.klantNaam)));
    if(p) p.taken.push(t);
  });

  const {laatst, besl} = belIndex();
  const vandaag = CRM.todayISO();
  const grensWerft = Date.now() - 45 * 86400000;
  const uit = [];
  per.forEach(p => {
    const k = p.klant;
    const radarLeven = p.radar.filter(r => (r.status||'nieuw') !== 'genegeerd');
    p.werftNu = radarLeven.some(r => new Date(r.laatst_gezien || r.gevonden_op || 0).getTime() >= grensWerft);
    p.vacatures = Math.max(0, ...radarLeven.map(r => Number(r.vacatures)||0));
    p.functies = Array.from(new Set(radarLeven.flatMap(r => String(r.functies||'').split(/\s*,\s*/)).filter(Boolean))).slice(0, 4).join(', ');
    p.url = (radarLeven.find(r => /^https?:\/\//i.test(r.url||'')) || {}).url || '';
    p.plaats = (k && k.locatie) || (p.radar[0] && String(p.radar[0].plaats||'').split(',')[0].trim()) || (p.koud && p.koud.plaats) || '';
    p.sector = (p.koud && p.koud.sector) || sectorVan([k && k.branche, p.functies, p.naam, p.koud && (p.koud.soort || '')].join(' '));

    /* Laatste belletje en laatst genoemde beslisser, over alle bronnen. */
    const sleutels = [k ? 'k:' + CRM.normKlant(k.naam) : 'k:' + CRM.normKlant(p.naam)]
      .concat(p.radar.map(r => 'r:' + r.id), p.koud ? ['r:' + p.koud.id] : []);
    const nieuwste = m => sleutels.map(s => m.get(s)).filter(Boolean).sort((a,b) => String(b.op).localeCompare(String(a.op)))[0] || null;
    p.laatst = nieuwste(laatst);
    const uk = p.laatst && p.laatst.extra && p.laatst.extra.uitkomst;
    const c = contactVan(p);
    p.contact = c;
    const bs = nieuwste(besl);
    p.beslisser = (c && c.naam) ? c.naam + (c.functie ? ' (' + c.functie + ')' : '') : (bs ? bs.naam : '');
    p.beslisserBron = (c && c.naam) ? 'contact' : bs ? 'receptie' : '';

    /* Laag en belstatus. */
    const fase = k ? (k.fase || 'Lead') : '';
    const koudWeg = p.koud && p.koud.status === 'genegeerd';
    const allesGenegeerd = !k && !radarLeven.length && (!p.koud || koudWeg) && (p.radar.length || p.koud);
    if(k && CRM.SALES_KLANT.includes(fase)){ p.laag = 'klant'; p.bel = 'klant'; }
    else if(allesGenegeerd || uk === 'geen_interesse'){ p.laag = 'weg'; p.bel = 'weg'; }
    else if(k){ p.laag = 'pijplijn'; }
    else if(p.radar.length){ p.laag = 'radar'; }
    else { p.laag = 'koud'; }
    if(!p.bel){
      if(k && !KOUD.includes(fase) && fase !== 'Project uitgesteld') p.bel = 'warm';
      else if(!p.laatst) p.bel = 'nooit';
      else {
        const dagen = (Date.now() - new Date(p.laatst.op).getTime()) / 86400000;
        p.bel = lokaalDag(p.laatst.op) === vandaag ? 'vandaag' : dagen <= 14 ? 'recent' : dagen <= 60 ? 'oud' : 'lang';
      }
    }
    p.fase = fase || (p.laag === 'radar' ? 'Leadradar' : p.laag === 'koud' ? 'Koud bedrijf' : '');
    p.poging = p.laatst && p.laatst.extra && p.laatst.extra.poging ? Number(p.laatst.extra.poging) : 0;

    /* Opvolging die vandaag of eerder moest. */
    p.taak = p.taken.filter(t => t.datum && t.datum <= vandaag).sort((a,b) => String(a.datum).localeCompare(String(b.datum)))[0]
          || p.taken.sort((a,b) => String(a.datum||'9').localeCompare(String(b.datum||'9')))[0] || null;
    p.opvolg = !!(p.taak && p.taak.datum && p.taak.datum <= vandaag && p.laag !== 'klant' && p.laag !== 'weg');

    /* Locatie. */
    let ll = null, precisie = 'plaats';
    const b = p.koud;
    if(k && k.lat != null && k.lng != null){ ll = [Number(k.lat), Number(k.lng)]; precisie = 'adres'; }
    if(!ll && b && b.lat != null && b.lng != null){ ll = [Number(b.lat), Number(b.lng)]; precisie = 'adres'; }
    if(!ll && k && k.postcode){
      const huisnr = (String(k.adres||'').match(/\b(\d+)\s*[a-z]?\b/i) || [])[1] || '';
      const g = geoVraag('adres', String(k.postcode).replace(/\s+/g,'') + (huisnr ? ' ' + huisnr : ''), k.plaats || k.locatie || '');
      if(g){ ll = g; precisie = huisnr ? 'adres' : 'postcode'; }
    }
    if(!ll){ const g = plaatsCoord(p.plaats); if(g) ll = spreid(g, p.id); }
    p.ll = ll; p.precisie = precisie;
    p.km = ll ? km(ALPHEN, ll) : null;
    p.telefoon = telefoonVan(p);
    uit.push(p);
  });
  return uit;
}

function hoofdContact(klantNaam){
  const cts = (CRM.state.contacten||[]).filter(c => c.klant === klantNaam);
  return cts.find(c => c.hoofd && c.telefoon) || cts.find(c => c.telefoon) || cts.find(c => c.hoofd) || cts[0] || null;
}
function contactVan(p){
  if(p.klant){ const c = hoofdContact(p.klant.naam); if(c) return {naam:c.naam, functie:c.functie||'', telefoon:c.telefoon||'',
    email:c.email||'', linkedin:c.linkedin||'', id:c.id}; }
  for(const r of p.radar){ const c = api.contactUitRadar(r); if(c) return c; }
  return null;
}
function telefoonVan(p){
  const c = p.contact;
  if(c && c.telefoon) return c.telefoon;
  if(p.klant && p.klant.telefoon) return p.klant.telefoon;
  for(const r of p.radar){ const t = api.radarTelefoon(r); if(t) return t; }
  return (p.koud && p.koud.telefoon) || '';
}

/* ─── Filteren en sorteren ───────────────────────────────────── */
function zichtbaar(p){
  if(!p.ll) return false;
  if(!F.lagen[p.laag]) return false;
  if(F.sectoren.length && !F.sectoren.includes(p.sector)) return false;
  if(F.bel.length && !F.bel.includes(p.bel)) return false;
  if(F.werftNu && !p.werftNu) return false;
  if(F.mijn && p.klant && !CRM.isVanMij(p.klant)) return false;
  const midden = F.focus ? F.focus.ll : ALPHEN;
  const straal = F.focus ? F.focus.km : F.straal;
  if(straal && km(midden, p.ll) > straal) return false;
  if(F.zoek){
    const q = norm(F.zoek);
    if(!norm(`${p.naam} ${p.plaats} ${p.functies}`).includes(q)) return false;
  }
  return true;
}
/* Wie bel je eerst? Zie de kop van dit bestand. */
function rang(p){
  if(p.opvolg) return 0;
  if(!TE_BELLEN.includes(p.bel)) return 10 + BEL_VOLGORDE[p.bel];
  if(p.werftNu && p.beslisser) return 1;
  if(p.beslisser) return 2;
  if(p.werftNu) return 3;
  if(p.bel === 'nooit' && p.km != null && p.km <= 30) return 4;
  return 5;
}
function sorteer(a, b){
  return (a._rang - b._rang)
    || (a.opvolg && b.opvolg ? String(a.taak.datum).localeCompare(String(b.taak.datum)) : 0)
    || (BEL_VOLGORDE[a.bel] - BEL_VOLGORDE[b.bel])
    || (!!b.telefoon - !!a.telefoon)
    || ((b._kand||0) - (a._kand||0))
    || (a.laatst && b.laatst ? String(a.laatst.op).localeCompare(String(b.laatst.op)) : 0)
    || ((b.vacatures||0) - (a.vacatures||0))
    || ((a._afst ?? 999) - (b._afst ?? 999));
}

/* ─── Weergave ───────────────────────────────────────────────── */
let api = null;           // gezet door sales.js (zetApi / render)
let K = null;             // {map, laag, kandLaag, focusLaag, markers, el, levend()}
let punten = [];
let wachter = null, handtekening = '';

function kleuren(){
  const css = getComputedStyle(document.documentElement);
  const v = n => css.getPropertyValue(n).trim() || '#5b6544';
  const uit = {};
  BEL.forEach(b => uit[b.k] = v(b.v));
  uit.ring = v('--ink'); uit.wit = '#ffffff'; uit.olive = v('--olive');
  return uit;
}
const dotHTML = (k, werft) => { const b = BELK[k] || BEL[0];
  return `<i class="sk-dot ${b.vorm}${werft ? ' werft' : ''}" style="--c:var(${b.v})" title="${h(b.lbl)}"></i>`; };

function aantalFilters(){
  return F.sectoren.length + F.bel.length + (F.mijn ? 1 : 0) + (F.kand ? 1 : 0)
    + LAGEN.filter(l => !!F.lagen[l.k] !== !!STD.lagen[l.k]).length;
}
function chipsHTML(){
  const knop = (attr, aan, inhoud, titel) =>
    `<button type="button" class="sk-chip" ${attr} aria-pressed="${aan}"${titel ? ` title="${h(titel)}"` : ''}>${inhoud}</button>`;
  return `
    <div class="sk-groep"><span class="sk-glbl">Laten zien</span>${
      LAGEN.map(l => knop(`data-sklaag="${l.k}"`, !!F.lagen[l.k], h(l.lbl))).join('')}${
      knop('data-skkand', !!F.kand, '<i class="sk-kdot"></i>Beschikbare kandidaten', 'Waar wonen beschikbare kandidaten? Bel bedrijven in de buurt met een kandidaat in de hand.')}${
      knop('data-skmijn', !!F.mijn, 'Alleen mijn relaties')}</div>
    <div class="sk-groep"><span class="sk-glbl">Sector</span>${
      SECTOREN.concat([{k:'overig', lbl:'Overig'}]).map(s => knop(`data-sksector="${s.k}"`, F.sectoren.includes(s.k), h(s.lbl))).join('')}</div>
    <div class="sk-groep"><span class="sk-glbl">Belstatus</span>${
      BEL.map(b => knop(`data-skbel="${b.k}"`, F.bel.includes(b.k), `${dotHTML(b.k)}${h(b.lbl)}`)).join('')}</div>`;
}
function filterKnopTekst(){ const n = aantalFilters(); return `Filters${n ? ` · <b>${n} aan</b>` : ''}`; }

function zetApi(a){ api = a; }

function render(el, apiVanSales){
  api = apiVanSales;
  stopWachter();
  if(K && K.map){ try{ K.map.remove(); }catch(e){} }
  K = null;
  el.innerHTML = `
    <div class="sk" data-mob="${F.mob === 'kaart' ? 'kaart' : 'lijst'}">
      <div class="sk-bar">
        <div class="seg sk-mobwissel" id="sk_mob">${['lijst','kaart'].map(m =>
          `<button type="button" data-m="${m}" class="${(F.mob||'lijst')===m?'on':''}">${m === 'lijst' ? 'Belronde' : 'Kaart'}</button>`).join('')}</div>
        <input type="search" class="sk-zoek" id="sk_zoek" placeholder="Zoek bedrijf of plaats" value="${h(F.zoek)}" aria-label="Zoek bedrijf of plaats">
        <div class="seg" id="sk_straal" title="Afstand rond Alphen aan den Rijn">${[20,40,60,0].map(s =>
          `<button type="button" data-s="${s}" class="${F.straal===s?'on':''}">${s ? s + ' km' : 'Alles'}</button>`).join('')}</div>
        <button type="button" class="sk-chip" id="sk_werft" aria-pressed="${F.werftNu}">Alleen wie nu werft</button>
        <button type="button" class="sk-chip" id="sk_filterknop" aria-expanded="${!!F.filtersOpen}">${filterKnopTekst()}</button>
        <button type="button" class="sk-chip" id="sk_werkwijze">Werkwijze</button>
        <span class="spacer"></span>
      </div>
      <div class="sk-filters" id="sk_filters"${F.filtersOpen ? '' : ' hidden'}>
        <div id="sk_chips">${chipsHTML()}</div>
        <div class="sk-fvoet"><button type="button" class="btn ghost sm" id="sk_wis">Filters wissen</button></div>
      </div>
      <div class="note warn sk-melding" id="sk_melding" hidden></div>
      <div class="sk-main">
        <div class="card sk-kaartwrap"><div class="sk-kaart" id="sk_map">${CRM.ui.laden('Kaart laden…')}</div></div>
        <aside class="card sk-lijst">
          <div class="sk-lkop">
            <div><b>Belronde</b> <span class="meta" id="sk_telling"></span></div>
            <div class="sk-teller" id="sk_teller"></div>
            <div class="sk-blokbalk" id="sk_blokbalk"></div>
            <label class="sk-inbeeld"><input type="checkbox" id="sk_inbeeld"${F.inBeeld?' checked':''}> Lijst volgt de kaart</label>
            <div class="note info sk-focus" id="sk_focus" hidden></div>
          </div>
          <div class="sk-rijen" id="sk_rijen">${CRM.ui.laden('Bedrijven laden…')}</div>
        </aside>
      </div>
      <div class="meta sk-noot" id="sk_noot"></div>
    </div>`;
  bindBalk(el);
  start(el);
}

async function laadLeaflet(){
  if(window.L && window.L.map) return window.L;
  if(!document.getElementById('leaflet-css')){
    const l = document.createElement('link');
    l.id = 'leaflet-css'; l.rel = 'stylesheet'; l.href = LF + 'leaflet.min.css';
    document.head.appendChild(l);
  }
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LF + 'leaflet.min.js'; s.onload = res;
    s.onerror = () => rej(new Error('de kaartbibliotheek is niet bereikbaar (geen internet?)'));
    document.head.appendChild(s);
  });
  return window.L;
}

async function start(el){
  const kaartEl = el.querySelector('#sk_map');
  const levend = () => el.isConnected && !!el.querySelector('#sk_map');
  let L = null;
  const [lf] = await Promise.allSettled([laadLeaflet(), api.laadRadar(), laadKoud()]);
  if(!levend()) return;
  if(lf.status === 'fulfilled') L = lf.value;
  else kaartEl.innerHTML = `<div class="note warn" style="margin:14px">De kaart kon niet geladen worden — ${h(lf.reason && lf.reason.message || 'onbekende fout')}. De belronde werkt wel.</div>`;

  K = {L, map:null, el, renderer:null, markers:new Map(), openId:null, levend};
  if(L){
    kaartEl.innerHTML = '';
    /* Scrollen boven de kaart zoomt in en uit, zoals Google Maps (Tjeerd,
       16 dec 2026). Met Option/Ctrl of knijpen op het trackpad werkt het
       ook. Iets fijnere stappen, zodat één draai niet te ver springt. */
    const map = L.map(kaartEl, {preferCanvas:true, zoomControl:true, scrollWheelZoom:true,
      zoomSnap:0.5, zoomDelta:0.5, wheelPxPerZoomLevel:90});
    L.tileLayer(TEGELS, {maxZoom:19, minZoom:7, attribution:'Kaartgegevens &copy; <a href="https://www.kadaster.nl" target="_blank" rel="noopener">Kadaster</a>'})
      .on('tileerror', () => {}).addTo(map);
    if(F.view && F.view.c) map.setView(F.view.c, F.view.z || 10);
    else map.setView(ALPHEN, 10);
    Object.assign(K, {map, renderer:L.canvas({padding:0.4}),
      focusLaag:L.layerGroup().addTo(map), kandLaag:L.layerGroup().addTo(map), laag:L.layerGroup().addTo(map)});
    legenda(L, map);
    setTimeout(() => { try{ map.invalidateSize(); }catch(e){} }, 60);
    map.on('moveend', () => {
      F.view = {c:[map.getCenter().lat, map.getCenter().lng], z:map.getZoom()};
      bewaarF();
      if(F.inBeeld) tekenLijst();
    });
    map.on('popupopen', ev => { K.openId = ev.popup._skId || null; bindActies(ev.popup.getElement()); });
    map.on('popupclose', () => { K.openId = null; });
  }
  teken();
  startWachter();
}

function legenda(L, map){
  const ctl = L.control({position:'bottomleft'});
  ctl.onAdd = () => {
    const d = L.DomUtil.create('details', 'sk-legenda');
    if(!mobiel()) d.open = true;
    d.innerHTML = `<summary>Legenda</summary><div class="sk-lgrid">${
      BEL.map(b => `<span>${dotHTML(b.k)}${h(b.lbl)}</span>`).join('')}
      <span>${dotHTML('nooit', true)}Werft nu (ring)</span>
      <span><i class="sk-kdot"></i>Beschikbare kandidaten</span>
      <span><i class="sk-straalstreep"></i>Gekozen straal</span></div>`;
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    return d;
  };
  ctl.addTo(map);
}

/* Live zonder de kaart af te breken: kijk of de data veranderd is. */
function sig(){
  const s = CRM.state;
  const acts = s.activiteiten || [];
  const r = api ? api.radar() : [];
  return [acts.length, acts[0] && acts[0].op, (s.clients||[]).length,
    (s.clients||[]).reduce((n, k) => n + hash(k.fase||'') % 97, 0),
    (s.taken||[]).filter(t => !t.klaar).length, (s.contacten||[]).length,
    r.length, r.reduce((n, x) => n + hash(x.status||'') % 97, 0),
    koud.length, koud.reduce((n, b) => n + hash(b.status||'') % 97, 0)].join('|');
}
function startWachter(){
  stopWachter();
  handtekening = sig();
  wachter = setInterval(() => {
    if(!K || !K.levend()){ stopWachter(); return; }
    if(document.hidden) return;
    const nu = sig();
    if(nu !== handtekening){ handtekening = nu; teken(); }
  }, 3000);
}
function stopWachter(){ if(wachter){ clearInterval(wachter); wachter = null; } }

function markerStijl(p, C){
  const b = BELK[p.bel] || BEL[0], kleur = C[p.bel];
  const s = {renderer:K.renderer, radius:6, color:C.wit, weight:1.5, fillColor:kleur, fillOpacity:0.95};
  if(b.vorm === 'hol'){ Object.assign(s, {fillColor:C.wit, fillOpacity:1, color:kleur, weight:2.5}); }
  if(b.vorm === 'vaag'){ Object.assign(s, {radius:4.5, fillOpacity:0.35, color:kleur, weight:1}); }
  if(p.werftNu) s.radius += 1.5;
  return s;
}

function teken(){
  if(!K || !K.levend()) return;
  punten = bouwPunten();
  const midden = F.focus ? F.focus.ll : ALPHEN;
  const straal = F.focus ? F.focus.km : F.straal;
  const zicht = punten.filter(zichtbaar);
  const kg = F.kand || zicht.length < 400 ? kandGroepen() : [];
  K.kandGroepen = kg;
  zicht.forEach(p => {
    p._afst = km(midden, p.ll);
    p._rang = rang(p);
    p._kand = kg.reduce((n, g) => n + (km(g.ll, p.ll) <= 15 ? g.leden.length : 0), 0);
  });

  if(K.map){
    const {L} = K, C = kleuren();
    /* Onthouden vóór het opruimen: een stip weghalen sluit zijn popup. */
    const openId = K.openId;
    K.laag.clearLayers(); K.focusLaag.clearLayers(); K.kandLaag.clearLayers(); K.markers.clear();
    if(straal) L.circle(midden, {radius:straal * 1000, color:C.olive, weight:1, dashArray:'4 6', fill:false, interactive:false}).addTo(K.focusLaag);
    L.circleMarker(ALPHEN, {radius:4, color:C.ring, weight:2, fillColor:C.wit, fillOpacity:1, interactive:false}).addTo(K.focusLaag);
    /* Eerst de rustige stippen, de belangrijke erbovenop. */
    zicht.slice().sort((a, b) => sorteer(b, a)).forEach(p => {
      const s = markerStijl(p, C);
      /* Ring voor "werft nu" als losse cirkel: op een donkere stip zie je
         een donkere rand anders niet. */
      if(p.werftNu) L.circleMarker(p.ll, {renderer:K.renderer, radius:s.radius + 3.5, color:C.ring, weight:1.75, fill:false, interactive:false}).addTo(K.laag);
      const m = L.circleMarker(p.ll, s).bindPopup(() => popupHTML(p), {maxWidth:Math.min(320, window.innerWidth - 40), minWidth:220, autoPanPadding:[20, 20]});
      m.getPopup()._skId = p.id;
      m.addTo(K.laag);
      K.markers.set(p.id, m);
    });
    if(F.kand){
      kg.forEach(g => {
        L.marker(g.ll, {icon:L.divIcon({className:'sk-kand', html:`<span>${g.leden.length}</span>`, iconSize:[22,22]}), keyboard:false})
          .bindPopup(() => kandPopupHTML(g), {maxWidth:300})
          .addTo(K.kandLaag);
      });
    }
    /* De popup die open stond (bijv. tijdens een belletje van Daan) blijft open. */
    if(openId){ const m = K.markers.get(openId); if(m) m.openPopup(); }
  }

  /* Meldingen in gewone taal, bovenaan. */
  const melding = K.el.querySelector('#sk_melding');
  const tekst = koudStatus === 'mist' ? 'De koude bedrijven staan nog niet in het CRM. Dat is een eenmalige stap in de database (supabase/saleskaart.sql + de import). Tot die tijd zie je hier de Leadradar en je relaties.'
             : koudStatus === 'fout' ? 'De koude bedrijven konden niet geladen worden. Ververs de pagina om het opnieuw te proberen.' : '';
  if(melding){ melding.hidden = !tekst; melding.textContent = tekst; }
  const zonder = punten.filter(p => !p.ll && F.lagen[p.laag]).length;
  const nootEl = K.el.querySelector('#sk_noot');
  if(nootEl) nootEl.textContent = zonder ? `${zonder} bedrijf${zonder===1?'':'en'} zonder herkende locatie staan niet op de kaart${wachtrij.size || geoBezig ? ' (locaties worden nog opgezocht…)' : ''}. Zet "Lijst volgt de kaart" uit om ze onderaan de belronde te zien.` : '';

  tekenFocus();
  tekenLijst();
  if(wachtrij.size) setTimeout(geoVerwerk, 50);
}

function tekenFocus(){
  const el = K && K.el.querySelector('#sk_focus'); if(!el) return;
  if(!F.focus){ el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `Bedrijven binnen ${F.focus.km} km van <b>${h(F.focus.naam)}</b>. <button type="button" class="btn ghost sm" data-skfocusuit>Terug naar Alphen</button>`;
  el.querySelector('[data-skfocusuit]').onclick = () => { F.focus = null; bewaarF(); teken(); };
}

/* Volgt de lijst de kaart? Op de telefoon in de stand "Belronde" is de
   kaart niet te zien, dan telt alleen de straal. */
const lijstVolgtKaart = () => F.inBeeld && K && K.map && !(mobiel() && F.mob !== 'kaart');

/* ─── Belblok ──────────────────────────────────────────────────
   Tjeerd, 17 dec 2026: "Doe er 20 per dag. Dat moet het uitgangspunt zijn.
   En die moet gewoon af zijn. Als dat niet af is, dan zijn we niet
   geslaagd." Daan vond "belblok" nog vaag. Daarom is het nu een stand:
   "Start belblok" en je krijgt één bedrijf tegelijk, met wie je vraagt en
   wat je zegt. Na "Gebeld" staat het volgende er vanzelf; bij 20 staat er
   "Belblok af". Het gebied ligt vast bij de start, zodat de kaart mag
   meeschuiven naar het bedrijf dat je belt zonder dat je lijst verandert. */
const blok = {aan:false, over:new Set(), gebied:null, huidig:null, doorna:false};

function belronde(){
  let lijst = punten.filter(zichtbaar);
  const gebied = blok.aan ? blok.gebied : (lijstVolgtKaart() ? K.map.getBounds() : null);
  /* Opvolgingen van vandaag blijven altijd staan, ook buiten beeld. */
  if(gebied) lijst = lijst.filter(p => p.opvolg || gebied.contains(p.ll));
  lijst.forEach(p => { if(p._rang == null) p._rang = rang(p); });
  return lijst.sort(sorteer);
}
/* Stand van de dag: aantal belletjes tegen het doel (20). */
function dagStand(wie){
  const t = CRM.salesmeter ? CRM.salesmeter.tel(wie) : null;
  const doel = t && t.doel ? t.doel.belDag : null;
  const n = t ? t.vandaag : 0;
  return {n, doel, af: !!doel && n >= doel};
}
const volgendeInBlok = lijst => lijst.find(p => p._rang < 10 && !blok.over.has(p.id)) || null;

function startBlok(){
  blok.aan = true; blok.over.clear(); blok.doorna = false; blok.huidig = null;
  blok.gebied = lijstVolgtKaart() ? K.map.getBounds() : null;
  if(mobiel() && F.mob !== 'lijst') wisselMob('lijst');
  tekenLijst();
  const r = K.el.querySelector('#sk_rijen'); if(r) r.scrollTop = 0;
}
function stopBlok(){
  blok.aan = false; blok.gebied = null; blok.huidig = null;
  tekenLijst();
}

function tekenLijst(){
  if(!K || !K.levend()) return;
  const rijenEl = K.el.querySelector('#sk_rijen'); if(!rijenEl) return;
  const lijst = belronde();
  const zonderPlek = !blok.aan && !lijstVolgtKaart() ? punten.filter(p => !p.ll && F.lagen[p.laag] && (!F.zoek || norm(p.naam).includes(norm(F.zoek)))) : [];
  const nooit = lijst.filter(p => p.bel === 'nooit').length;
  const werft = lijst.filter(p => p.werftNu).length;
  K.el.querySelector('#sk_telling').textContent = `${lijst.length} bedrijven · ${nooit} nooit gebeld · ${werft} werven nu`;
  tekenTeller();
  tekenBlokBalk();
  if(blok.aan){
    rijenEl.innerHTML = blokHTML(lijst);
    bindActies(rijenEl);
    bindRijKlik(rijenEl);
    bindBlok(rijenEl);
    /* De kaart schuift mee naar het bedrijf dat nu aan de beurt is. */
    const p = volgendeInBlok(lijst);
    if(p && p.id !== blok.huidig){
      blok.huidig = p.id;
      if(K.map && p.ll) K.map.setView(p.ll, Math.max(K.map.getZoom(), 12));
    }
    return;
  }
  if(!lijst.length && !zonderPlek.length){
    rijenEl.innerHTML = CRM.ui.leeg('Niets in beeld', lijstVolgtKaart() ? 'Zoom uit of schuif de kaart, of zet filters uit.' : 'Je filters verbergen alles.', '');
    return;
  }
  const groepen = [
    ['Eerst terugbellen', lijst.filter(p => p._rang === 0)],
    ['Te bellen', lijst.filter(p => p._rang > 0 && p._rang < 10)],
    ['Al gebeld of verder', lijst.filter(p => p._rang >= 10)],
    ['Zonder locatie', zonderPlek]
  ].filter(([, ps]) => ps.length);
  const MAX = 80;
  let n = 0;
  rijenEl.innerHTML = groepen.map(([lbl, ps]) => {
    const deel = ps.slice(0, Math.max(0, MAX - n)); n += deel.length;
    if(!deel.length) return '';
    return `<div class="sk-gkop">${h(lbl)} <span class="num">${ps.length}</span></div>` + deel.map(rijHTML).join('');
  }).join('') + (lijst.length + zonderPlek.length > MAX ? `<p class="meta sk-meer">Alleen de eerste ${MAX} staan hier. Zoom in op een gebied om de rest te zien.</p>` : '');
  bindActies(rijenEl);
  bindRijKlik(rijenEl);
}

function bindRijKlik(root){
  CRM.$$('[data-skga]', root).forEach(r => r.onclick = e => {
    if(e.target.closest('button,a,details,summary')) return;
    const p = punten.find(x => x.id === r.dataset.skga); if(!p || !p.ll || !K.map) return;
    if(mobiel() && F.mob !== 'kaart') wisselMob('kaart');
    K.map.setView(p.ll, Math.max(K.map.getZoom(), 13));
    const m = K.markers.get(p.id); if(m) setTimeout(() => m.openPopup(), 250);
  });
}

function blokHTML(lijst){
  const st = dagStand();
  if(st.af && !blok.doorna) return `<div class="sk-blok af">
    <div class="sk-bklaar">✓ Belblok af</div>
    <p>${st.n} van ${st.doel} gebeld. Deze dag is geslaagd.</p>
    <div class="sk-bknoppen"><button type="button" class="btn" data-skdoor>Door bellen</button>
      <button type="button" class="btn ghost" data-skstop>Stop belblok</button></div></div>`;
  const p = volgendeInBlok(lijst);
  if(!p) return `<div class="sk-blok">
    <p><b>Niets meer te bellen in dit gebied.</b></p>
    <p class="meta">Stop het belblok, schuif de kaart naar een ander gebied en start opnieuw.${
      blok.over.size ? ` Je hebt er ${blok.over.size} overgeslagen.` : ''}</p>
    <div class="sk-bknoppen">${blok.over.size ? '<button type="button" class="btn ghost" data-skopnieuw>Overgeslagen terugzetten</button>' : ''}
      <button type="button" class="btn" data-skstop>Stop belblok</button></div></div>`;
  const rest = lijst.filter(x => x._rang < 10 && !blok.over.has(x.id) && x !== p);
  const waarom = p.opvolg ? `Opvolging: ${p.taak.tekst || 'terugbellen'}`
    : p.werftNu ? `Werft nu${p.vacatures ? `: ${p.vacatures} vacature${p.vacatures===1?'':'s'}` : ''}${p.functies ? ' — ' + p.functies : ''}`
    : p.bel === 'nooit' ? 'Nog nooit gebeld' : laatstTekst(p);
  const nr = st.doel ? `Belletje ${Math.min(st.n + 1, st.doel)} van ${st.doel}` : `Belletje ${st.n + 1}`;
  return `<div class="sk-blok" data-skga="${h(p.id)}">
    <div class="sk-bnr">${h(nr)}</div>
    <div class="sk-bnaam">${h(p.naam)}</div>
    <div class="meta">${h([p.plaats, SECTOR_LBL[p.sector], p.fase].filter(Boolean).join(' · '))}</div>
    <div class="sk-bwaarom">${dotHTML(p.bel, p.werftNu)} ${h(waarom)}</div>
    ${p.laatst && !p.opvolg ? `<div class="meta">${h(laatstTekst(p))}</div>` : ''}
    ${belinfoHTML(p)}
    <div class="sk-bknoppen">
      ${p.telefoon ? `<a class="btn" href="${h(telHref(p.telefoon))}" data-skbelnu="${h(p.id)}">📞 Bel ${h(p.telefoon)}</a>`
        : `<a class="btn ghost" href="https://www.google.com/maps/search/${encodeURIComponent(p.naam + ' ' + (p.plaats||''))}" target="_blank" rel="noopener">Nummer zoeken ↗</a>`}
      <button type="button" class="btn${p.telefoon ? ' ghost' : ''}" data-skgebeld="${h(p.id)}">Gebeld: uitkomst</button>
      <button type="button" class="btn sub" data-skover="${h(p.id)}">Overslaan</button>
    </div>
  </div>
  ${rest.length ? `<div class="sk-gkop">Hierna <span class="num">${rest.length}</span></div>` + rest.slice(0, 5).map(rijHTML).join('') : ''}`;
}

function bindBlok(root){
  CRM.$$('[data-skover]', root).forEach(b => b.onclick = e => { e.stopPropagation(); blok.over.add(b.dataset.skover); tekenLijst(); });
  CRM.$$('[data-skdoor]', root).forEach(b => b.onclick = () => { blok.doorna = true; tekenLijst(); });
  CRM.$$('[data-skstop]', root).forEach(b => b.onclick = stopBlok);
  CRM.$$('[data-skopnieuw]', root).forEach(b => b.onclick = () => { blok.over.clear(); tekenLijst(); });
}

function tekenBlokBalk(){
  const el = K.el.querySelector('#sk_blokbalk'); if(!el) return;
  const st = dagStand();
  const stand = !st.doel ? '' : st.af ? `<span class="sk-bstand af">✓ Belblok af</span>`
    : `<span class="sk-bstand">Nog ${st.doel - st.n} te gaan, dan is je belblok af</span>`;
  el.innerHTML = `${stand}${blok.aan
    ? '<button type="button" class="btn sm ghost" data-skstop>Stop belblok</button>'
    : '<button type="button" class="btn sm" data-skstart>▶ Start belblok</button>'}`;
  const s1 = el.querySelector('[data-skstart]'); if(s1) s1.onclick = startBlok;
  const s2 = el.querySelector('[data-skstop]'); if(s2) s2.onclick = stopBlok;
}

/* Dagteller: jij voorop, de andere verkopers ernaast, elk tegen zijn doel. */
function tekenTeller(){
  const tel = K.el.querySelector('#sk_teller'); if(!tel || !CRM.salesmeter) return;
  const st = dagStand();
  const vandaag = CRM.todayISO();
  const bellers = (CRM.state.activiteiten||[])
    .filter(a => a.soort === 'bel' && a.door && lokaalDag(a.op) === vandaag).map(a => String(a.door).split(/\s+/)[0]);
  const anderen = Array.from(new Set(['Tjeerd', 'Daan'].filter(n => CRM.salesmeter.doel(n)).concat(bellers)))
    .filter(n => !CRM.isIk(n));
  const rest = anderen.map(w => { const x = dagStand(w);
    return `${h(w)} <b class="num">${x.n}</b>${x.doel ? '/' + x.doel : ''}${x.af ? ' ✓' : ''}`; }).join(' · ');
  if(st.doel){
    const pct = Math.min(100, Math.round(st.n / Math.max(1, st.doel) * 100));
    tel.innerHTML = `<div class="sk-tbar${st.af ? ' af' : ''}"><i style="width:${pct}%"></i></div><span class="meta">Jij vandaag <b class="num">${st.n}</b> van <b class="num">${st.doel}</b>${rest ? ' · ' + rest : ''}</span>`;
  } else tel.innerHTML = `<span class="meta">Jij vandaag <b class="num">${st.n}</b> gebeld${rest ? ' · ' + rest : ''}</span>`;
}

function laatstTekst(p){
  if(!p.laatst) return 'Nog nooit gebeld';
  const wie = String(p.laatst.door||'').split(/\s+/)[0] || 'iemand';
  const uk = p.laatst.extra && p.laatst.extra.uitkomst;
  const UK = CRM.salesmeter && CRM.salesmeter.UITKOMST;
  return `${wie} belde ${CRM.geleden(p.laatst.op)}${uk && UK && UK[uk] ? ': ' + UK[uk].lbl.toLowerCase() : ''}${
    p.poging && (uk === 'geen_gehoor' || uk === 'receptie') ? ` (poging ${p.poging} van 3)` : ''}`;
}
const telHref = t => 'tel:' + String(t).replace(/[^\d+]/g, '');

function knoppen(p, klein){
  const b = [];
  if(p.telefoon) b.push(`<a class="btn sm" href="${h(telHref(p.telefoon))}" data-skbelnu="${h(p.id)}" title="Bellen — daarna vraagt het CRM de uitkomst">📞 ${klein ? 'Bel' : h(p.telefoon)}</a>`);
  b.push(`<button type="button" class="btn sm${p.telefoon ? ' ghost' : ''}" data-skgebeld="${h(p.id)}">Gebeld</button>`);
  if(!klein){
    if(!p.telefoon) b.push(`<a class="btn sm ghost" href="https://www.google.com/maps/search/${encodeURIComponent(p.naam + ' ' + (p.plaats||''))}" target="_blank" rel="noopener">Nummer zoeken ↗</a>`);
    if(p.klant) b.push(`<button type="button" class="btn sm ghost" data-skopen="${h(p.id)}">Open relatie</button>`);
    else b.push(`<button type="button" class="btn sm ghost" data-sklead="${h(p.id)}">→ Lead</button>`);
    if(p.koud && !p.klant && !p.radar.length && p.koud.status !== 'genegeerd')
      b.push(`<button type="button" class="sk-lnk" data-skniet="${h(p.id)}">Niet relevant</button>`);
  }
  return b.join('');
}

function rijHTML(p){
  const sub = p.opvolg ? `Opvolging: ${p.taak.tekst || 'terugbellen'}`
    : [p.plaats, SECTOR_LBL[p.sector], p.werftNu ? `werft nu${p.vacatures ? ' (' + p.vacatures + ')' : ''}` : p.fase].filter(Boolean).join(' · ');
  return `<div class="sk-rij${p.opvolg ? ' opv' : ''}" data-skga="${h(p.id)}">
    ${dotHTML(p.bel, p.werftNu)}
    <div class="sk-rtekst">
      <div class="sk-rnaam">${h(p.naam)}</div>
      <div class="meta">${h(sub)}</div>
      <div class="meta">${p.beslisser ? `<span class="sk-besl">Vraag naar ${h(p.beslisser)}</span> · ` : ''}${h(laatstTekst(p))}</div>
    </div>
    <div class="sk-racties">${knoppen(p, true)}</div>
  </div>`;
}

/* Wat de Leadradar per bedrijf laat zien (contactpersoon, "Wie je zoekt",
   openingszin, eerste mail) staat nu ook hier (Daan, 17 dec 2026). Zonder
   radartekst krijg je een standaard openingszin voor de receptie. */
function belinfo(p){
  for(const r of p.radar){
    const c = api.concepten ? api.concepten(r) : {};
    if(c && (c.opener || c.contactprofiel || c.mail))
      return {zoek:String(c.contactprofiel||'').trim(), opener:String(c.opener||'').trim(), mail:String(c.mail||'').trim()};
  }
  return {zoek:'', opener:'', mail:''};
}
function standaardOpener(p){
  const ik = String(CRM.me()||'').trim().split(/\s+/)[0] || '';
  const vak = p.sector === 'logistiek' ? 'het magazijn' : p.sector === 'kassen' ? 'de kas' : 'de productie';
  const naar = p.beslisser ? p.beslisser.replace(/\s*\(.*\)\s*$/, '') : '';
  return naar
    ? `Goedemorgen, u spreekt met ${ik} van Ploeggenoten. Ik zou graag ${naar} even spreken. Het gaat over mensen voor ${vak}.`
    : `Goedemorgen, u spreekt met ${ik} van Ploeggenoten. Wie gaat er bij jullie over het inhuren van mensen voor ${vak}? Dan noteer ik even de naam.`;
}
function belinfoHTML(p){
  const c = p.contact, bi = belinfo(p);
  const blokken = [];
  if(c && c.naam){
    const links = [
      c.telefoon ? `<a href="${h(telHref(c.telefoon))}">${h(c.telefoon)}</a>` : '',
      c.email ? `<a href="mailto:${h(c.email)}">${h(c.email)}</a>` : '',
      /^https?:\/\//i.test(c.linkedin||'') ? `<a href="${h(c.linkedin)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ''
    ].filter(Boolean).join(' · ');
    blokken.push(`<div class="sk-iblok"><div class="sk-ilbl">Contactpersoon${c.telefoon ? ': bel direct' : ': vraag naar'}</div>
      <div><b>${h(c.naam)}</b>${c.functie ? ', ' + h(c.functie) : ''}</div>${links ? `<div class="meta">${links}</div>` : ''}</div>`);
  } else if(p.beslisser){
    blokken.push(`<div class="sk-iblok"><div class="sk-ilbl">Vraag naar</div>
      <div><b>${h(p.beslisser)}</b> <span class="meta">genoemd door de receptie</span></div></div>`);
  } else {
    blokken.push(`<div class="sk-iblok"><div class="sk-ilbl">Contactpersoon</div>
      <div>Nog onbekend. Vraag de receptie wie over inhuur gaat. Niet pitchen, naam noteren.</div></div>`);
  }
  if(bi.zoek) blokken.push(`<div class="sk-iblok"><div class="sk-ilbl">Wie je zoekt</div><div>${h(bi.zoek)}</div></div>`);
  const opener = bi.opener || standaardOpener(p);
  blokken.push(`<div class="sk-iblok"><div class="sk-ilbl">Openingszin${bi.opener ? '' : ' (standaard)'}
      <button type="button" class="sk-kopie" data-skkopie="opener" data-skid="${h(p.id)}">Kopieer</button></div>
    <div class="sk-itekst">${h(opener)}</div></div>`);
  if(bi.mail) blokken.push(`<details class="sk-iblok"><summary class="sk-ilbl">Eerste mail
      <button type="button" class="sk-kopie" data-skkopie="mail" data-skid="${h(p.id)}">Kopieer</button></summary>
    <div class="sk-itekst">${h(bi.mail)}</div></details>`);
  return `<div class="sk-info">${blokken.join('')}</div>`;
}

function werkwijze(){
  const st = dagStand();
  const doel = st.doel || 20;
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Werkwijze: het belblok</div></div>
    <div class="modal-b sk-ww">
      <p><b>Elke werkdag ${doel} belletjes per persoon. Dat is de lat: haal je ze niet, dan is de dag niet geslaagd.</b></p>
      <ol>
        <li><b>Plan het belblok vast in je agenda.</b> Bijvoorbeeld 9:00–10:30. Telefoon aan, mail en WhatsApp dicht.</li>
        <li><b>Kies je gebied.</b> Schuif de kaart naar je eigen gebied (spreek met elkaar af wie waar belt) en druk op <b>▶ Start belblok</b>.</li>
        <li><b>Bel wat bovenaan staat.</b> Je krijgt één bedrijf tegelijk, in de goede volgorde: eerst opvolgingen, dan bedrijven met een bekende contactpersoon, dan wie nu werft, dan wie nog nooit gebeld is.</li>
        <li><b>Lees voor je belt:</b> de contactpersoon (bel direct, of vraag naar), en de openingszin.</li>
        <li><b>Krijg je de receptie?</b> Niet pitchen. Vraag wie over het inhuren van mensen gaat en vul die naam in. De volgende keer staat er "Vraag naar …".</li>
        <li><b>Leg de uitkomst vast</b> met "Gebeld: uitkomst". Het CRM zet zelf de opvolging klaar (geen gehoor: over 2 dagen opnieuw, maximaal 3 keer). Daarna staat het volgende bedrijf er.</li>
        <li><b>Bij ${doel}</b> staat er "✓ Belblok af". Door bellen mag altijd.</li>
      </ol>
      <p class="meta">Overslaan zet een bedrijf alleen voor dit belblok opzij; het telt niet mee. Is een bedrijf niets voor ons, kies dan in de popup op de kaart "Niet relevant".</p>
    </div>
    <div class="modal-f"><button class="btn" data-mclose>Duidelijk</button></div>`);
}

function popupHTML(p){
  const veilig = /^https?:\/\//i.test(p.url||'') ? p.url : '';
  const nk = p._kand || 0;
  return `<div class="sk-pop">
    <div class="sk-pnaam">${h(p.naam)}</div>
    <div class="meta">${h([p.plaats, SECTOR_LBL[p.sector], p.fase].filter(Boolean).join(' · '))}</div>
    <div class="meta">${p.km != null ? Math.round(p.km) + ' km van Alphen' : ''}${p.precisie === 'plaats' ? ' · stip staat op de plaats, adres onbekend' : ''}</div>
    ${p.opvolg ? `<div class="sk-opv">Opvolging ${h(CRM.fmtDateShort ? CRM.fmtDateShort(p.taak.datum) : p.taak.datum)}: ${h(p.taak.tekst||'')}</div>` : ''}
    ${p.werftNu ? `<div class="sk-werft">Werft nu${p.vacatures ? `: ${p.vacatures} vacature${p.vacatures===1?'':'s'}` : ''}${p.functies ? ` — ${h(p.functies)}` : ''}${
      veilig ? ` <a href="${h(veilig)}" target="_blank" rel="noopener">vacature ↗</a>` : ''}</div>` : ''}
    ${belinfoHTML(p)}
    <div class="meta">${dotHTML(p.bel)} ${h(laatstTekst(p))}</div>
    ${nk ? `<div class="meta">${nk} beschikbare kandida${nk===1?'at':'ten'} binnen 15 km: bel met een kandidaat in de hand.</div>` : ''}
    <div class="sk-pknoppen">${knoppen(p, false)}</div>
  </div>`;
}

function kandPopupHTML(g){
  const namen = g.leden.slice(0, 8).map(c => `<a href="#kandidaten/${encodeURIComponent(c.id)}" data-skkandidaat="${h(c.id)}">${h(c.naam || 'Onbekend')}</a>${c.functie ? ' <span class="meta">' + h(c.functie) + '</span>' : ''}`).join('<br>');
  return `<div class="sk-pop">
    <div class="sk-pnaam">${g.leden.length} beschikbare kandida${g.leden.length===1?'at':'ten'} in ${h(g.plaats)}</div>
    <div class="sk-kandlijst">${namen}${g.leden.length > 8 ? `<div class="meta">+ ${g.leden.length - 8} meer</div>` : ''}</div>
    <div class="sk-pknoppen"><button type="button" class="btn sm" data-skfocus="${h(g.ll.join(','))}" data-skfocusnaam="${h(g.plaats)}">Bedrijven binnen 15 km</button></div>
  </div>`;
}

/* ─── Acties (lijst én popup) ────────────────────────────────── */
const vind = id => punten.find(p => p.id === id);
const ververs = () => { if(K && K.levend()){ handtekening = sig(); teken(); } };

/* Gebeld-context: de open opvolging gaat mee (taakId), zodat die dichtgaat
   en er geen tweede nabeltaak naast komt. */
function ctxVan(p){
  const taakId = p.taak ? p.taak.id : undefined;
  if(p.klant){
    const c = p.taak && p.taak.contactId ? (CRM.state.contacten||[]).find(x => String(x.id) === String(p.taak.contactId)) : hoofdContact(p.klant.naam);
    return {naam:p.klant.naam, klant:p.klant.naam, telefoon:p.telefoon, taakId,
            contactId: c ? c.id : undefined, contactNaam: c ? c.naam : ''};
  }
  if(p.radar.length){
    const r = (p.taak && p.radar.find(x => String(x.id) === String(p.taak.radarId)))
           || p.radar.find(x => (x.status||'nieuw') === 'nieuw') || p.radar[0];
    return api.radarCtx(r, {taakId});
  }
  return Object.assign(koudCtx(p.koud, taakId), {telefoon:p.telefoon});
}

function bindActies(root){
  if(!root) return;
  CRM.$$('[data-skgebeld]', root).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const p = vind(b.dataset.skgebeld); if(!p || !CRM.salesmeter) return;
    if(K && K.map) K.map.closePopup();
    CRM.salesmeter.gebeld(ctxVan(p), ververs);
  });
  CRM.$$('[data-skbelnu]', root).forEach(a => a.addEventListener('click', e => {
    e.stopPropagation();
    const p = vind(a.dataset.skbelnu); if(!p || !CRM.salesmeter) return;
    CRM.salesmeter.belEnVraag(ctxVan(p), ververs);
  }));
  CRM.$$('[data-skopen]', root).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const p = vind(b.dataset.skopen); if(p && p.klant) api.openKlant(p.klant.naam);
  });
  CRM.$$('[data-sklead]', root).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const p = vind(b.dataset.sklead); if(!p) return;
    if(p.radar.length) return api.radarNaarLead(p.radar[0].id);
    const naam = await koudNaarLead(p.koud);
    if(naam){ CRM.toast(`${naam} staat nu als lead`, 'ok'); CRM.ga('klanten', {id:naam}); }
  });
  CRM.$$('[data-skniet]', root).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const p = vind(b.dataset.skniet); if(!p || !p.koud) return;
    const reden = CRM.salesmeter
      ? await CRM.salesmeter.kiesReden('Niet relevant — ' + p.naam, ['Te klein', 'Geen productie of logistiek', 'Werkt al met een bureau', 'Bestaat niet meer'])
      : '';
    if(reden === null) return;
    if(await koudBijwerken(p.koud, {status:'genegeerd', notitie:[reden ? 'Niet relevant: ' + reden : 'Niet relevant', p.koud.notitie].filter(Boolean).join(' · ')})){
      CRM.toast(`${p.naam} staat niet meer op de kaart`);
      if(K && K.map) K.map.closePopup();
      ververs();
    }
  });
  CRM.$$('[data-skkopie]', root).forEach(b => b.onclick = async e => {
    e.preventDefault(); e.stopPropagation();
    const p = vind(b.dataset.skid); if(!p) return;
    const bi = belinfo(p);
    const tekst = b.dataset.skkopie === 'mail' ? bi.mail : (bi.opener || standaardOpener(p));
    const ok = api.kopieer ? await api.kopieer(tekst) : false;
    CRM.toast(ok ? 'Gekopieerd' : 'Kopiëren lukte niet — selecteer de tekst zelf', ok ? 'ok' : 'err');
  });
  CRM.$$('[data-skfocus]', root).forEach(b => b.onclick = () => {
    const [lat, lng] = b.dataset.skfocus.split(',').map(Number);
    F.focus = {ll:[lat, lng], naam:b.dataset.skfocusnaam, km:15};
    bewaarF();
    if(K && K.map){ K.map.closePopup(); K.map.setView([lat, lng], 11); }
    teken();
  });
  CRM.$$('[data-skkandidaat]', root).forEach(a => a.onclick = e => {
    e.preventDefault(); CRM.ga('kandidaten', {id:a.dataset.skkandidaat});
  });
}

function wisselMob(m){
  F.mob = m; bewaarF();
  if(!K) return;
  const sk = K.el.querySelector('.sk'); if(sk) sk.dataset.mob = m;
  CRM.$$('#sk_mob button', K.el).forEach(x => x.classList.toggle('on', x.dataset.m === m));
  if(m === 'kaart' && K.map) setTimeout(() => { try{ K.map.invalidateSize(); }catch(e){} }, 30);
  tekenLijst();
}

function bindBalk(el){
  const zoek = el.querySelector('#sk_zoek');
  zoek.oninput = CRM.debounce(() => { F.zoek = zoek.value; bewaarF(); teken(); }, 220);
  CRM.$$('#sk_mob button', el).forEach(b => b.onclick = () => wisselMob(b.dataset.m));
  el.querySelector('#sk_werkwijze').onclick = werkwijze;
  CRM.$$('#sk_straal button', el).forEach(b => b.onclick = () => {
    F.straal = Number(b.dataset.s); F.focus = null; bewaarF();
    CRM.$$('#sk_straal button', el).forEach(x => x.classList.toggle('on', x === b));
    teken();
  });
  const werft = el.querySelector('#sk_werft');
  werft.onclick = () => { F.werftNu = !F.werftNu; werft.setAttribute('aria-pressed', F.werftNu); bewaarF(); teken(); };
  const fk = el.querySelector('#sk_filterknop'), fp = el.querySelector('#sk_filters');
  fk.onclick = () => { F.filtersOpen = !F.filtersOpen; fp.hidden = !F.filtersOpen; fk.setAttribute('aria-expanded', F.filtersOpen); bewaarF(); };
  el.querySelector('#sk_inbeeld').onchange = e => { F.inBeeld = e.target.checked; bewaarF(); tekenLijst(); };
  el.querySelector('#sk_wis').onclick = () => {
    const bewaar = {view:F.view, mob:F.mob, filtersOpen:F.filtersOpen};
    F = Object.assign(kopie(STD), bewaar); bewaarF();
    render(el, api);
  };
  const chips = el.querySelector('#sk_chips');
  chips.onclick = e => {
    const b = e.target.closest('button.sk-chip'); if(!b) return;
    const lijstWissel = (lijst, k) => { const i = lijst.indexOf(k); i > -1 ? lijst.splice(i, 1) : lijst.push(k); };
    if(b.dataset.sklaag) F.lagen[b.dataset.sklaag] = !F.lagen[b.dataset.sklaag];
    else if(b.dataset.sksector) lijstWissel(F.sectoren, b.dataset.sksector);
    else if(b.dataset.skbel) lijstWissel(F.bel, b.dataset.skbel);
    else if('skkand' in b.dataset) F.kand = !F.kand;
    else if('skmijn' in b.dataset) F.mijn = !F.mijn;
    bewaarF();
    chips.innerHTML = chipsHTML();
    fk.innerHTML = filterKnopTekst();
    teken();
  };
}

/* Voor de tab Opvolgingen in sales.js: koude bedrijven met een nabeltaak. */
const koudRij = id => koud.find(b => String(b.id) === String(id)) || null;

CRM.salesKaart = {render, ververs, sectorVan, zetApi, laadKoud, koudRij, koudCtx};
})();
