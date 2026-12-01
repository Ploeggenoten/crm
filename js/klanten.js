/* ═══════════════════════════════════════════════════════════════
   MODULE: KLANTEN
   Overzicht van alle klanten + de klantkaart: het scherm waar een
   accountmanager alles van één klant ziet. De kaart is bewust
   rustig: essentie bovenaan, contactpersonen direct eronder,
   snelacties binnen handbereik. De cijferbrij staat in Performance.
   ═══════════════════════════════════════════════════════════════ */
(function(){
'use strict';
const h = CRM.h;

/* ─── Voorkeuren onthouden (crm_klanten_*) ────────────────────── */
const P = {
  get(k,d){ try{ const v = localStorage.getItem('crm_klanten_'+k); return v==null?d:JSON.parse(v); }catch(e){ return d; } },
  set(k,v){ try{ localStorage.setItem('crm_klanten_'+k, JSON.stringify(v)); }catch(e){} }
};
const F = {
  zoek:     P.get('zoek',''),
  weergave: P.get('weergave','kaarten'),
  /* fase stond hier niet bij: het filter werd wél weggeschreven maar bij
     een herlaad nooit teruggezet, terwijl de andere filters dat wel doen. */
  fase:     P.get('fase',''),
  eigenaar: P.get('eigenaar',''),
  branche:  P.get('branche',''),
  mijn:     P.get('mijn',false),
  actief:   P.get('actief',false),
  sort:     P.get('sort','naam')
};
function zet(k,v){ F[k]=v; P.set(k,v); }

/* ─── Kleine helpers ──────────────────────────────────────────── */
const uniek = arr => [...new Set(arr.filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'nl'));
/* Alleen http(s) doorlaten: een geplakte `javascript:`-link mag nooit uitgevoerd
   worden. Een adres zonder protocol krijgt netjes https:// ervoor. */
const veiligeUrl = u => {
  const s = String(u||'').trim();
  if(!s) return '';
  if(/^https?:\/\//i.test(s)) return s;
  return /^[a-z][a-z0-9+.-]*:/i.test(s) ? '' : 'https://' + s;
};
const faseChip = fase => fase
  ? `<span class="chip"><i class="dot" style="background:${CRM.salesKleur(fase)}"></i>${h(fase)}</span>` : '';
const maandJaar = iso => {
  if(!iso) return '';
  const d = new Date(iso); if(isNaN(d)) return String(iso);
  return d.toLocaleDateString('nl-NL',{month:'short',year:'numeric'});
};

/* ─── Verjaardag van een contactpersoon ───────────────────────────
   ALTIJD alleen dag en maand — nooit het jaartal en nooit de leeftijd.
   Bij een zakelijk contact is die leeftijd niet ter zake, en om iemand
   te feliciteren heb je hem ook niet nodig. Het jaartal blíjft wel in
   de database staan (een datumkolom heeft nu eenmaal een jaar), dus we
   rekenen hier met de sleutel 'MM-DD' en formatteren met een vást jaar:
   zo komt het echte geboortejaar nergens in de DOM terecht.
   Privacy: dit is een persoonsgegeven. Het hoort op de klantkaart en in
   de takenlijst — niet in exports, documentgeneratoren of tooltips die
   verder gedeeld worden. */
const mmdd = iso => { const m = /^\d{4}-(\d{2}-\d{2})/.exec(String(iso||'')); return m ? m[1] : ''; };
const dagMaand = iso => {
  const md = mmdd(iso); if(!md) return '';
  /* 2000 is een schrikkeljaar, dus 29 februari bestaat en verschuift niet. */
  const d = new Date(2000, Number(md.slice(0,2)) - 1, Number(md.slice(3)));
  return isNaN(d) ? '' : d.toLocaleDateString('nl-NL',{day:'numeric',month:'short'});
};
const schrikkeljaar = j => (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0;
/* Lokale datum als YYYY-MM-DD — zelfde route als CRM.todayISO(), dus geen
   UTC-verschuiving die een verjaardag een dag laat verspringen. */
const isoVan = d => d.toLocaleDateString('sv-SE');

/* De kolom crm_contacten.geboortedatum komt pas in de database nadat
   supabase/schema.sql opnieuw is gedraaid. Zolang hij er niet is, tonen we
   het veld niet en sturen we het niet mee bij opslaan — anders faalt de hele
   update en kan er níéts meer aan een contactpersoon gewijzigd worden.
   `select *` levert de kolom als sleutel op zodra hij bestaat, dus daar
   kunnen we op afgaan (zelfde vangnet als heeftVestigingVelden verderop). */
const heeftGeboortedatum = () => {
  const rij = (CRM.state.contacten || []).find(Boolean);
  return !!rij && 'geboortedatum' in rij;
};
const EVAL_CRIT = [
  {k:'samenwerking',   lbl:'Samenwerking'},
  {k:'communicatie',   lbl:'Communicatie'},
  {k:'betaalgedrag',   lbl:'Betaalgedrag'},
  {k:'terugkoppeling', lbl:'Kwaliteit terugkoppeling'},
  {k:'besluitvorming', lbl:'Doorlooptijd besluitvorming'}
];
const VAC_STATUS = ['Open','On hold','Vervuld','Gesloten'];

/* ─── Vacature-informatie voor de website ─────────────────────────
   Bij een nieuwe vacature krijgt de marketeer een melding. Zo'n melding
   is alleen iets waard als er ook staat wát er op de site moet komen —
   anders begint het heen-en-weer over werktijden en certificaten alsnog.
   Daarom vraagt het vacaturevenster naast functie en aantal ook de
   dingen die je in een vacaturetekst voor productie, logistiek en
   industrie echt nodig hebt.

   Ze staan in een apart, ingeklapt blok. Een AM die snel een opdracht
   wil vastleggen scrollt niet eerst langs zeven velden; wie de info wél
   heeft klikt één keer. De teller in de samenvatting maakt zichtbaar
   hoeveel er nog mist, en diezelfde teller gaat mee in de melding.
   Dezelfde opzet als CRM.volledigheid bij kandidaten: één lijst met
   labels, zodat het venster, de vacaturekaart en de melding nooit iets
   anders zeggen. */
const VAC_CONTRACT = ['Uitzicht op vast','Direct in dienst bij de klant',
  'Tijdelijk of seizoenswerk','Uitzenden zonder uitzicht op vast'];
const VAC_BEREIK = ['Goed met het OV','Met OV te doen, eigen vervoer handiger',
  'Alleen met eigen vervoer','Op fietsafstand'];
const VAC_WEB = ['Nog niet online','Staat online','Niet nodig'];

const VAC_INFOVELDEN = [
  {k:'werktijden',     lbl:'Werktijden'},
  {k:'ploegendienst',  lbl:'Ploegendienst'},
  {k:'contractvorm',   lbl:'Contractvorm'},
  {k:'eisen',          lbl:'Ervaring en certificaten'},
  {k:'bereikbaarheid', lbl:'Bereikbaarheid'},
  {k:'over_bedrijf',   lbl:'Over het bedrijf'},
  {k:'waarom_hier',    lbl:'Waarom hier werken'},
  /* Het salaris staat al bovenin het venster, maar telt hier wel mee:
     zonder loonindicatie krijgt een vacature in deze branches nauwelijks
     reacties, dus voor de website is het geen bijzaak. */
  {k:'salaris',        lbl:'Salarisindicatie', vul:v => v.sal_min != null || v.sal_max != null}
];
const vacInfo = v => {
  const r = v || {};
  const mist = VAC_INFOVELDEN.filter(f => f.vul ? !f.vul(r) : !String(r[f.k]||'').trim());
  const totaal = VAC_INFOVELDEN.length;
  return {mist, klaar: totaal - mist.length, totaal,
          pct: Math.round((totaal - mist.length) / totaal * 100)};
};
/* Alle acht labels achter elkaar is een muur tekst die niemand leest — en in
   een melding helemaal. Noem er hooguit een paar en tel de rest op. */
const mistTekst = (info, max = 3) => {
  const lbls = info.mist.map(x => x.lbl.toLowerCase());
  if(lbls.length <= max) return lbls.join(', ');
  return lbls.slice(0, max).join(', ') + ` en nog ${lbls.length - max}`;
};

/* De kolommen hiervoor (en die van de websitestand) komen pas in de database
   nadat de wijziging onderaan dit bestand gedraaid is. Zolang ze er niet zijn
   tonen we de velden niet en sturen we ze niet mee — anders sneuvelt de hele
   opslag en kan er niets meer aan een vacature gewijzigd worden. In demo is er
   geen database, dus daar mag alles. */
const heeftVacInfoVelden = () => {
  if(CRM.demo) return true;
  const rij = (CRM.state.vacs || []).find(Boolean);
  return !!rij && 'werktijden' in rij && 'web_status' in rij;
};
/* Blok 9 (3 aug 2026): de kaartvelden — tekstblokken, uurloon, afwijkende
   fee. Zelfde patroon als hierboven: pas meesturen als de kolommen bestaan,
   anders weigert PostgREST de hele insert en lijkt opslaan stuk. */
const heeftVacKaartVelden = () => {
  if(CRM.demo) return true;
  const rij = (CRM.state.vacs || []).find(Boolean);
  return !!rij && 'openingszin' in rij && 'fee_pct' in rij;
};

/* Wie is marketeer? Altijd uit de profielen, nooit op naam: er kan er een
   tweede bijkomen en een rol kan wisselen. Geen marketeer in het team
   levert een lege lijst op — dan gaat er gewoon geen melding uit. */
const marketeers = () => (CRM.state.profiles || [])
  .filter(p => (p.functie||'') === 'marketeer' && p.naam)
  .map(p => p.naam);

/* CRM.meld slaat een melding aan jezelf over. Zet de marketeer zelf een
   vacature op, dan krijgt diegene dus terecht niets. Geeft terug hoeveel
   meldingen er echt uit zijn gegaan, zodat de toast niet iets belooft wat
   niet gebeurd is. */
async function meldMarketeers(soortTekst, klant){
  const wie = marketeers();
  if(!wie.length) return 0;
  let uit = 0;
  for(const naam of wie){
    /* entiteit 'klant': de doorklik in het dashboard en in Teams komt dan uit
       op de klantkaart, en die opent op het tabblad Vacatures. */
    const m = await CRM.meld(naam, 'vacature', soortTekst, klant ? 'klant' : '', klant || '');
    if(m) uit++;
  }
  return uit;
}
async function meldNieuweVacature(k, v){
  const info  = vacInfo(v);
  const klant = k?.naam || v.klant || '';
  const waar  = v.locatie || k?.locatie || '';
  const plek  = (Number(v.aantal)||1) > 1 ? ` (${Number(v.aantal)||1} plekken)` : '';
  const am    = v.eigenaar || k?.eigenaar || 'de accountmanager';
  const tekst = `Nieuwe vacature${klant ? ' bij ' + klant : ''}: ${v.functie}${plek}`
    + (waar ? ` in ${waar}` : '') + '. Graag op de website zetten. '
    + (info.mist.length
        ? `Nog niet compleet: ${mistTekst(info)} ${info.mist.length===1?'ontbreekt':'ontbreken'}. Vraag dat na bij ${am}.`
        : 'Alle informatie voor de tekst staat erbij.');
  return meldMarketeers(tekst, klant);
}
async function meldInfoAangevuld(k, v){
  const klant = k?.naam || v.klant || '';
  return meldMarketeers(
    `De informatie voor de vacature ${v.functie}${klant ? ' bij ' + klant : ''} is aangevuld. `
    + 'Alles wat je voor de tekst nodig hebt staat er nu in.', klant);
}
/* De lus terug: de AM die de vacature aanmeldde hoort te weten dat hij online
   staat, anders blijft het gissen. Zet de AM hem zelf online, dan slaat
   CRM.meld de melding aan zichzelf over. */
async function meldOnline(k, v){
  const naar  = v.eigenaar || k?.eigenaar || '';
  const klant = k?.naam || v.klant || '';
  if(!naar) return;
  await CRM.meld(naar, 'vacature',
    `${CRM.me()} heeft de vacature ${v.functie}${klant ? ' bij ' + klant : ''} op de website gezet.`,
    klant ? 'klant' : '', klant || '');
}

/* Contactpersonen worden (nog) niet door core geladen — hier eenmalig ophalen. */
let _contGeladen = false;
function zorgContacten(){
  if(!Array.isArray(CRM.state.contacten))  CRM.state.contacten  = [];
  if(!Array.isArray(CRM.state.documenten)) CRM.state.documenten = [];
  /* In demo is er geen database en dus ook geen kolom om op te controleren.
     Eén keer de sleutel zetten zodat heeftGeboortedatum() daar 'ja' zegt en
     het veld gewoon te proberen is; de waarde blijft leeg tot je hem invult. */
  if(CRM.demo) for(const c of CRM.state.contacten) if(!('geboortedatum' in c)) c.geboortedatum = null;
  if(CRM.demo || _contGeladen) return;
  _contGeladen = true;
  CRM.sb.from('crm_contacten').select('*').then(r => {
    if(r.error){ console.warn('crm_contacten laden', r.error); return; }
    CRM.state.contacten = r.data || [];
    if(CRM.view === 'klanten') CRM.render();
  });
}

/* ─── Rekenmotor js/fee.js ────────────────────────────────────────
   Staat als scripttag in index.html en is er dan gewoon. Dit is het
   vangnet voor het geval die regel sneuvelt: zonder de motor blijft
   het afsprakenblok anders stilzwijgend weg en snapt niemand waarom.
   De motor is puur rekenwerk zonder afhankelijkheden, dus de volgorde
   van laden maakt niet uit. */
function zorgFee(){
  if(CRM.fee || document.getElementById('js_fee_motor')) return;
  const s = document.createElement('script');
  s.id = 'js_fee_motor'; s.src = 'js/fee.js';
  s.onload = () => { if(CRM.view === 'klanten') CRM.render(); };
  s.onerror = () => console.warn('js/fee.js kon niet geladen worden');
  document.head.appendChild(s);
}

/* ─── Commerciële afspraken (crm_afspraken) ───────────────────────
   PRIVACY — de grens ligt hier sinds 31 jul 2026 anders. Deze tabel
   bevat de fee-percentages per klant, en die mag het hele team LEZEN
   (besluit Tjeerd: "de fee mag zichtbaar zijn voor iedereen, omzet per
   klant ook prima"). WIJZIGEN blijft aan de eigenaar: een percentage is
   een onderhandelingsresultaat, geen veld dat je even bijwerkt.
   In de database volgt het dezelfde lijn (policy afspraken_team).
   Winst, marge, cashflow en banksaldo zitten in de fin_*-tabellen en
   blijven wél volledig afgeschermd. */
let _afsprGeladen = false, _afsprTabelMist = false;
const TABEL_WEG = e => /does not exist|schema cache|relation/i.test(e && e.message || '');
function zorgAfspraken(){
  if(!Array.isArray(CRM.state.afspraken)) CRM.state.afspraken = [];
  if(!CRM.magOpbrengstZien() || _afsprGeladen) return;
  _afsprGeladen = true;
  /* In demo bestaat de tabel nog niet — dan lokaal, zodat opslaan en
     teruglezen wél te testen is. */
  /* In demo: alleen aanvullen als er nog niets staat. js/demo.js zet hier
     voorbeeldafspraken neer, en die mogen niet overschreven worden door een
     lege lijst uit localStorage — dan toont de fee overal een streepje. */
  if(CRM.demo){
    const bewaard = P.get('afspraken', null);
    if(Array.isArray(bewaard) && bewaard.length) CRM.state.afspraken = bewaard;
    else if(!CRM.state.afspraken.length) CRM.state.afspraken = [];
    return;
  }
  CRM.sb.from('crm_afspraken').select('*').then(r => {
    if(r.error){
      if(TABEL_WEG(r.error)) _afsprTabelMist = true;
      else console.warn('crm_afspraken laden', r.error);
      return;
    }
    CRM.state.afspraken = r.data || [];
    if(CRM.view === 'klanten') CRM.render();
  });
}

/* ─── Index: één keer per render, niet één keer per klant ─────────
   cijfers() en laatsteContact() draaien voor élke rij in het overzicht
   (222 relaties in productie). Zonder index betekende dat 222 × alle
   kandidaten omzetten (349) en 222 × alle activiteiten (2000) door-
   lopen — bij elke toetsaanslag in het zoekveld opnieuw. Nu bouwen we
   drie mappen op klantnaam en is een rij een simpele lookup. */
let _idx = null, _idxStempel = '';
const stempel = () => [CRM.state.cands.length, CRM.state.vacs.length,
  CRM.state.activiteiten.length, CRM.state.clients.length,
  /* Contactpersonen erbij: die worden asynchroon geladen (core én de eigen
     fallback hierboven), dus zonder deze teller bleef een index die vóór het
     laden is gebouwd hangen op een lege contactenlijst. */
  (CRM.state.contacten||[]).length].join('/');
function verversIndex(){ _idx = null; }
function index(){
  const s = stempel();
  if(_idx && _idxStempel === s) return _idx;
  const bij = (map, sleutel, waarde) => {
    const l = map.get(sleutel); if(l) l.push(waarde); else map.set(sleutel, [waarde]);
  };
  const kand = new Map(), vac = new Map(), act = new Map(), actKand = new Map(),
        cont = new Map(), actVac = new Map();
  CRM.kandidaten().forEach(c => bij(kand, c.klant, c));
  (CRM.state.vacs||[]).forEach(v => bij(vac, v.klant, v));
  (CRM.state.contacten||[]).forEach(c => bij(cont, c.klant, c));
  (CRM.state.activiteiten||[]).forEach(a => {
    if(a.entiteit === 'klant')          bij(act,     String(a.ref), a);
    else if(a.entiteit === 'kandidaat') bij(actKand, String(a.ref), a);
    /* Wat een AM op een vacaturekaart vastlegt hoort óók bij de relatie
       (Tjeerd, 6 aug 2026: "alles wat je in de vacature typt en doet moet
       ook weer terug te zien zijn op de relatiekaart"). Tot nu toe viel
       dit hier gewoon buiten de index en was het op de klantkaart
       onzichtbaar. */
    else if(a.entiteit === 'vacature')  bij(actVac,  String(a.ref), a);
  });
  _idx = {kand, vac, act, actKand, cont, actVac}; _idxStempel = s;
  return _idx;
}
const LEEG = [];
/* Contactpersonen van één klant — via dezelfde index, dus geen scan over
   alle contacten per rij. */
const contactenVan = naam => index().cont.get(naam) || LEEG;

/* Laatste contactmoment: nieuwste van clients.laatst_contact en de activiteiten. */
function laatsteContact(k){
  let uitAct = null;
  for(const a of (index().act.get(k.naam) || LEEG))
    if(a.op && (!uitAct || a.op > uitAct)) uitAct = a.op;
  const uitK = k.laatst_contact || null;
  if(!uitAct) return uitK;
  if(!uitK)   return uitAct;
  return new Date(uitAct) > new Date(uitK) ? uitAct : uitK;
}

/* Kerncijfers van één klant — de kaart toont er nog maar een paar,
   de rest leeft in Performance › Per klant.
   Let op: 'lopend' vereist een ÉCHTE fase. Kandidaten uit de oude
   ATS-import hebben fase '' en zitten in geen enkel traject; zonder
   die check tellen ze allemaal mee als "in traject" (zelfde valkuil
   als CRM.isActiefLopend in js/data.js beschrijft). */
function cijfers(naam){
  const i = index();
  const cs = i.kand.get(naam) || LEEG;
  const vs = i.vac.get(naam)  || LEEG;
  const open   = vs.filter(v => (v.status||'Open') === 'Open');
  const lopend = cs.filter(c => !!c.fase && !CRM.DONE.includes(c.fase));
  const nu     = cs.filter(c => CRM.PLACED.includes(c.fase));
  const ooit   = cs.filter(c => CRM.PLACED.includes(c.fase) || c.fase === 'Gestopt' || c.geplaatstOp);
  return {cs, vs, open, lopend, nu, ooit};
}

/* ─── Opslaan ─────────────────────────────────────────────────── */
/* ─── Relatie hernoemen ───────────────────────────────────────────
   De klantnaam is in dit systeem overal de koppelsleutel: kandidaten,
   vacatures, contactpersonen, kansen, taken en de hele geschiedenis
   wijzen met de náám naar de klant. Daarom stond er geen naamveld in het
   bewerkvenster — een losse naamswijziging zou al die koppelingen
   doorsnijden. Hernoemen kan dus alleen als één beweging over alle
   tabellen tegelijk, en dat is precies wat deze functie doet.
   (Tjeerd, 4 aug 2026: "als ik de naam van een relatie wil aanpassen,
   hoe doe ik dit dan?")

   Volgorde: eerst de klant zelf, dan de verwijzingen. Mislukt de eerste
   stap, dan is er niets aangeraakt; mislukt een verwijzing daarna, dan
   melden we per tabel wat er niet mee kon in plaats van stil half werk
   op te leveren. */
async function hernoemKlant(k, nieuw){
  const oud = k.naam;
  nieuw = String(nieuw||'').trim();
  if(!nieuw || nieuw === oud) return false;
  if(CRM.state.clients.some(c => c.naam !== oud && c.naam.trim().toLowerCase() === nieuw.toLowerCase())){
    CRM.toast('Er bestaat al een relatie met die naam','err'); return false;
  }
  if(!CRM.demo){
    const {error} = await CRM.sb.from('clients').update({naam:nieuw}).eq('naam', oud);
    if(error){ CRM.fout('Hernoemen mislukt', error); return false; }
    const stappen = [
      ['candidates',       t => t.update({klant:nieuw}).eq('klant', oud)],
      ['vacatures',        t => t.update({klant:nieuw}).eq('klant', oud)],
      ['crm_contacten',    t => t.update({klant:nieuw}).eq('klant', oud)],
      ['crm_kansen',       t => t.update({klant:nieuw}).eq('klant', oud)],
      ['crm_leads',        t => t.update({klant:nieuw}).eq('klant', oud)],
      ['crm_stukken',      t => t.update({klant:nieuw}).eq('klant', oud)],
      ['crm_taken',        t => t.update({ref:nieuw}).eq('entiteit','klant').eq('ref', oud)],
      ['crm_activiteiten', t => t.update({ref:nieuw}).eq('entiteit','klant').eq('ref', oud)],
      ['crm_meldingen',    t => t.update({ref:nieuw}).eq('entiteit','klant').eq('ref', oud)],
      ['crm_documenten',   t => t.update({ref:nieuw}).eq('entiteit','klant').eq('ref', oud)]
    ];
    const mislukt = [];
    for(const [tabel, fn] of stappen){
      const {error: e} = await fn(CRM.sb.from(tabel));
      if(e) mislukt.push(tabel);
    }
    /* Fee-afspraken en finance: daar mag alleen de eigenaar schrijven
       (RLS). Stil proberen — hernoemt een teamlid, dan houdt finance de
       oude naam en is dat iets voor Tjeerd, geen blokkade voor het CRM. */
    await CRM.sb.from('crm_afspraken').update({klant:nieuw}).eq('klant', oud).then(()=>{}, ()=>{});
    await CRM.sb.from('fin_placements').update({klant:nieuw}).eq('klant', oud).then(()=>{}, ()=>{});
    if(mislukt.length) CRM.toast('Hernoemd, maar niet alles kon mee: ' + mislukt.join(', '), 'err');
  }
  /* En dan het geheugen van de app zelf, zodat het scherm meteen klopt. */
  const zet = (lijst, veld) => (CRM.state[lijst]||[]).forEach(r => { if(r[veld] === oud) r[veld] = nieuw; });
  zet('clients','naam'); zet('cands','klant'); zet('vacs','klant');
  zet('contacten','klant'); zet('kansen','klant'); zet('leads','klant');
  (CRM.state.taken||[]).concat(CRM.state.activiteiten||[], CRM.state.documenten||[])
    .forEach(r => { if(r.entiteit === 'klant' && r.ref === oud) r.ref = nieuw; });
  k.naam = nieuw;
  CRM.logActiviteit('klant', nieuw, 'notitie', `Relatie hernoemd: "${oud}" → "${nieuw}"`);
  CRM.toast('Relatie hernoemd — alle koppelingen zijn mee','ok');
  return true;
}

/* ─── Dubbele relaties opruimen ───────────────────────────────────
   Tjeerd (5 aug 2026): "we hebben veel dubbele klanten, die wil ik
   verwijderen." Verwijderen is hier bijna nooit het echte werk: aan een
   duplicaat hangen vaak kandidaten, vacatures en geschiedenis, en die
   wil je niet kwijt — die wil je bij de goede kaart hebben. Daarom is
   opruimen hier: alles verhuizen naar de goede kaart (zelfde machinerie
   als hernoemen) en dan pas de lege kaart weghalen. Alleen een kaart
   waar écht niets aan hangt mag direct weg. */
async function voegKlantenSamen(bron, doelNaam){
  const doel = CRM.klant(doelNaam);
  if(!doel) return false;
  if(!CRM.demo){
    const stappen = [
      ['candidates',       t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['vacatures',        t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['crm_contacten',    t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['crm_kansen',       t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['crm_leads',        t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['crm_stukken',      t => t.update({klant:doelNaam}).eq('klant', bron.naam)],
      ['crm_taken',        t => t.update({ref:doelNaam}).eq('entiteit','klant').eq('ref', bron.naam)],
      ['crm_activiteiten', t => t.update({ref:doelNaam}).eq('entiteit','klant').eq('ref', bron.naam)],
      ['crm_meldingen',    t => t.update({ref:doelNaam}).eq('entiteit','klant').eq('ref', bron.naam)],
      ['crm_documenten',   t => t.update({ref:doelNaam}).eq('entiteit','klant').eq('ref', bron.naam)]
    ];
    const mislukt = [];
    for(const [tabel, fn] of stappen){
      const {error} = await fn(CRM.sb.from(tabel));
      if(error) mislukt.push(tabel);
    }
    if(mislukt.length){
      CRM.toast('Samenvoegen gestopt — niet alles kon mee: ' + mislukt.join(', '), 'err');
      return false;                               // bron laten staan: niets kwijt
    }
    await CRM.sb.from('crm_afspraken').update({klant:doelNaam}).eq('klant', bron.naam).then(()=>{}, ()=>{});
    /* Lege velden van de goede kaart aanvullen met wat het duplicaat wél
       wist — een dubbele kaart is vaak de completere van de twee. */
    const aanvul = {};
    ['telefoon','email','website','branche','locatie','eigenaar'].forEach(v => {
      if(!String(doel[v]||'').trim() && String(bron[v]||'').trim()) aanvul[v] = bron[v];
    });
    if(Object.keys(aanvul).length)
      await CRM.sb.from('clients').update(aanvul).eq('naam', doelNaam).then(()=>{}, ()=>{});
    const {error: delErr} = await CRM.sb.from('clients').delete().eq('naam', bron.naam);
    if(delErr){ CRM.fout('Duplicaat verwijderen mislukt', delErr); return false; }
    Object.assign(doel, aanvul);
  }
  /* Het geheugen van de app. */
  const zet = (lijst, veld) => (CRM.state[lijst]||[]).forEach(r => { if(r[veld] === bron.naam) r[veld] = doelNaam; });
  zet('cands','klant'); zet('vacs','klant'); zet('contacten','klant'); zet('kansen','klant'); zet('leads','klant');
  (CRM.state.taken||[]).concat(CRM.state.activiteiten||[], CRM.state.documenten||[])
    .forEach(r => { if(r.entiteit === 'klant' && r.ref === bron.naam) r.ref = doelNaam; });
  CRM.state.clients = CRM.state.clients.filter(c => c.naam !== bron.naam);
  CRM.logActiviteit('klant', doelNaam, 'systeem', `Duplicaat "${bron.naam}" samengevoegd met deze kaart`);
  CRM.toast('Samengevoegd — alles staat nu bij ' + doelNaam, 'ok');
  return true;
}
async function verwijderLegeKlant(naam){
  if(!CRM.demo){
    const {error} = await CRM.sb.from('clients').delete().eq('naam', naam);
    if(error){ CRM.fout('Verwijderen mislukt', error); return false; }
  }
  CRM.state.clients = CRM.state.clients.filter(c => c.naam !== naam);
  CRM.toast('Relatie verwijderd','ok');
  return true;
}
function klantOpruimen(k){
  const n = {
    kandidaten: CRM.kandidaten().filter(c => c.klant === k.naam).length,
    vacatures: (CRM.state.vacs||[]).filter(v => v.klant === k.naam).length,
    contactpersonen: (CRM.state.contacten||[]).filter(x => x.klant === k.naam).length,
    activiteiten: (CRM.state.activiteiten||[]).filter(a => a.entiteit==='klant' && a.ref===k.naam).length
  };
  const delen = Object.entries(n).filter(([,x]) => x).map(([lbl,x]) => `${x} ${lbl}`);
  const leeg = !delen.length;
  const anderen = CRM.state.clients.map(c => c.naam).filter(x => x !== k.naam)
    .sort((a,b) => a.localeCompare(b,'nl'));
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">${h(k.naam)} opruimen</div></div>
    <div class="modal-b">
      ${leeg
        ? `<p class="sub" style="margin:0 0 12px">Aan deze kaart hangt niets — geen kandidaten, vacatures, contactpersonen of geschiedenis. Hij kan veilig weg.</p>`
        : `<p class="sub" style="margin:0 0 12px">Aan deze kaart hangt nog werk: <b>${h(delen.join(' · '))}</b>.
             Verwijderen zou dat allemaal losknippen. Kies daarom de goede kaart — alles verhuist daarheen en dit duplicaat verdwijnt.</p>
           <div class="f-row"><label for="opr_doel">Samenvoegen met</label>
             <select id="opr_doel"><option value="">Kies de goede kaart…</option>
               ${anderen.map(x => `<option>${h(x)}</option>`).join('')}</select></div>`}
    </div>
    <div class="modal-f">
      <button class="btn ghost" data-mclose>Annuleren</button>
      ${leeg
        ? `<button class="btn" id="opr_weg" style="background:var(--red)">Definitief verwijderen</button>`
        : `<button class="btn" id="opr_ok">Samenvoegen en duplicaat verwijderen</button>`}
    </div>`, {onOpen(m){
    const weg = m.querySelector('#opr_weg');
    if(weg) weg.onclick = async () => {
      if(!(await CRM.bevestig(`"${k.naam}" definitief verwijderen?`))) return;
      CRM.modal.close();
      /* Vervangen: "vorige" hoort niet terug te gaan naar een relatie die
         er niet meer is. */
      if(await verwijderLegeKlant(k.naam)) CRM.ga('klanten', {}, {vervang:true});
    };
    const ok = m.querySelector('#opr_ok');
    if(ok) ok.onclick = async () => {
      const doel = m.querySelector('#opr_doel').value;
      if(!doel) return CRM.toast('Kies eerst de kaart waar alles heen moet','err');
      if(!(await CRM.bevestig(`Alles van "${k.naam}" verhuizen naar "${doel}" en het duplicaat verwijderen?`))) return;
      CRM.modal.close();
      if(await voegKlantenSamen(k, doel)) CRM.ga('klanten', {id: doel});
    };
  }});
}

async function bewaarKlant(naam, wijziging){
  const i = CRM.state.clients.findIndex(c => c.naam === naam);
  if(i < 0) return false;
  Object.assign(CRM.state.clients[i], wijziging);
  if(!CRM.demo){
    const {error} = await CRM.sb.from('clients').update(wijziging).eq('naam', naam);
    if(error){ CRM.fout('Opslaan mislukt', error); return false; }
  }
  CRM.toast('Opgeslagen','ok');
  return true;
}
/* ─── Relatie wordt vanzelf klant ─────────────────────────────────
   Staat er een kandidaat geplaatst (Contract getekend of Gestart), dan
   is de fase geen mening meer: dit ís een klant. De pijplijn, een import
   of een andere module kan die plaatsing gedaan hebben zonder de relatie
   aan te raken — daarom controleert deze module het zelf bij elke render
   (goedkoop: leest de bestaande index). Fase 'Afgerond' = actieve klant
   (CRM.SALES_KLANT in js/data.js). Tjeerd, 4 aug 2026: "relaties moeten
   de status klant krijgen als er kandidaten zijn geplaatst." */
let _autoKlantLoopt = false;
async function autoKlantFase(){
  if(_autoKlantLoopt) return;
  const ix = index();
  const doen = (CRM.state.clients || []).filter(k =>
    !CRM.SALES_KLANT.includes(k.fase)
    && (ix.kand.get(k.naam) || []).some(c => CRM.PLACED.includes(c.fase)));
  if(!doen.length) return;
  _autoKlantLoopt = true;
  try{
    for(const k of doen){
      const oud = k.fase || '—';
      const wijziging = {fase:'Afgerond', fase_sinds:CRM.todayISO()};
      Object.assign(k, wijziging);
      if(!CRM.demo){
        const {error} = await CRM.sb.from('clients').update(wijziging).eq('naam', k.naam);
        if(error){ console.warn('autoKlantFase', k.naam, error); continue; }
      }
      CRM.logActiviteit('klant', k.naam, 'fase',
        `Fase automatisch op Afgerond gezet (was: ${oud}) — er staat een kandidaat geplaatst`);
      CRM.toast(`${k.naam} staat nu als klant (Afgerond) — er is een kandidaat geplaatst`, 'ok');
    }
  }finally{ _autoKlantLoopt = false; }
  if(CRM.view === 'klanten') CRM.render();
}

/* Team opslaan — clients.team bestaat pas na supabase/import-aanvulling.sql.
   Ontbreekt de kolom nog, dan lokaal bijhouden en netjes uitleggen in
   plaats van een kale databasefout. */
async function bewaarTeam(k, team){
  const i = CRM.state.clients.findIndex(c => c.naam === k.naam);
  if(i >= 0) CRM.state.clients[i].team = team;
  k.team = team;
  if(!CRM.demo){
    const {error} = await CRM.sb.from('clients').update({team}).eq('naam', k.naam);
    if(error){
      if(/team.*(column|schema)|column.*team|schema cache/i.test(error.message||''))
        return CRM.toast('Kolom "team" bestaat nog niet — draai eerst supabase/import-aanvulling.sql','err');
      return CRM.fout('Opslaan mislukt', error);
    }
  }
  CRM.toast('Opgeslagen','ok');
}
/* CAO los opslaan — zelfde reden als bewaarTeam: de kolom bestaat pas na
   supabase/nog-te-draaien.sql, en tot die tijd mag een mislukte cao-update
   de rest van het klantformulier niet meeslepen. */
async function bewaarCao(k, cao){
  const i = CRM.state.clients.findIndex(c => c.naam === k.naam);
  if(i >= 0) CRM.state.clients[i].cao = cao;
  k.cao = cao;
  if(!CRM.demo){
    const {error} = await CRM.sb.from('clients').update({cao}).eq('naam', k.naam);
    if(error){
      if(/cao.*(column|schema)|column.*cao|schema cache/i.test(error.message||''))
        return CRM.toast('Kolom "cao" bestaat nog niet — draai eerst supabase/nog-te-draaien.sql','err');
      return CRM.fout('CAO opslaan mislukt', error);
    }
  }
}
async function bewaarRij(tabel, veld, rij, bestaat){
  const lijst = CRM.state[veld];
  const i = lijst.findIndex(r => String(r.id) === String(rij.id));
  if(i >= 0) Object.assign(lijst[i], rij); else lijst.unshift(rij);
  verversIndex();
  if(!CRM.demo){
    if(bestaat){
      const {error} = await CRM.sb.from(tabel).update(rij).eq('id', rij.id);
      if(error) return CRM.fout('Opslaan mislukt', error);
    }else{
      /* Bij nieuw: het door de database gegenereerde id (uuid) terughalen,
         anders is de rij lokaal niet te bewerken tot de volgende reload. */
      const {data, error} = await CRM.sb.from(tabel).insert(rij).select().single();
      if(error) return CRM.fout('Opslaan mislukt', error);
      if(data) Object.assign(rij, data);
    }
  }
  CRM.toast('Opgeslagen','ok');
}
async function verwijderRij(tabel, veld, id){
  CRM.state[veld] = CRM.state[veld].filter(r => String(r.id) !== String(id));
  verversIndex();
  if(!CRM.demo){
    const {error} = await CRM.sb.from(tabel).delete().eq('id', id);
    if(error) return CRM.fout('Verwijderen mislukt', error);
  }
  CRM.toast('Verwijderd','ok');
}

/* Afspraken apart: eigen tabel, eigen afscherming, en in demo geen
   database maar localStorage (de tabel bestaat daar niet). */
async function bewaarAfspraak(rij, bestaat){
  /* Sinds 5 aug 2026 mag het hele team afspraken vastleggen (besluit
     Tjeerd: "de AM's moeten ook commerciële afspraken erin kunnen
     zetten"). De databaseregel die dat regelt staat in
     supabase/nog-te-draaien.sql (blok 2, afspraken_team); zolang die
     niet gedraaid is weigert de database een teamlid nog — en dán moet
     dat HARDOP: de stille weigering van vóór 5 aug zette wél een
     "vastgelegd"-regel in het logboek terwijl het blok leeg bleef. */
  const lijst = CRM.state.afspraken || (CRM.state.afspraken = []);
  const i = lijst.findIndex(r => String(r.id) === String(rij.id));
  if(i >= 0) Object.assign(lijst[i], rij); else lijst.unshift(rij);
  if(CRM.demo){ P.set('afspraken', lijst); CRM.toast('Opgeslagen','ok'); return true; }
  const nu = new Date().toISOString();
  const q = bestaat
    ? CRM.sb.from('crm_afspraken').update(Object.assign({}, rij, {updated_at:nu})).eq('id', rij.id)
    : CRM.sb.from('crm_afspraken').insert(rij);
  const {error} = await q;
  if(error){
    if(TABEL_WEG(error)){ CRM.toast('Tabel crm_afspraken bestaat nog niet — draai eerst supabase/schema.sql','err'); return false; }
    if(RLS_DICHT(error)){
      CRM.toast('De database laat alleen Tjeerd nog schrijven — draai blok 2 van supabase/nog-te-draaien.sql, dan kan het hele team dit','err');
      return false;
    }
    CRM.fout('Opslaan mislukt', error);
    return false;
  }
  CRM.toast('Opgeslagen','ok');
  return true;
}
/* Een weigering door row-level security is geen storing maar een regel
   die nog niet is omgezet — dat verdient een uitleg, geen kale fout. */
const RLS_DICHT = e => /row.level security|policy|42501/i.test(String((e && (e.message + ' ' + e.code)) || ''));
async function verwijderAfspraak(id){
  CRM.state.afspraken = (CRM.state.afspraken || []).filter(r => String(r.id) !== String(id));
  if(CRM.demo){ P.set('afspraken', CRM.state.afspraken); CRM.toast('Verwijderd','ok'); return; }
  const {error} = await CRM.sb.from('crm_afspraken').delete().eq('id', id);
  if(error){
    if(RLS_DICHT(error))
      return CRM.toast('De database laat alleen Tjeerd nog schrijven — draai blok 2 van supabase/nog-te-draaien.sql','err');
    return CRM.fout('Verwijderen mislukt', error);
  }
  CRM.toast('Verwijderd','ok');
}

/* ═══════════════════════════════════════════════════════════════
   OVERZICHT
   ═══════════════════════════════════════════════════════════════ */
function overzicht(mount, acties){
  acties.innerHTML = `<div class="seg" id="kl_seg">
      <button data-w="kaarten" class="${F.weergave==='kaarten'?'on':''}">Kaarten</button>
      <button data-w="tabel"   class="${F.weergave==='tabel'?'on':''}">Tabel</button>
      <button data-w="kaart"   class="${F.weergave==='kaart'?'on':''}">Kaart</button>
    </div>
    <button class="btn sm" id="kl_nieuw">+ Relatie</button>`;
  acties.querySelector('#kl_nieuw').onclick = () => nieuweRelatie();
  acties.querySelectorAll('#kl_seg button').forEach(b => b.onclick = () => { zet('weergave', b.dataset.w); CRM.render(); });
  /* Doorklik naar het overzicht van alle contactpersonen. Staat hier en niet
     in het menu: het hoort bij Relaties, en de zijbalk heeft al twaalf items. */
  if(CRM.contactKaart) CRM.contactKaart.lijstKnop(acties);

  /* Kaartweergave: de kaart-engine (js/source.js) tekent hier. Deze module
     bouwt zelf géén kaart — alleen de aanroep, met nette terugval. */
  if(F.weergave === 'kaart'){
    mount.innerHTML = '<div id="kl_kaart" class="kl-kaartwrap"></div>';
    const el = mount.querySelector('#kl_kaart');
    if(typeof CRM.kaartRender === 'function') CRM.kaartRender(el, {lens:'klanten'});
    else el.innerHTML = CRM.ui.leeg('Kaart wordt geladen…','De kaartweergave is nog niet beschikbaar.');
    return;
  }

  const eigenaren = uniek(CRM.state.clients.map(c=>c.eigenaar));
  const branches  = uniek(CRM.state.clients.map(c=>c.branche));

  mount.innerHTML = `
    <div class="stack">
      <div class="card pad">
        <div class="row kl-fil">
          <div class="searchbox" style="flex:1;max-width:300px">
            <input type="search" id="kl_zoek" autocomplete="off" placeholder="Zoek op naam, plaats of branche…" value="${h(F.zoek)}">
          </div>
          <select id="kl_fase" style="width:auto">
            <option value="">Alle fases</option>
            ${CRM.SALES_FASES.map(f=>`<option value="${h(f.k)}"${F.fase===f.k?' selected':''}>${h(f.k)}</option>`).join('')}
            <option value="__geen"${F.fase==='__geen'?' selected':''}>Zonder fase</option>
          </select>
          <select id="kl_eig" style="width:auto">
            <option value="">Alle eigenaren</option>
            ${eigenaren.map(e=>`<option value="${h(e)}"${F.eigenaar===e?' selected':''}>${h(e)}</option>`).join('')}
          </select>
          <select id="kl_br" style="width:auto">
            <option value="">Alle branches</option>
            ${branches.map(b=>`<option value="${h(b)}"${F.branche===b?' selected':''}>${h(b)}</option>`).join('')}
          </select>
          <select id="kl_sort" style="width:auto">
            <option value="naam"${F.sort==='naam'?' selected':''}>Sorteer op naam</option>
            <option value="contact"${F.sort==='contact'?' selected':''}>Langst geen contact</option>
            <option value="vacatures"${F.sort==='vacatures'?' selected':''}>Meeste open vacatures</option>
            <option value="traject"${F.sort==='traject'?' selected':''}>Meeste lopende kandidaten</option>
          </select>
          <!-- <button>, geen <span>: dit zijn filters die je aan- en uitzet,
               dus ze horen in de tabvolgorde te staan en aria-pressed hoort
               de stand te vertellen. -->
          <button type="button" class="chip btn-like${F.mijn?' on':''}" id="kl_mijn" aria-pressed="${F.mijn}">Mijn relaties</button>
          <button type="button" class="chip btn-like${F.actief?' on':''}" id="kl_act" aria-pressed="${F.actief}">Alleen klanten (actief)</button>
          <span class="spacer"></span>
          <span class="meta num" id="kl_telling"></span>
        </div>
      </div>
      <div id="kl_lijst"></div>
    </div>`;

  const zoekEl = mount.querySelector('#kl_zoek');
  zoekEl.oninput = CRM.debounce(() => { zet('zoek', zoekEl.value); lijst(mount); }, 200);
  mount.querySelector('#kl_fase').onchange = e => { zet('fase',     e.target.value); lijst(mount); };
  mount.querySelector('#kl_eig').onchange  = e => { zet('eigenaar', e.target.value); lijst(mount); };
  mount.querySelector('#kl_br').onchange   = e => { zet('branche',  e.target.value); lijst(mount); };
  mount.querySelector('#kl_sort').onchange = e => { zet('sort',     e.target.value); lijst(mount); };
  /* currentTarget, niet target: bij een <button> kan de klik op een tekstknoop
     of een span binnenin landen en dan zette de oude code de klasse op het
     verkeerde element (chip bleef "uit" staan terwijl het filter aan was). */
  const knopFilter = (sel, sleutel) => {
    const b = mount.querySelector(sel);
    b.onclick = () => {
      zet(sleutel, !F[sleutel]);
      b.classList.toggle('on', F[sleutel]);
      b.setAttribute('aria-pressed', String(F[sleutel]));
      lijst(mount);
    };
  };
  knopFilter('#kl_mijn','mijn');
  knopFilter('#kl_act','actief');
  lijst(mount);
}

function gefilterd(){
  const actieveNamen = new Set(CRM.actieveKlanten().map(c=>c.naam));
  const q = String(F.zoek||'').trim().toLowerCase();
  const rijen = CRM.state.clients.filter(k => {
    if(F.fase === '__geen'){ if(k.fase) return false; }
    else if(F.fase && k.fase !== F.fase) return false;
    if(F.eigenaar && k.eigenaar !== F.eigenaar) return false;
    if(F.branche  && k.branche  !== F.branche)  return false;
    if(F.mijn     && !CRM.isVanMij(k))          return false;
    if(F.actief   && !actieveNamen.has(k.naam)) return false;
    if(q && ![k.naam,k.locatie,k.branche,k.eigenaar,k.fase].join(' ').toLowerCase().includes(q)) return false;
    return true;
  }).map(k => {
    const lc = laatsteContact(k);
    /* Dagen hier één keer uitrekenen: de sortering vergeleek anders per
       paar vier keer een datum en dat is bij 222 relaties zonde. */
    const d = CRM.dagenGeleden(lc);
    return {k, c:cijfers(k.naam), lc, d: d == null ? 9999 : d};
  });

  const srt = {
    naam:      (a,b) => a.k.naam.localeCompare(b.k.naam,'nl'),
    contact:   (a,b) => b.d - a.d || a.k.naam.localeCompare(b.k.naam,'nl'),
    vacatures: (a,b) => b.c.open.length - a.c.open.length || a.k.naam.localeCompare(b.k.naam,'nl'),
    traject:   (a,b) => b.c.lopend.length - a.c.lopend.length || a.k.naam.localeCompare(b.k.naam,'nl')
  }[F.sort];
  if(srt) rijen.sort(srt);
  return rijen;
}

function lijst(mount){
  const rijen = gefilterd();
  const wrap = mount.querySelector('#kl_lijst');
  const tel  = mount.querySelector('#kl_telling');
  if(tel) tel.textContent = rijen.length + (rijen.length === 1 ? ' relatie' : ' relaties');

  if(!rijen.length){
    wrap.innerHTML = CRM.ui.leeg('Geen relaties gevonden','Pas je zoekopdracht of filters aan.');
    return;
  }

  if(F.weergave === 'tabel'){
    wrap.innerHTML = `<div class="tblwrap"><table class="tbl"><thead><tr>
        <th>Klant</th><th>Branche</th><th>Locatie</th><th>Fase</th><th>Eigenaar</th>
        <th class="n">Open vac.</th><th class="n">In traject</th><th class="n">Geplaatst</th><th>Laatste contact</th>
      </tr></thead><tbody>${rijen.map(({k,c,lc}) => `
        <tr${CRM.ui.frand(k.fase ? CRM.salesKleur(k.fase) : '', 'clickable')} data-k="${h(k.naam)}">
          <td><b>${h(k.naam)}</b></td>
          <td class="sub">${h(k.branche||'—')}</td>
          <td class="sub">${h(k.locatie||'—')}</td>
          <td>${faseChip(k.fase)}</td>
          <td class="sub">${h(k.eigenaar||'—')}</td>
          <td class="n">${c.open.length}</td>
          <td class="n">${c.lopend.length}</td>
          <td class="n">${c.nu.length}</td>
          <td class="sub num">${h(CRM.geleden(lc)||'nooit')}</td>
        </tr>`).join('')}</tbody></table></div>`;
  } else {
    wrap.innerHTML = `<div class="grid c3">${rijen.map(({k,c,lc}) => {
      const d = CRM.dagenGeleden(lc);
      /* De rand links is de gedeelde kleurtaal (zie .frand in base.css): op
         een grid van tweehonderd relaties zie je zo in één blik wie prospect
         is en wie klant, zonder de fasechip te lezen. Zonder fase geen rand. */
      return `<div${CRM.ui.frand(k.fase ? CRM.salesKleur(k.fase) : '', 'card kl-kaart')} data-k="${h(k.naam)}">
        <div class="kl-kkop">
          <div class="kl-kop">
            <div style="min-width:0;flex:1">
              <div class="kl-naam trunc">${h(k.naam)}</div>
              <div class="meta trunc">${h([k.branche,k.locatie].filter(Boolean).join(' · ')||'—')}</div>
            </div>
          </div>
          <div class="row tight" style="margin-top:8px">${faseChip(k.fase)}
            ${k.eigenaar?`<span class="chip">${h(k.eigenaar)}</span>`:''}</div>
        </div>
        <div class="card-b kl-klijf">
          <div class="kl-stats">
            <div><b class="num">${c.open.length}</b><span>open vacatures</span></div>
            <div><b class="num">${c.lopend.length}</b><span>in traject</span></div>
            <div><b class="num">${c.nu.length}</b><span>geplaatst</span></div>
          </div>
          <div class="kl-foot">
            <span class="meta">Laatste contact</span>
            <span class="meta num${d!=null&&d>30?' let':''}">${h(CRM.geleden(lc)||'nooit')}</span>
          </div>
        </div></div>`;
    }).join('')}</div>`;
  }
  wrap.querySelectorAll('[data-k]').forEach(el => el.onclick = () => CRM.ga('klanten',{id:el.dataset.k}));
}

/* ═══════════════════════════════════════════════════════════════
   KLANTKAART — dossier met zijrail: kop bovenaan, links een vaste
   rail (gegevens · contactpersonen · open taken) die in beeld
   blijft, rechts de werkruimte met de tabs.
   ═══════════════════════════════════════════════════════════════ */
const TABS = ['vacatures','kandidaten','activiteiten','evaluaties','documenten'];
let klantOpen = null, tabActief = 'vacatures', groepeer = P.get('groepeer','fase');
/* Accountnotitie: staat in bewerkstand zolang er niets is (niets te
   bewaren) of zolang je zelf op "Bewerken" hebt gedrukt. Ná opslaan valt
   hij terug naar leestand — een tekstveld dat voor altijd openstaat geeft
   geen idee of je laatste wijziging ook echt vastligt.
   (Tjeerd, 13 aug 2026: "opslaan is opslaan".) */
let notitieBewerken = false;

/* ─── Twee indelingen van de kaart (Tjeerd, 4 aug 2026) ───────────
   Bij een relatie zónder vacatures ben je aan het bellen en noteren: de
   kaart opent dan op Activiteiten & notities (volle breedte) en de
   contactpersonen staan linksboven — daar wil je snel naartoe. Zodra er
   een vacature is, draait het om de opdrachten en opent de kaart zoals
   vanouds op Vacatures, met het compacte activiteitenblok links. De
   kaart kiest zelf; er valt niets in te stellen. */
const salesModus = naam => !(CRM.vacaturesVan?.(naam) || []).length;
const eersteTab  = naam => salesModus(naam) ? 'activiteiten' : 'vacatures';
let contactZoek = '', contactAlles = false;

function kaart(mount, acties, naam){
  const k = CRM.klant(naam);
  if(!k){
    acties.innerHTML = '';
    mount.innerHTML = CRM.ui.leeg('Klant niet gevonden', naam + ' staat niet in het systeem.',
      '<button class="btn ghost" id="kl_terug">Terug naar overzicht</button>');
    mount.querySelector('#kl_terug').onclick = () => CRM.ga('klanten');
    return;
  }
  if(klantOpen !== naam){ klantOpen = naam; tabActief = eersteTab(naam); contactZoek = ''; contactAlles = false; notitieBewerken = false; }
  if(!TABS.includes(tabActief)) tabActief = eersteTab(naam);

  const c = cijfers(naam);

  acties.innerHTML = `
    <button class="btn ghost sm" id="k_terug">← Overzicht</button>
    <button class="btn ghost sm" id="k_bewerk">Gegevens bewerken</button>
    ${CRM.pva ? '<button class="btn ghost sm" id="k_pva">Plan van aanpak</button>' : ''}
    ${CRM.swo ? '<button class="btn ghost sm" id="k_swo">Samenwerkingsovereenkomst</button>' : ''}`;
  acties.querySelector('#k_terug').onclick  = () => CRM.ga('klanten');
  acties.querySelector('#k_bewerk').onclick = () => klantModal(k);
  /* Documentgeneratoren (js/pva.js, js/swo.js). Ze openen als paneel over de
     kaart heen, dus je blijft in de context van deze klant. */
  acties.querySelector('#k_pva')?.addEventListener('click', () => CRM.pva.open({klant:k.naam}));
  acties.querySelector('#k_swo')?.addEventListener('click', () => CRM.swo.open({klant:k.naam}));

  mount.innerHTML = `
    <div class="stack">
      ${kopHtml(k, c)}
      <div class="kl-dossier">
        <aside class="kl-rail">
          ${/* Twee indelingen (Tjeerd, 4 aug 2026). Bij een sales-relatie
               zonder vacatures staat de hele activiteitenstroom al groot in
               het hoofdvlak (eerste tab) — het compacte blok hier zou
               hetzelfde twee keer tonen. Linksboven staan dan de
               contactpersonen: daar wil je snel naartoe. Bij een klant mét
               vacatures blijft het activiteitenblok bovenaan, zodat je ziet
               waar een collega mee bezig is (Tjeerd, 3 aug 2026: "iedereen
               moet direct zien waar iedereen mee bezig is"). */
            salesModus(k.naam)
              ? (CRM.contactKaart ? CRM.contactKaart.railHtml(k.naam) : contactBlokHtml())
              : notitiesBlokHtml()}
          ${gegevensHtml(k)}
          ${afspraakBlokHtml()}
          ${caoBlokHtml(k)}
          ${salesModus(k.naam)
            ? ''
            : (CRM.contactKaart ? CRM.contactKaart.railHtml(k.naam) : contactBlokHtml())}
          ${afsprakenBlokHtml()}
          ${mailwisselingBlokHtml(k)}
          ${takenBlokHtml()}
        </aside>
        <div class="kl-werk">
          ${signalenHtml(k, c, laatsteContact(k))}
          <div>
            <div class="tabs" id="k_tabs">${tabsHtml(k, c)}</div>
            <div id="k_tabinhoud"></div>
          </div>
        </div>
      </div>
    </div>`;

  /* Snelacties in de kop */
  /* Bellen: eerst écht bellen (tel: opent FaceTime, die het gesprek naar de
     iPhone doorzet), en daarna meteen het venster om vast te leggen wat er
     besproken is — zo is één klik het hele ritueel: bellen én loggen. Het
     nummer komt van de klant, en anders van het hoofdcontact — dezelfde
     terugval als de knop Mailen hieronder. Geen nummer? Dan alleen het
     logvenster, zoals voorheen. */
  mount.querySelector('#k_bel').onclick     = () => {
    const hoofd = (CRM.state.contacten||[]).filter(x => x.klant === k.naam && x.telefoon)
      .sort((a,b) => (b.hoofd?1:0) - (a.hoofd?1:0))[0];
    const nummer = k.telefoon || (hoofd && hoofd.telefoon) || '';
    if(nummer) location.href = 'tel:' + String(nummer).replace(/[^\d+]/g,'');
    logVia(k,'bel','Wat is er besproken?');
  };
  /* WhatsApp: zelfde nummer-terugval als Bellen (klant → hoofdcontact),
     zelfde ritueel — appen én meteen vastleggen (Tjeerd, 10 sep 2026). */
  mount.querySelector('#k_app').onclick     = () => {
    const hoofd = (CRM.state.contacten||[]).filter(x => x.klant === k.naam && x.telefoon)
      .sort((a,b) => (b.hoofd?1:0) - (a.hoofd?1:0))[0];
    const wa = CRM.waHref(k.telefoon || (hoofd && hoofd.telefoon) || '');
    if(wa) window.open(wa, '_blank', 'noopener');
    else CRM.toast('Geen telefoonnummer bij deze klant of het hoofdcontact', 'err');
    if(wa) logVia(k,'whatsapp','Wat heb je geappt?');
  };
  /* Mailen: altijd het opstelvenster, in elke fase (Tjeerd, 1 dec 2026).
     Voorheen viel de knop zonder adres of koppeling stil terug op "waarover
     ging de mail?". Achteraf vastleggen kan nog bij de uitkomstknoppen. */
  mount.querySelector('#k_mail').onclick    = () => CRM.mailUI.aanKlant(k.naam,
    () => { tabActief = 'activiteiten'; CRM.render(); });
  mount.querySelector('#k_plan').onclick    = () => planModal(k);
  mount.querySelector('#k_notitie').onclick = () => logVia(k,'notitie','Wat wil je onthouden? Tip: @collega stuurt diegene een melding.');
  mount.querySelector('#k_taak').onclick    = () => nieuweTaak(k);

  /* Rail: gegevens bewerken */
  mount.querySelector('#gg_bewerk').onclick = () => klantModal(k);

  /* Fase wisselen — zelfde gedrag als het salesbord: fase + fase_sinds
     bijwerken en de wissel loggen. Gedeeld tussen de chip in de zijbalk
     én de chip in de kop naast de naam: Tjeerd zocht hem daar (4 aug
     2026, "ik zie nergens dat ik de fase kan veranderen"). */
  const bindFaseWissel = btn => { if(btn) btn.onclick = () => {
    const sel = document.createElement('select');
    sel.className = 'kl-fasesel';
    sel.innerHTML = `<option value=""${!k.fase?' selected':''}>Zonder fase</option>` +
      CRM.SALES_FASES.map(f => `<option value="${h(f.k)}"${k.fase===f.k?' selected':''}>${h(f.k)}</option>`).join('');
    btn.replaceWith(sel); sel.focus();
    let klaar = false;
    const sluit = async bewaren => {
      if(klaar) return; klaar = true;
      const nieuw = sel.value;
      let feest = null;
      if(bewaren && nieuw !== (k.fase||'')){
        const oud = k.fase || '—';
        const w = {fase:nieuw, fase_sinds:CRM.todayISO()};
        /* Getekend = nieuwe klant: eerst op wiens naam (Tjeerd, 9 nov 2026). */
        if(CRM.SALES_KLANT.includes(nieuw) && !CRM.SALES_KLANT.includes(k.fase) && CRM.feest?.kiesAM){
          const am = await CRM.feest.kiesAM(k.naam, k.eigenaar || '');
          if(am === null){ CRM.render(); return; }
          if(am) w.eigenaar = am;
          feest = am || k.eigenaar || '';
        }
        if(await bewaarKlant(k.naam, w)){
          CRM.logActiviteit('klant', k.naam, 'fase', `Fase gewijzigd: ${oud} → ${nieuw||'—'}`);
          if(feest != null) CRM.feest.klantGetekend({klant:k.naam, am:feest});
        }
      }
      CRM.render();
    };
    sel.onchange  = () => sluit(true);
    /* Chrome's nieuwe zoekbare select-picker vuurt blur vóór change — met
       blur=annuleren ging elke keuze verloren en bleef de fase op Lead
       hangen (Tjeerd, 10 sep 2026). Blur bewaart daarom nu ook, met een
       korte vertraging zodat een change die er nog aankomt altijd eerst
       gaat; is er niets gewijzigd, dan valt er niets te bewaren. Escape
       blijft de echte annuleerknop. */
    sel.onblur    = () => setTimeout(() => sluit(true), 200);
    sel.onkeydown = e => { if(e.key === 'Escape'){ e.preventDefault(); sluit(false); } };
  }; };
  bindFaseWissel(mount.querySelector('#gg_fase'));
  bindFaseWissel(mount.querySelector('#kop_fase'));

  /* Rail: contactpersonen. Elke regel is nu een knop naar de eigen kaart van
     die persoon — daar staat de geschiedenis, wie er via hem is aangenomen en
     hoe lang je hem niet gesproken hebt. Zie js/contactkaart.js. */
  if(CRM.contactKaart) CRM.contactKaart.bindRail(mount, k.naam);
  else {
    const ctLijst = mount.querySelector('#ct_lijst');
    const ctZoek  = mount.querySelector('#ct_zoek');
    ctZoek.oninput = () => { contactZoek = ctZoek.value; contactLijst(ctLijst, k); };
    mount.querySelector('#ct_nieuw').onclick = () => contactModal(k, null);
    contactLijst(ctLijst, k);
  }

  /* Rail: commerciële afspraken (alleen achter CRM.canSeeMoney) */
  railAfspraak(mount, k);

  /* CAO-voorwaardenkaart: uitlezen-knop + eerder uitgelezen tekst erbij. */
  bindCao(mount, k);

  /* Rail: komende afspraken (alleen met gekoppelde Outlook) */
  railAfspraken(mount, k);
  railMailwisseling(mount, k);

  /* Rail: open taken */
  mount.querySelector('#rt_nieuw').onclick = () => nieuweTaak(k);
  railTaken(mount.querySelector('#rt_lijst'), k);

  /* Rail: notities — altijd zichtbaar zodat AM's van elkaar weten wat er
     gezegd is, ongeacht in welke tab je werkt. */
  railNotities(mount, k);

  mount.querySelectorAll('#k_tabs .tab').forEach(b => b.onclick = () => {
    tabActief = b.dataset.t;
    mount.querySelectorAll('#k_tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.t === tabActief));
    tabInhoud(mount, k);
  });
  tabInhoud(mount, k);
}

/* Kop: naam + fase, één gedempte feitenregel, contactlinks en snelacties. */
function kopHtml(k, c){
  const feiten = [
    c.ooit.length ? `<span class="num">${c.ooit.length}</span> plaatsing${c.ooit.length===1?'':'en'}` : '',
    c.open.length ? `<span class="num">${c.open.length}</span> open vacature${c.open.length===1?'':'s'}` : '',
    k.sinds ? `klant sinds <span class="num">${h(maandJaar(k.sinds))}</span>` : ''
  ].filter(Boolean).join('<span class="kl-sep"> · </span>');
  const contact = [
    k.telefoon ? `<a href="tel:${h(String(k.telefoon).replace(/\s/g,''))}" class="num">${h(k.telefoon)}</a>` : '',
    k.telefoon && CRM.waHref(k.telefoon) ? `<a href="${h(CRM.waHref(k.telefoon))}" target="_blank" rel="noopener" title="Open WhatsApp (Web) bij dit nummer">WhatsApp</a>` : '',
    k.email    ? `<a href="mailto:${h(k.email)}">${h(k.email)}</a>` : '',
    veiligeUrl(k.website) ? `<a href="${h(veiligeUrl(k.website))}" target="_blank" rel="noopener">Website</a>` : ''
  ].filter(Boolean).join('<span class="kl-sep">·</span>');
  return `<div class="card"><div class="card-b kl-hero">
      <div style="min-width:0;flex:1">
        <div class="row tight" style="gap:10px;align-items:center">
          <div class="h1" style="font-size:24px">${h(k.naam)}</div>
          ${/* De chip is een knop: hier zocht Tjeerd de fasewissel
               (4 aug 2026), niet in de zijbalk. */''}
          <button type="button" class="kl-fasewissel" id="kop_fase"
            title="Klik om de fase te wisselen">${faseChip(k.fase)}<span class="kl-fasepijl">▾</span></button>
        </div>
        <div class="meta" style="margin-top:7px">${h([k.eigenaar?'AM '+k.eigenaar:'', k.locatie, k.branche].filter(Boolean).join(' · ')||'')}</div>
        ${feiten ? `<div class="meta kl-feiten">${feiten}</div>` : ''}
        ${contact ? `<div class="kl-contact">${contact}</div>` : ''}
      </div>
      <div class="row tight kl-snel">
        <button class="btn ghost sm" id="k_bel">Bellen</button>
        <button class="btn ghost sm" id="k_app" title="Opent WhatsApp (Web) bij de klant of het hoofdcontact, en daarna het logvenster">WhatsApp</button>
        <button class="btn ghost sm" id="k_mail">Mailen</button>
        <button class="btn ghost sm" id="k_plan">Inplannen</button>
        <button class="btn ghost sm" id="k_notitie">Notitie</button>
        <button class="btn sm" id="k_taak">+ Taak</button>
      </div>
    </div></div>`;
}

/* ─── Rail: komende afspraken uit Outlook ─────────────────────────
   Alleen als deze gebruiker zijn Outlook gekoppeld heeft; anders
   blijft het blok weg (geen loze belofte op het scherm). ───────── */
function afsprakenBlokHtml(){
  /* Sinds 9 nov 2026 ook zonder eigen koppeling: dan staan hier de
     afspraken van collega's (teamagenda). Inplannen kan alleen met Outlook. */
  const eigen = !!CRM.outlook?.verbonden?.();
  return `<div class="card kl-railkaart kl-r-ag" id="ag_kaart" hidden>
    <div class="card-h"><div class="h2">Komende afspraken</div><span class="spacer"></span>
      ${eigen ? '<button type="button" class="lnk" id="ag_nieuw">+ Afspraak</button>' : ''}</div>
    <div class="card-b" id="ag_lijst"></div></div>`;
}

/* De matching (klantnaam of contact-e-mail in de afspraak) zit sinds
   3 aug 2026 in CRM.opvolging.agendaIndex — het Sales-bord leest hem ook,
   en met één gedeelde regel én één gedeelde cache kunnen de kaart en het
   bord nooit iets anders beweren over dezelfde klant. */
function railAfspraken(root, k){
  const kaart = root.querySelector('#ag_kaart'); if(!kaart) return;
  const lijst = kaart.querySelector('#ag_lijst');

  Promise.resolve(CRM.opvolging.agendaIndex(30)).then(idx => {
    if(!idx) return;
    const raak = (idx.get(k.naam) || []).slice(0, 5);
    if(!raak.length){ kaart.hidden = true; return; }
    kaart.hidden = false;
    const nieuw = kaart.querySelector('#ag_nieuw');
    if(nieuw) nieuw.onclick = () => planModal(k);
    lijst.innerHTML = `<div class="kl-afspraken">${raak.map((e, i) => {
      const dt = new Date(e.start);
      const wanneer = isNaN(dt) ? '' : CRM.fmtDateShort(e.start) + ' · ' +
        dt.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
      const waar = e.online ? 'Teams' : (e.locatie || '');
      return `<div class="kl-afspraak">
        <b class="trunc">${h(e.titel||'Afspraak')}</b>
        <div class="meta num">${h(wanneer)}${waar ? ' · ' + h(waar) : ''}${e.van ? ' · agenda van ' + h(e.van) : ''}</div>
        ${e.id ? `<div class="kl-ag-acties">
          ${e.organisator ? `<button type="button" class="lnk" data-agwijzig="${i}">aanpassen</button>` : ''}
          <button type="button" class="lnk" data-agweg="${i}">${e.organisator ? 'verwijderen' : 'afslaan'}</button>
          ${/^https:\/\//.test(String(e.link||'')) ? `<a class="lnk" href="${h(e.link)}" target="_blank" rel="noopener">Outlook ↗</a>` : ''}
        </div>` : ''}
      </div>`;
    }).join('')}</div>`;
    lijst.querySelectorAll('[data-agwijzig]').forEach(b => b.onclick = () => afspraakAanpassen(k, raak[Number(b.dataset.agwijzig)]));
    lijst.querySelectorAll('[data-agweg]').forEach(b => b.onclick = () => afspraakWeghalen(k, raak[Number(b.dataset.agweg)]));
  }).catch(e => console.warn('agenda klantkaart', e));
}

/* Aanpassen: datum, tijd, duur, onderwerp en locatie. Genodigden krijgen
   de wijziging vanzelf van Outlook (dat zeggen we er ook bij). */
function afspraakAanpassen(k, e){
  if(!e || !e.id) return;
  const lok = String(e.start || '');
  const datum = lok.slice(0, 10), tijd = lok.slice(11, 16);
  const duur = Math.max(15, Math.round((new Date(e.eind) - new Date(e.start)) / 60000) || 45);
  const anderen = (e.deelnemers || []).filter(a => a.toLowerCase() !== String(CRM.outlook.accountNaam()).toLowerCase());
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Afspraak aanpassen</div>
      <p class="sub" style="margin:6px 0 0">${h(k.naam)}</p></div>
    <div class="modal-b">
      <div class="f-row"><label>Onderwerp</label><input type="text" id="ka_titel" value="${h(e.titel||'')}"></div>
      <div class="f-grid">
        <div class="f-row"><label>Datum</label><input type="date" id="ka_datum" value="${h(datum)}"></div>
        <div class="f-row"><label>Tijd</label><input type="time" id="ka_tijd" value="${h(tijd)}"></div>
        <div class="f-row"><label>Duur</label><select id="ka_duur">${[...new Set([...DUREN, duur])].sort((a,b)=>a-b).map(n =>
          `<option value="${n}"${n===duur?' selected':''}>${n} minuten</option>`).join('')}</select></div>
        <div class="f-row"><label>Locatie</label><input type="text" id="ka_loc" value="${h(e.online ? '' : (e.locatie||''))}"
          ${e.online ? 'placeholder="Teams"' : ''}></div>
      </div>
      ${anderen.length ? `<p class="meta" style="margin:8px 0 0">${anderen.length === 1 ? 'De genodigde krijgt' : `De ${anderen.length} genodigden krijgen`} de wijziging vanzelf van Outlook.</p>` : ''}
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="ka_ok">Opslaan</button></div>`, {onOpen(m){
    m.querySelector('#ka_ok').onclick = async ev => {
      const v = s => m.querySelector(s).value.trim();
      if(!v('#ka_datum')) return CRM.toast('Kies een datum','err');
      const knop = ev.currentTarget; knop.disabled = true;
      try{
        await CRM.outlook.afspraakWijzig(e.id, {titel:v('#ka_titel') || e.titel, datum:v('#ka_datum'),
          tijd:v('#ka_tijd') || '10:00', duurMin:Number(v('#ka_duur')) || duur,
          locatie: e.online && !v('#ka_loc') ? (e.locatie || '') : v('#ka_loc')});
        CRM.modal.close();
        await CRM.logActiviteit('klant', k.naam, 'gesprek',
          `Afspraak verzet: ${v('#ka_titel') || e.titel} naar ${CRM.fmtDate(v('#ka_datum'))} ${v('#ka_tijd')}`);
        CRM.toast('Afspraak aangepast in je agenda','ok');
        verversAfspraken(k); CRM.render();
      }catch(err){ knop.disabled = false; CRM.fout('Aanpassen mislukt', err); }
    };
  }});
}

/* Verwijderen (eigen afspraak) of afslaan (afspraak van een ander). Wie er
   een bericht van krijgt, staat in de vraag — geen verrassingen. */
async function afspraakWeghalen(k, e){
  if(!e || !e.id) return;
  const ik = String(CRM.outlook.accountNaam()).toLowerCase();
  const anderen = (e.deelnemers || []).filter(a => a.toLowerCase() !== ik);
  const wieKrijgt = !e.organisator ? 'De organisator krijgt je afmelding.'
    : anderen.length ? `${anderen.length === 1 ? anderen[0] + ' krijgt' : `De ${anderen.length} genodigden krijgen`} een afzegging.`
    : 'Er gaat geen bericht naar iemand: er staan geen genodigden op.';
  const ok = await CRM.bevestig(e.organisator ? 'Afspraak verwijderen?' : 'Afspraak afslaan?',
    `${e.titel || 'Afspraak'} · ${CRM.fmtDateShort(e.start)}. ${wieKrijgt}`);
  if(!ok) return;
  try{
    await CRM.outlook.afspraakWeg(e.id, {organisator:e.organisator, genodigden:anderen.length});
    await CRM.logActiviteit('klant', k.naam, 'gesprek',
      `Afspraak ${e.organisator ? 'verwijderd' : 'afgeslagen'}: ${e.titel || 'Afspraak'} op ${CRM.fmtDate(String(e.start).slice(0,10))}`);
    CRM.toast(e.organisator ? 'Afspraak verwijderd' : 'Afspraak afgeslagen','ok');
    verversAfspraken(k); CRM.render();
  }catch(err){ CRM.fout('Weghalen mislukt', err); }
}
/* ─── Rail: mailwisseling met de hele organisatie ─────────────────
   Tjeerd (4 aug 2026): "je kijkt eerst altijd op de klantenkaart, dat is
   de overview, daarna druk je op de contactpersoon die je moet hebben."
   Het mailblok per contactpersoon bestond al (in het dossier), maar de
   overview toonde niets — dus zag je pas dat er gemaild was als je al
   wist bij wíe je moest kijken. Dit blok bundelt de wisseling met het
   klantadres én alle contactpersonen, nieuwste bovenaan, met de naam
   erbij zodat je weet met wie het gesprek loopt. */
function mailwisselingBlokHtml(k){
  if(!metTeam()) return '';
  const adressen = klantAdressen(k);
  if(!adressen.length) return '';
  return `<div class="card kl-railkaart kl-r-ml" id="ml_kaart" hidden>
    <div class="card-h"><div class="h2">Mailwisseling</div></div>
    <div class="card-b" id="ml_klijst"></div></div>`;
}
/* Alle e-mailadressen van deze relatie: het klantadres + contactpersonen.
   Hooguit zes — meer adressen betekent meer Graph-aanroepen, en een
   relatie met méér dan zes mailende contacten is er in dit bestand niet. */
function klantAdressen(k){
  const uniek = new Map();
  const zet = (adres, naam) => { const a = String(adres||'').trim().toLowerCase();
    if(a && !uniek.has(a)) uniek.set(a, naam || ''); };
  zet(k.email, '');
  (CRM.state.contacten||[]).filter(x => x.klant === k.naam)
    .forEach(ct => zet(ct.email, ct.naam));
  return [...uniek.entries()].slice(0, 6);
}
function railMailwisseling(root, k){
  const kaart = root.querySelector('#ml_kaart'); if(!kaart) return;
  const lijst = kaart.querySelector('#ml_klijst');
  const adressen = klantAdressen(k);
  /* Eigen mail + die van collega's, ontdubbeld (zie mailVoor). */
  mailVoor(adressen, 8).then(alle => {
    if(!alle.length) return;                 // blok blijft weg — geen lege belofte
    kaart.hidden = false;
    lijst.innerHTML = `<div class="ml-lijst">${alle.map(m => mailRegelHtml(m)).join('')}</div>`;
  });
}

/* Na het inplannen: het blokje bijwerken als de klantkaart openstaat.
   Eerst de gedeelde cache legen, anders toont de kaart de zojuist
   ingeplande afspraak pas na vijf minuten. */
function verversAfspraken(k){
  CRM.opvolging.agendaVervers?.();
  if(klantOpen === k.naam && document.getElementById('ag_kaart')) railAfspraken(document, k);
}

/* ─── Rail: gegevens — compacte kaart met de klantvelden ───────── */
function gegevensHtml(k){
  const web = veiligeUrl(k.website);
  let webTekst = '';
  if(web){ try{ webTekst = new URL(web).hostname.replace(/^www\./,''); }catch(e){ webTekst = 'Website'; } }
  const rij = (lbl, val) => `<div class="kl-gg-rij"><span class="kl-gg-lbl">${h(lbl)}</span>
    <span class="kl-gg-val trunc">${val || '<span class="meta">—</span>'}</span></div>`;
  return `<div class="card kl-railkaart kl-r-gg">
    <div class="card-h"><div class="h2">Gegevens</div><span class="spacer"></span>
      <button class="btn sub sm" id="gg_bewerk">Bewerken</button></div>
    <div class="card-b kl-gg">
      ${rij('Fase', `<button type="button" class="chip btn-like kl-fasechip" id="gg_fase"
        title="Klik om de fase te wisselen"><i class="dot" style="background:${CRM.salesKleur(k.fase)}"></i>${h(k.fase||'Zonder fase')}</button>`)}
      ${rij('Telefoon', k.telefoon ? `<a class="num" href="tel:${h(String(k.telefoon).replace(/\s/g,''))}">${h(k.telefoon)}</a>` : '')}
      ${rij('E-mail',   k.email ? `<a href="mailto:${h(k.email)}" title="${h(k.email)}">${h(k.email)}</a>` : '')}
      ${rij('Website',  web ? `<a href="${h(web)}" target="_blank" rel="noopener">${h(webTekst)}</a>` : '')}
      ${rij('Branche',  k.branche ? h(k.branche) : '')}
      ${rij('CAO',      k.cao ? h(k.cao) : '')}
      ${rij('Plaats',   k.locatie ? h(k.locatie) : '')}
      ${rij('Sinds',    k.sinds ? `<span class="num">${h(maandJaar(k.sinds))}</span>` : '')}
      ${rij('Eigenaar', k.eigenaar ? h(k.eigenaar) : '')}
      ${/* "Team" stond hier naast "Eigenaar" en betekende hetzelfde: wie
           gaat er over deze relatie (naam: Tjeerd, 7 aug 2026). Het werd
           nergens op gefilterd of gerapporteerd — alleen opgeslagen en
           getoond. Eén veld is genoeg; de kolom blijft bestaan zodat
           ingevulde waarden niet verdwijnen. */''}
      ${rij('Aangemaakt', k.aangemaakt ? `<span class="num">${h(CRM.fmtDate(k.aangemaakt))}</span>` : '')}
    </div></div>`;
}

/* ═══════════════════════════════════════════════════════════════
   RAIL: COMMERCIËLE AFSPRAKEN
   De brug tussen de samenwerkingsovereenkomst en de facturatie: hier
   staat wat er commercieel is afgesproken, zodat het systeem na een
   getekend contract zelf kan rekenen in plaats van iemand met het
   Word-document erbij.

   PRIVACY: dit hele blok — en élke euro en élk percentage erin —
   staat achter CRM.magOpbrengstZien(). Zonder rechten wordt de kaart niet
   getekend, niets opgehaald en niets berekend. Wat een AM wél moet
   zien (welke velden er nog ontbreken) komt uit
   CRM.fee.watMist(), en dat is bewust bedrag- en percentageloos.
   ═══════════════════════════════════════════════════════════════ */
const feeAan = () => CRM.magOpbrengstZien() && !!CRM.fee;

function afspraakBlokHtml(){
  if(!feeAan()) return '';
  return `<div class="card kl-railkaart kl-r-af" id="af_kaart">
    <div class="card-h"><div class="h2">Commerciële afspraken</div><span class="spacer"></span>
      <button class="btn sub sm" id="af_beheer">Beheren</button></div>
    <div class="card-b" id="af_body"></div></div>`;
}

/* ─── CAO-voorwaarden op de kaart ─────────────────────────────────
   Staat er een CAO op de klant, dan horen de belangrijkste voorwaarden
   meteen zichtbaar te zijn (Tjeerd, 22 aug 2026: "vrije dagen, ATV/ADV,
   reiskosten — meteen te zien in de klantenkaart"). De cijfers komen
   1-op-1 uit de Pronkert-brondata (CRM.CAO_DATA, js/kostprijs.js) — één
   bron, niets zelf verzonnen. Wat de brondata níét kent (zoals een
   reiskostenvergoeding) staat er ook niet: liever eerlijk afwezig dan
   geraden. */
function caoBlokHtml(k){
  const cao = (CRM.CAO_DATA || []).find(x => x.naam === (k.cao || ''));
  if(!cao) return '';
  const rij = (lbl, val) => val === '' ? '' :
    `<div class="kl-gg-rij"><span class="kl-gg-lbl">${h(lbl)}</span>
      <span class="kl-gg-val">${val}</span></div>`;
  const n = (x, eenheid='') => (x == null || x === 0) ? '' : `<span class="num">${h(x)}</span>${eenheid}`;
  return `<div class="card kl-railkaart">
    <div class="card-h"><div class="h2">CAO-voorwaarden</div><span class="spacer"></span>
      <span class="meta trunc" style="max-width:150px" title="${h(cao.naam)}">${h(cao.naam)}</span></div>
    <div class="card-b"><div class="kl-gg">
      ${rij('Vakantiegeld', `<span class="num">${h(cao.vakantiegeld)}</span>%`)}
      ${rij('Extra verlofdagen', n(cao.verlofdagen))}
      ${rij('Extra feestdagen', n(cao.feestdagen))}
      ${rij('ADV/ATV', cao.advDagen ? `<span class="num">${h(cao.advDagen)}</span> dgn · <span class="num">${h(cao.advPct)}</span>%` : '')}
      ${rij('Eindejaarsuitkering', n(cao.eju, '%'))}
      ${rij('Pensioen werkgever-extra', n(cao.pensioenExtra, '%'))}
      ${rij('IKB', n(cao.ikb, '%'))}
    </div>
    ${cao.info ? `<p class="meta" style="margin:10px 0 0">${h(cao.info)}</p>` : ''}
    <p class="meta" style="margin:10px 0 0">Rekencijfers uit de Pronkert-brondata (voor de kostprijsfactor).</p>
    <div id="cao_extra"></div>
    <button class="btn ghost sm kl-railknop" id="cao_lees">CAO-tekst uitlezen…</button>
    </div></div>`;
}

/* ─── De CAO-tekst zelf uitlezen ──────────────────────────────────
   De Pronkert-cijfers hierboven zijn de rékentabel (kostprijsfactor).
   Voor een offer aan een kandidaat wil je de échte voorwaarden uit de
   cao-tekst: proeftijd, toeslagen, reiskosten, pensioen (Tjeerd, 22 aug
   2026: "hij moet echt de cao zelf uitlezen; het document staat bij de
   klant in Documenten"). Zelfde route als het cv-inlezen door Claude
   (js/cvclaude.js): opdracht op het klembord, jij sleept het cao-pdf in
   claude.ai, plakt het antwoord terug — geen API, geen kosten. Het
   resultaat wordt bewaard als crm_stukken-rij (soort 'cao', per klant),
   dus één keer uitlezen en het hele team ziet het. */
const CAO_LEESVELDEN = [
  ['proeftijd','Proeftijd'], ['opzegtermijn','Opzegtermijn'],
  ['vakantiedagen','Vakantiedagen'], ['adv_atv','ADV/ATV'],
  ['vakantiegeld','Vakantiegeld'], ['eindejaarsuitkering','Eindejaarsuitkering / 13e maand'],
  ['ploegentoeslag','Ploegentoeslag'], ['overwerktoeslag','Overwerktoeslag'],
  ['toeslag_weekend_nacht','Toeslag weekend/nacht'], ['reiskosten','Reiskostenvergoeding'],
  ['pensioen','Pensioen'], ['loonschalen','Loonschalen'],
  ['geplande_loonsverhogingen','Geplande loonsverhogingen'],
  ['uitzendkrachten','Bepalingen voor uitzendkrachten/inleen'],
  ['overige_bijzonderheden','Overige bijzonderheden']
];
const CAO_DEMO_KEY = k => 'cao_stuk_demo:' + k;
async function caoStukVan(klantnaam){
  if(CRM.demo){
    try{ return JSON.parse(localStorage.getItem(CAO_DEMO_KEY(klantnaam)) || 'null'); }catch(e){ return null; }
  }
  try{
    const {data} = await CRM.sb.from('crm_stukken').select('*')
      .eq('soort','cao').eq('klant', klantnaam)
      .order('updated_at',{ascending:false}).limit(1);
    return (data && data[0]) || null;
  }catch(e){ return null; }
}
async function vulCaoExtra(mount, k){
  const el = mount.querySelector('#cao_extra'); if(!el) return;
  const stuk = await caoStukVan(k.naam);
  if(!stuk || !stuk.velden){ el.innerHTML = ''; return; }
  const rijen = CAO_LEESVELDEN
    .filter(([key]) => stuk.velden[key])
    .map(([key,lbl]) => `<div class="kl-gg-rij"><span class="kl-gg-lbl">${h(lbl)}</span>
      <span class="kl-gg-val" style="white-space:normal">${h(String(stuk.velden[key]))}</span></div>`);
  el.innerHTML = rijen.length ? `
    <div class="kl-af-soortkop label" style="margin-top:12px">Uit de CAO-tekst</div>
    <div class="kl-gg">${rijen.join('')}</div>
    <p class="meta" style="margin:8px 0 0">Uitgelezen ${h(CRM.fmtDate(stuk.updated_at || stuk.created_at))}${stuk.door ? ' door ' + h(stuk.door) : ''} — controleer bij twijfel het cao-document zelf.</p>` : '';
}
function bindCao(mount, k){
  const knop = mount.querySelector('#cao_lees');
  if(knop) knop.onclick = () => caoLeesModal(k);
  vulCaoExtra(mount, k);
}
function caoLeesModal(k){
  const prompt = `Lees de bijgevoegde cao (${k.cao || 'zie bijlage'}) zorgvuldig door en geef ALLEEN een JSON-object terug, zonder uitleg eromheen, met exact deze sleutels:\n\n{${CAO_LEESVELDEN.map(([key]) => `"${key}"`).join(', ')}}\n\nPer sleutel: een korte, feitelijke samenvatting in het Nederlands mét het artikel- of hoofdstuknummer waar het staat. Zegt de cao er niets over, gebruik dan null. Verzin niets — alleen wat er letterlijk in de tekst staat. Bedragen en percentages altijd overnemen zoals ze er staan, met de datum of periode waarvoor ze gelden.`;
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">CAO-tekst uitlezen</div>
      <p class="sub" style="margin:6px 0 0">${h(k.cao || 'CAO')} · via Claude, zonder API-kosten</p></div>
    <div class="modal-b">
      <ol class="sub" style="margin:0 0 14px;padding-left:18px;line-height:1.7">
        <li><button type="button" class="lnk" id="cl_kopieer">Kopieer de opdracht</button> (komt op je klembord)</li>
        <li>Open <a href="https://claude.ai" target="_blank" rel="noopener">claude.ai</a>, sleep het cao-pdf uit Documenten erin en plak de opdracht erbij</li>
        <li>Plak het antwoord hieronder en sla op</li>
      </ol>
      <div class="f-row"><label for="cl_antwoord">Antwoord van Claude</label>
        <textarea id="cl_antwoord" style="min-height:140px;font-family:ui-monospace,monospace;font-size:12px" placeholder='{"proeftijd": "…", …}'></textarea></div>
      <div class="note err" id="cl_err" style="display:none"></div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="cl_ok">Opslaan</button></div>`, {onOpen(m){
    m.querySelector('#cl_kopieer').onclick = async () => {
      try{ await navigator.clipboard.writeText(prompt); CRM.toast('Opdracht staat op je klembord','ok'); }
      catch(e){ CRM.toast('Kopiëren lukte niet — selecteer de tekst zelf','err'); }
    };
    m.querySelector('#cl_ok').onclick = async () => {
      const err = m.querySelector('#cl_err');
      let txt = m.querySelector('#cl_antwoord').value.trim();
      /* Claude zet er soms een ```json-blok omheen — dat pellen we eraf,
         net als bij het cv-inlezen. */
      txt = txt.replace(/^```(json)?\s*/i, '').replace(/```\s*$/, '');
      const begin = txt.indexOf('{'), eind = txt.lastIndexOf('}');
      if(begin >= 0 && eind > begin) txt = txt.slice(begin, eind + 1);
      let velden;
      try{ velden = JSON.parse(txt); }
      catch(e){ err.style.display=''; err.textContent = 'Dit is geen leesbaar antwoord — plak het hele JSON-blok, inclusief de accolades.'; return; }
      if(!velden || typeof velden !== 'object'){ err.style.display=''; err.textContent = 'Het antwoord bevat geen voorwaarden.'; return; }
      const rij = {id: CRM.uid(), soort:'cao', klant:k.naam, kandidaat_id:'',
        titel: k.cao || 'CAO', velden, versie:1, status:'concept', door:CRM.me(),
        updated_at: new Date().toISOString()};
      if(CRM.demo){
        try{ localStorage.setItem(CAO_DEMO_KEY(k.naam), JSON.stringify(rij)); }catch(e){}
      }else{
        const {error} = await CRM.sb.from('crm_stukken').insert(rij);
        if(error){ err.style.display=''; err.textContent = 'Opslaan mislukt: ' + error.message; return; }
      }
      CRM.modal.close();
      CRM.toast('CAO-voorwaarden opgeslagen — het hele team ziet ze nu op deze kaart','ok');
      CRM.render();
    };
  }});
}

/* Alle afspraken van deze klant, nieuwste ingangsdatum eerst. */
function afsprakenVan(naam){
  if(!feeAan()) return [];
  const n = String(naam||'').trim().toLowerCase();
  return (CRM.state.afspraken || [])
    .filter(a => String(a.klant||'').trim().toLowerCase() === n)
    .slice().sort((x,y) => String(y.ingang||y.created_at||'').localeCompare(String(x.ingang||x.created_at||'')));
}
const soortLbl = k => (CRM.fee.SOORTEN.find(s => s.k === k) || {lbl:k||'—'}).lbl;
const garantieLbl = k => (CRM.fee.GARANTIESOORTEN.find(s => s.k === k) || {lbl:k||'—'}).lbl;
const factuurLbl = k => (CRM.fee.FACTUURMOMENTEN.find(s => s.k === k) || {lbl:k||'—'}).lbl;
/* "23%" of "20 – 25%" — één regel die het tariefbeeld samenvat. */
function feeBereik(a){
  const p = a.fee_regels.filter(r => (r.vorm||'pct') === 'pct').map(r => r.pct).filter(x => x != null);
  if(a.fee_standaard != null) p.push(a.fee_standaard);
  /* Vaste bedragen en maandsalaris-regels naast de percentages — anders
     toont het blok een leeg streepje bij een klant met alleen een fixed
     fee. */
  const extra = a.fee_regels.filter(r => r.vorm === 'vast' && r.bedrag != null)
      .map(r => '€ ' + Number(r.bedrag).toLocaleString('nl-NL'))
    .concat(a.fee_regels.filter(r => r.vorm === 'maanden' && r.maanden != null)
      .map(r => String(r.maanden).replace('.', ',') + '× mnd'));
  let uit = '';
  if(p.length){
    const min = Math.min(...p), max = Math.max(...p);
    uit = min === max ? CRM.pct(min, min % 1 ? 1 : 0)
      : CRM.pct(min, min % 1 ? 1 : 0) + ' – ' + CRM.pct(max, max % 1 ? 1 : 0);
  }
  return [uit].concat(extra).filter(Boolean).join(' · ');
}
function looptijdTekst(a){
  if(!a.ingang && !a.einde) return 'Zonder einddatum';
  if(a.ingang && a.einde) return CRM.fmtDate(a.ingang) + ' – ' + CRM.fmtDate(a.einde);
  return a.ingang ? 'Vanaf ' + CRM.fmtDate(a.ingang) : 'Tot ' + CRM.fmtDate(a.einde);
}

function railAfspraak(mount, k){
  if(!feeAan()) return;
  const body = mount.querySelector('#af_body'); if(!body) return;
  const beheer = mount.querySelector('#af_beheer');
  if(beheer) beheer.onclick = () => afspraakDrawer(k);

  const alle = afsprakenVan(k.naam);
  /* Eén klant, meerdere afspraken naast elkaar (Thermon: 23% W&S én
     uitzenden met factor 2,4 en overname na 1200 uur — 4 aug 2026). De rail
     toont per soort de actieve; voorheen stond hier alleen de nieuwste en
     verdween de rest stilletjes in het archief. */
  const perSoort = CRM.fee.actievePerSoort(k.naam);
  const soorten = CRM.fee.SOORTEN.filter(s => perSoort[s.k]);
  const huidig = soorten.length ? perSoort[soorten[0].k] : null;
  if(!huidig){
    body.innerHTML = (_afsprTabelMist
        ? '<div class="note warn kl-af-note">De tabel <code>crm_afspraken</code> bestaat nog niet — draai eerst supabase/schema.sql.</div>'
        : '<p class="meta kl-af-leeg">Nog niets vastgelegd. Zonder afspraak kan het systeem na een getekend contract niet zelf rekenen.</p>')
      /* Sinds 5 aug 2026 voor het hele team: "de AM's moeten ook
         commerciële afspraken erin kunnen zetten" (Tjeerd). */
      + `<button class="btn ghost sm kl-railknop" id="af_nieuw">+ Afspraak vastleggen</button>`;
    const nw = body.querySelector('#af_nieuw');
    if(nw) nw.onclick = () => afspraakDrawer(k, null, true);
    return;
  }

  const rij = (lbl, val) => `<div class="kl-gg-rij"><span class="kl-gg-lbl">${h(lbl)}</span>
    <span class="kl-gg-val trunc">${val || '<span class="meta">—</span>'}</span></div>`;

  /* Eén blok per soort. W&S en detachering praten in procenten; uitzenden
     praat in een factor en een overnamegrens — andere taal, andere regels. */
  const blok = soort => {
    const ruw = perSoort[soort];
    const a = CRM.fee.normaliseer(ruw);
    const uitzend = a.soort === 'uitzenden';
    const bereik = uitzend ? factorBereik(a) : feeBereik(a);
    /* Zeg wáárom hij niet loopt. "Loopt vandaag niet" zonder reden liet
       je raden: staat het vinkje uit, of klopt de looptijd niet? Precies
       dat overkwam Tjeerd (21 aug 2026: factor 2,35 ingevuld, melding
       bleef staan terwijl de looptijd vandaag gewoon omvatte). */
    const vandaag = CRM.todayISO();
    const reden = !a.actief ? 'staat op niet-actief — zet het vinkje "Deze afspraak is actief" aan via Beheren'
      : (a.ingang && vandaag < a.ingang) ? `gaat pas in op ${CRM.fmtDate(a.ingang)}`
      : (a.einde && vandaag > a.einde)   ? `is verlopen op ${CRM.fmtDate(a.einde)} — leg de nieuwe voorwaarden vast`
      : '';
    return `
      ${reden ? `<div class="note warn kl-af-note">Deze afspraak ${h(reden)}.</div>` : ''}
      <div class="kl-af-soortkop label">${h(soortLbl(a.soort))}</div>
      <div class="kl-gg">
        ${rij(uitzend ? 'Factor' : 'Fee', bereik ? `<span class="num">${h(bereik)}</span>` : '')}
        ${rij('Functiegroepen', a.fee_regels.length ? `<span class="num">${a.fee_regels.length}</span>` : '<span class="meta">alleen standaard</span>')}
        ${uitzend
          ? rij('Overname na', a.overname_uren != null ? `<span class="num">${a.overname_uren}</span> uur` : '')
          : rij('Factuurmoment', h(factuurLbl(a.factuurmoment)))}
        ${rij('Betaaltermijn', `<span class="num">${a.betaaltermijn}</span> dagen`)}
        ${uitzend ? '' : rij('Garantie', a.garantie_soort === 'geen' ? h(garantieLbl(a.garantie_soort))
            : `<span class="num">${a.garantie_mnd}</span> mnd · ${h(garantieLbl(a.garantie_soort))}`)}
        ${uitzend || a.exclusiviteit_wkn == null ? '' : rij('Exclusiviteit', `<span class="num">${a.exclusiviteit_wkn}</span> wkn`)}
        ${rij('Looptijd', h(looptijdTekst(a)))}
      </div>`;
  };

  const ouder = alle.length - soorten.length;
  body.innerHTML = soorten.map(s => blok(s.k)).join('<div class="kl-af-scheiding"></div>')
    + (soorten.length > 1 ? '<p class="meta kl-af-ouder">Deze afspraken lopen naast elkaar — bij een plaatsing kies je per functie welke geldt.</p>' : '')
    + (ouder > 0 ? `<p class="meta kl-af-ouder">${ouder} eerdere afspraak${ouder===1?'':'en'} in het archief</p>` : '');
}

/* "2,40×" of "2,20 – 2,60×" — de factortaal van uitzenden. */
function factorBereik(a){
  const f = a.fee_regels.map(r => r.pct).filter(x => x != null);
  if(a.fee_standaard != null) f.push(a.fee_standaard);
  if(!f.length) return '';
  const fmt = n => n.toLocaleString('nl-NL', {minimumFractionDigits:2, maximumFractionDigits:2});
  const min = Math.min(...f), max = Math.max(...f);
  return (min === max ? fmt(min) : fmt(min) + ' – ' + fmt(max)) + '×';
}

/* ─── Overeenkomst → afspraken ────────────────────────────────────
   Leest de geplakte tekst van een getekende samenwerkingsovereenkomst
   en haalt eruit wat het afsprakenformulier nodig heeft. De tekst komt
   uit onze eigen documenten (pdf openen → alles kopiëren), dus de
   structuur is bekend:

     tarieventabel   "Operator  2,4  23%"   → functie · uitzendfactor · W&S-fee
                     "Operator (verlading en proces)  23%"  → alleen W&S
                     Een pdf-kopie zet cellen soms elk op een eigen regel
                     ("Operator" / "2,4" / "23%") — ook dat wordt gelezen.
     voorwaarden     "vakantiegeld (8%)", "twaalf (12) maal het … maandsalaris",
                     "betaaltermijn van 30 dagen", "exclusiviteit … drie (3) weken",
                     "proeftijd van twee (2) maanden … kosteloze vervanging",
                     "na 1200 gewerkte uren … kosteloos overnemen",
                     "gaat in op 1 september 2026".

   Staan er factoren én percentages in, dan levert dit TWEE afspraken op
   (uitzenden en W&S) — precies zoals de overeenkomst het bedoelt: de
   klant kiest per functie of plaatsing welke voorwaarden gelden.
   Wat niet herkend wordt blijft leeg; de preview benoemt dat en er wordt
   niets opgeslagen zonder de knop Vastleggen. */
const WOORDGETAL = {'een':1,'één':1,'twee':2,'drie':3,'vier':4,'vijf':5,'zes':6,
  'zeven':7,'acht':8,'negen':9,'tien':10,'elf':11,'twaalf':12};
const MAANDEN_NL = ['januari','februari','maart','april','mei','juni','juli',
  'augustus','september','oktober','november','december'];
/* "drie (3) weken" → 3; het cijfer tussen haakjes wint van het woord. */
function aantalUit(zin){
  if(!zin) return null;
  const p = String(zin).match(/\((\d{1,3})\)/);
  if(p) return +p[1];
  const d = String(zin).match(/\b(\d{1,3})\b/);
  if(d) return +d[1];
  const w = String(zin).toLowerCase().match(/\b(één|een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf)\b/);
  return w ? WOORDGETAL[w[1]] : null;
}

function parseOvereenkomst(ruw){
  const getal = CRM.fee.getal;
  const tekst = String(ruw || '').replace(/ /g, ' ');
  const laag  = tekst.toLowerCase();
  const uit = {
    ws:{regels:[], standaard:null}, uitzend:{regels:[], standaard:null},
    overname_uren:null, vt_pct:null, maanden:null,
    garantie_mnd:null, garantie_soort:null,
    exclusiviteit_wkn:null, betaaltermijn:null,
    ingang:null, factuurmoment:null, betaalschema:null
  };

  /* ── 1. De tarieventabel ─────────────────────────────────────────
     Voorwaardenzinnen bevatten óók getallen ("vakantiegeld (8%)") en
     mogen nooit als functieregel eindigen — vandaar de sleutelwoordrem. */
  const SLA_OVER = /vakantiegeld|betaaltermijn|garantie|exclusiviteit|proeftijd|maandsalaris|jaarsalaris|btw|overname|\bu(?:ur|ren)\b|pagina|kvk|^functie(groep)?$|w\s*&\s*s|fee\b|factor\b|tarie/i;
  const RIJ_BEIDE  = /^(.+?)\s+([1-9][.,]\d{1,2})\s*[x×]?\s+(\d{1,2}(?:[.,]\d{1,2})?)\s*%?$/;
  const RIJ_PCT    = /^(.+?)\s+(\d{1,2}(?:[.,]\d{1,2})?)\s*%$/;
  const RIJ_FACTOR = /^(.+?)\s+([1-9][.,]\d{1,2})\s*[x×]?$/;
  const CEL_PCT    = /^(\d{1,2}(?:[.,]\d{1,2})?)\s*%$/;
  const CEL_FACTOR = /^([1-9][.,]\d{1,2})\s*[x×]?$/;
  const NAAM_OK = s => /[a-zà-ü]/i.test(s) && s.length >= 2 && s.length <= 60
    && !SLA_OVER.test(s) && !/^\d/.test(s) && !/[.!?]$/.test(s);
  const schoon = s => String(s).replace(/^[-–•*\s]+/, '').replace(/[;:.,]+\s*$/, '').trim();

  const rijen = [];
  let wacht = null;                       /* naam-cel die nog cijfers verwacht */
  const rond = () => { if(wacht && (wacht.factor != null || wacht.pct != null)) rijen.push(wacht); wacht = null; };
  for(const ruweRegel of tekst.split(/\r?\n/)){
    const r = schoon(ruweRegel);
    if(!r){ rond(); continue; }
    let m;
    if(m = r.match(CEL_PCT)){             /* losse pdf-cel: "23%" */
      if(wacht){ wacht.pct = getal(m[1]); rijen.push(wacht); wacht = null; }
      continue;
    }
    if(m = r.match(CEL_FACTOR)){          /* losse pdf-cel: "2,4" */
      if(wacht && wacht.factor == null){ wacht.factor = getal(m[1]); continue; }
      rond(); continue;
    }
    if(!SLA_OVER.test(r)){
      if(m = r.match(RIJ_BEIDE)) { rond(); rijen.push({functie:schoon(m[1]), factor:getal(m[2]), pct:getal(m[3])}); continue; }
      if(m = r.match(RIJ_PCT))   { rond(); rijen.push({functie:schoon(m[1]), factor:null, pct:getal(m[2])}); continue; }
      if(m = r.match(RIJ_FACTOR)){ rond(); rijen.push({functie:schoon(m[1]), factor:getal(m[2]), pct:null}); continue; }
    }
    rond();
    if(NAAM_OK(r)) wacht = {functie:r, factor:null, pct:null};
  }
  rond();

  for(const r of rijen){
    if(!r.functie || !NAAM_OK(r.functie)) continue;
    if(r.pct != null && (r.pct <= 0 || r.pct > 60)) r.pct = null;
    if(r.factor != null && (r.factor < 1 || r.factor >= 10)) r.factor = null;
    const std = /^(alle|overige?\b|standaard|default)/i.test(r.functie);
    if(r.pct != null){
      if(std) uit.ws.standaard = r.pct;
      else uit.ws.regels.push({functiegroep:r.functie, pct:r.pct});
    }
    if(r.factor != null){
      if(std) uit.uitzend.standaard = r.factor;
      else uit.uitzend.regels.push({functiegroep:r.functie, pct:r.factor});
    }
  }

  /* ── 2. De voorwaarden uit de lopende tekst ───────────────────────
     Een pdf-kopie breekt zinnen midden op de regel af ("proeftijd van twee
     \n(2) maanden"), dus hier telt alleen de punt als zinsgrens — vandaar
     eerst alle witruimte platslaan tot enkele spaties. */
  const vloei = laag.replace(/\s+/g, ' ');
  const vt = vloei.match(/vakantiegeld[^0-9%]{0,20}(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
  if(vt) uit.vt_pct = getal(vt[1]);

  const maal = vloei.match(/([^.]{0,40})maal het[^.]{0,60}maandsalaris/);
  if(maal){ const n = aantalUit(maal[1]); if(n != null && n >= 6 && n <= 14) uit.maanden = n; }

  const bt = vloei.match(/betaaltermijn[^.]{0,40}?(\d{1,3})\s*dagen/);
  if(bt) uit.betaaltermijn = +bt[1];

  const ex = vloei.match(/exclusivi\w*([^.]{0,60}?)\bweken\b/);
  if(ex){ const n = aantalUit(ex[1]); if(n != null) uit.exclusiviteit_wkn = n; }

  if(vloei.includes('kosteloze vervanging')){
    uit.garantie_soort = 'vervanging';
    const ver = vloei.match(/proeftijd van([^.]{0,40}?)\bmaand/) ||
                vloei.match(/binnen([^.]{0,40}?)\bmaanden?\b/);
    if(ver){ const n = aantalUit(ver[1]); if(n != null && n <= 24) uit.garantie_mnd = n; }
  }else if(/recht op[^.]{0,40}restitutie/.test(vloei) && !/geen recht op[^.]{0,40}restitutie/.test(vloei)){
    uit.garantie_soort = 'restitutie';
  }

  const ov = vloei.match(/(\d{3,5})\s*(?:gewerkte\s*)?u(?:ur|ren)\b[^.]{0,80}overn/) ||
             vloei.match(/overn[^.]{0,80}?(\d{3,5})\s*(?:gewerkte\s*)?u(?:ur|ren)\b/);
  if(ov) uit.overname_uren = +ov[1];

  const ing = vloei.match(/(?:gaat in op|ingangsdatum\W{0,5}|per\s(?=\d))\s*(\d{1,2})[-\s]([a-z]+|\d{1,2})[-\s](\d{4})/);
  if(ing){
    const mnr = /^\d+$/.test(ing[2]) ? +ing[2] : MAANDEN_NL.indexOf(ing[2]) + 1;
    if(mnr >= 1 && mnr <= 12)
      uit.ingang = `${ing[3]}-${String(mnr).padStart(2,'0')}-${String(+ing[1]).padStart(2,'0')}`;
  }

  if(/factur[^.]{0,120}?(indiensttreding|startdatum|bij (de )?start)/.test(vloei)) uit.factuurmoment = 'start';
  else if(/factur[^.]{0,120}?(ondertekening|getekend|bij contract)/.test(vloei)) uit.factuurmoment = 'contract';

  /* ── Vaste bedragen en maandsalarissen ─────────────────────────
     (Tjeerd, 5 aug 2026: "ik heb ook vaak een fixed fee, of 2× een
     maandsalaris.") Alleen in de buurt van een fee-woord, anders wordt
     "één maandsalaris proeftijd" ook een tarief. */
  const mVast = vloei.match(/(?:vaste?\s+fee|fixed\s+fee|vast\s+(?:bedrag|tarief|honorarium))[^\d€]{0,40}€?\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d{3,6})/);
  if(mVast){
    const bedrag = Number(String(mVast[1]).replace(/\./g,'').replace(',', '.'));
    if(bedrag >= 250 && bedrag < 100000)
      uit.ws.regels.push({functie:'', vorm:'vast', bedrag});
  }
  const WOORDGETAL = {'een':1,'één':1,'twee':2,'drie':3,'vier':4};
  /* "twee (2) bruto maandsalarissen" — het getal mag als woord, cijfer of
     allebei tussen haakjes staan (zo staat het letterlijk in de
     Rijnbeek-overeenkomst, 5 aug 2026). */
  const mMnd = vloei.match(/(?:fee|vergoeding|honorarium|tarief)[^.]{0,90}?(\d{1,2}(?:[.,]\d)?|één|een|twee|drie|vier)\s*(?:\(\s*\d+\s*\)\s*)?(?:x|×|maal|keer)?\s*(?:het\s+)?(?:bruto\s*)?maandsalaris(?:sen)?/);
  if(mMnd){
    const n = WOORDGETAL[mMnd[1]] ?? Number(String(mMnd[1]).replace(',', '.'));
    if(n > 0 && n <= 12) uit.ws.regels.push({functie:'', vorm:'maanden', maanden:n});
  }

  /* ── Betaalverdeling ───────────────────────────────────────────
     "50% direct na ondertekening, 50% na de overeengekomen termijn van
     2 maanden" (Izico, 5 aug 2026). Leesbaar vastleggen bij de afspraak;
     het termijnschema zelf maak je in Finance bij de plaatsing — daar
     bestaat de 50/50-preset al. */
  const deel1 = vloei.match(/(\d{2})\s*%[^.]{0,140}?(?:onderteken|getekend|arbeidsovereenkomst)/);
  const deel2 = vloei.match(/(\d{2})\s*%[^.]{0,160}?(?:na|termijn van)[^.]{0,60}?(\d{1,2}|twee|drie|vier|zes)\s*(?:\(\s*\d+\s*\)\s*)?maand/);
  if(deel1 && deel2){
    const n = WOORDGETAL[deel2[2]] ?? Number(deel2[2]);
    if(n > 0) uit.betaalschema = `${deel1[1]}% bij ondertekening · ${deel2[1]}% na ${n} ${n===1?'maand':'maanden'}`;
  }else if((vloei.match(/50\s*%/g) || []).length >= 2){
    uit.betaalschema = '50% / 50%-verdeling — zie de overeenkomst voor de momenten';
  }

  return uit;
}

/* Van parse-resultaat naar één of twee kant-en-klare afspraken. */
function afsprakenUitParse(p, klant){
  const basis = a => {
    a.klant = klant;
    if(p.ingang) a.ingang = p.ingang;
    if(p.betaaltermijn != null) a.betaaltermijn = p.betaaltermijn;
    if(p.exclusiviteit_wkn != null) a.exclusiviteit_wkn = p.exclusiviteit_wkn;
    a.notitie = 'Ingelezen uit de geplakte samenwerkingsovereenkomst'
      + (p.betaalschema ? ' · Facturatie: ' + p.betaalschema : '');
    return a;
  };
  const uit = [];
  if(p.ws.regels.length || p.ws.standaard != null){
    const a = basis(CRM.fee.leegAfspraak(klant));
    a.soort = 'ws';
    a.fee_regels = p.ws.regels.slice();
    a.fee_standaard = p.ws.standaard;          /* null = geen vangnet gevonden */
    if(p.maanden != null) a.grondslag.maanden = p.maanden;
    if(p.vt_pct  != null) a.grondslag.vt_pct  = p.vt_pct;
    if(p.garantie_soort)  a.garantie_soort = p.garantie_soort;
    if(p.garantie_mnd != null) a.garantie_mnd = p.garantie_mnd;
    if(p.factuurmoment) a.factuurmoment = p.factuurmoment;
    uit.push(a);
  }
  if(p.uitzend.regels.length || p.uitzend.standaard != null){
    const a = basis(CRM.fee.leegAfspraak(klant));
    a.soort = 'uitzenden';
    a.fee_regels = p.uitzend.regels.slice();
    a.fee_standaard = p.uitzend.standaard;
    if(p.overname_uren != null) a.overname_uren = p.overname_uren;
    uit.push(a);
  }
  return uit;
}

/* ─── Beheerpaneel: formulier + voorbeeldberekening + historie ──── */
/* `soortNieuw`: bij een nieuwe afspraak alvast deze soort voorselecteren
   (vanuit de dienstverleningsknoppen of '+ Nieuwe versie'). */
function afspraakDrawer(k, id, nieuw, soortNieuw){
  if(!feeAan()) return;
  const alle = afsprakenVan(k.naam);
  const huidig = id ? alle.find(a => String(a.id) === String(id))
                    : (nieuw ? null : (CRM.fee.voorKlant(k.naam) || alle[0] || null));
  const bestaat = !!huidig;
  /* Op een kopie werken: annuleren mag niets veranderd hebben. */
  const a = huidig ? JSON.parse(JSON.stringify(huidig)) : CRM.fee.leegAfspraak(k.naam);
  a.klant = k.naam;
  if(!bestaat && soortNieuw) a.soort = soortNieuw;
  if(!Array.isArray(a.fee_regels)) a.fee_regels = [];
  if(!a.grondslag || typeof a.grondslag !== 'object') a.grondslag = {};
  const g = a.grondslag;
  const nr = v => v == null || v === '' ? '' : h(String(v));

  const opt = (lijst, gekozen) => lijst.map(s =>
    `<option value="${h(s.k)}"${s.k === gekozen ? ' selected' : ''}>${h(s.lbl)}</option>`).join('');

  /* Welke soorten lopen er al? Eén klant kan uitzenden én W&S tegelijk
     hebben; de klant kiest per functie of plaatsing welke voorwaarden
     gelden. De dienstverleningsknoppen in het formulier tonen dat en
     schakelen ertussen — een keuzelijst suggereerde dat je er één moest
     kiezen (feedback Tjeerd, 4 aug 2026). */
  const perSoort = CRM.fee.actievePerSoort(k.naam);

  CRM.drawer.open(`
    <div class="drawer-h">
      <div style="min-width:0;flex:1">
        <div class="h2" style="font-size:17px">Commerciële afspraken</div>
        <div class="meta" style="margin-top:3px">${h(k.naam)}${bestaat ? '' : ' · nieuwe afspraak'}</div>
      </div>
      <button class="btn ghost sm x" data-close>Sluiten</button>
    </div>
    <div class="drawer-b">
      <p class="sub kl-af-intro">Wat hier staat, gebruikt het systeem om na een getekend contract
        zelf de fee te berekenen. De grondslag volgt de tekst van de samenwerkingsovereenkomst.</p>

      <div class="card kl-af-sec kl-af-import"><div class="card-h"><div class="h2">Overeenkomst inlezen</div>
          <span class="meta">of sleep het bestand hierheen</span><span class="spacer"></span>
          <button class="btn sub sm" id="af_imp_knop">Tekst plakken</button></div>
        <div class="card-b" id="af_imp_vak" hidden>
          <p class="meta kl-af-uitleg">Plak de volledige tekst van de getekende samenwerkingsovereenkomst
            (pdf openen → alles selecteren → kopiëren). Het systeem leest de tarieventabel en de
            voorwaarden en zet ze klaar — uitzenden en W&amp;S allebei, als ze er allebei in staan.
            Je ziet eerst wat er gevonden is; er wordt niets opgeslagen zonder jouw akkoord.</p>
          ${/* Bestand kiezen kan ook: dezelfde pdf/Word-lezer als het
               cv-inlezen haalt de tekst eruit, en het bestand zelf wordt
               als SWO-document bij de klant bewaard — "dit is waardevolle
               info" (Tjeerd, 5 aug 2026). Plakken blijft de terugval voor
               een gescande pdf zonder tekstlaag. */''}
          <div class="row tight" style="margin-bottom:8px">
            <button class="btn ghost sm" id="af_imp_bestand">Bestand kiezen (pdf of Word)</button>
            <input type="file" id="af_imp_file" accept=".pdf,.docx,.txt" hidden>
            <span class="meta" id="af_imp_bstat"></span>
          </div>
          <textarea id="af_imp_tekst" placeholder="…of plak hier de tekst van de overeenkomst"></textarea>
          <div class="kl-af-impknoppen"><button class="btn sm" id="af_imp_lees">Overeenkomst lezen</button></div>
          <div id="af_imp_uit" class="kl-af-impuit"></div>
        </div></div>

      <div class="card kl-af-sec"><div class="card-h"><div class="h2">Dienstverlening en looptijd</div></div>
        <div class="card-b">
        <div class="f-row kl-af-soortrij"><label>Dienstverlening</label>
          <div class="seg" id="af_soortseg"></div>
          <p class="meta kl-af-soortuitleg">Doen jullie meerdere soorten voor deze klant? Elke soort heeft
            een eigen afspraak — klik erop om die te openen of vast te leggen (✓ = ligt al vast).
            Bij een plaatsing kies je per functie welke voorwaarden gelden.</p>
          <div id="af_soortnote"></div>
        </div>
        <div class="f-grid">
          <div class="f-row"><label for="af_ingang">Ingangsdatum</label>
            <input type="date" id="af_ingang" value="${nr(String(a.ingang||'').slice(0,10))}"></div>
          <div class="f-row"><label for="af_einde">Einddatum <span class="meta">(leeg = doorlopend)</span></label>
            <input type="date" id="af_einde" value="${nr(String(a.einde||'').slice(0,10))}"></div>
          <div class="f-row"><label for="af_excl">Exclusiviteit (weken)</label>
            <input type="number" id="af_excl" min="0" step="1" value="${nr(a.exclusiviteit_wkn)}"></div>
        </div>
        <label class="check"><input type="checkbox" id="af_actief"${a.actief === false ? '' : ' checked'}> Deze afspraak is actief</label>
        </div></div>

      <div class="card kl-af-sec kl-af-kp" id="af_kp" hidden><div class="card-h"><div class="h2">Kostprijs-assistent</div></div>
        <div class="card-b">
          <p class="meta kl-af-uitleg">CAO, contractfase en bruto uurloon geven de kostprijsfactor van Pronkert; de
            voorgestelde factor is die kostprijs plus de vaste marge van 0,6.</p>
          <div class="f-grid kl-af-vbin">
            <div class="f-row"><label for="kp_cao">CAO</label><select id="kp_cao">${caoOptiesHtml(a.cao||k.cao||'')}</select></div>
            <div class="f-row"><label for="kp_fase">Contractfase</label>
              <select id="kp_fase">${CRM.CONTRACTFASE.map(f=>`<option value="${h(f.naam)}"${f.naam===(a.contractfase||'Fase 1/2')?' selected':''}>${h(f.naam)}</option>`).join('')}</select></div>
            <div class="f-row"><label for="kp_loon">Bruto uurloon</label>
              <input type="number" id="kp_loon" min="0" step="0.05" placeholder="Bijv. 16,50"></div>
            <div class="f-row"><label for="kp_vf">Verkoopfactor <span class="meta">(leeg = kostprijs + 0,6)</span></label>
              <input type="number" id="kp_vf" min="0" step="0.05" placeholder="Bijv. 2,35"></div>
          </div>
          <div id="kp_uit"></div>
        </div></div>

      <div class="card kl-af-sec"><div class="card-h"><div class="h2" id="af_tariefkop">Fee per functiegroep</div><span class="spacer"></span>
          <button class="btn sub sm" id="af_regel_add">+ Regel</button></div>
        <div class="card-b">
          <div id="af_regels" class="kl-af-regels"></div>
          <div class="f-row kl-af-std"><label for="af_std" id="af_stdlbl">Standaardpercentage <span class="meta">(als geen functiegroep past)</span></label>
            <input type="number" id="af_std" min="0" max="100" step="0.1" value="${nr(a.fee_standaard)}"></div>
          <div class="f-row" id="af_ovnrij" hidden><label for="af_ovn">Overname na (gewerkte uren)
              <span class="meta">(daarna mag de klant kosteloos overnemen)</span></label>
            <input type="number" id="af_ovn" min="0" step="10" value="${nr(a.overname_uren)}" placeholder="1200"></div>
        </div></div>

      <div class="card kl-af-sec"><div class="card-h"><div class="h2">Grondslag</div></div>
        <div class="card-b">
          <p class="meta kl-af-uitleg">Volgens de overeenkomst: twaalf maal het bruto maandsalaris, vakantiegeld,
            een vaste dertiende maand of eindejaarsuitkering en vaste ploegen- of functietoeslagen.
            Variabele bonussen, overwerk en onkostenvergoedingen tellen niet mee.</p>
          <div class="f-grid">
            <div class="f-row"><label for="af_mnd">Aantal maandsalarissen</label>
              <input type="number" id="af_mnd" min="1" max="24" step="1" value="${nr(g.maanden != null ? g.maanden : 12)}"></div>
            <div class="f-row"><label for="af_vt">Vakantiegeld (%) <span class="meta">(leeg = volg de kandidaat)</span></label>
              <input type="number" id="af_vt" min="0" max="100" step="0.01" value="${nr(g.vt_pct != null ? g.vt_pct : 8)}"></div>
          </div>
          <label class="check"><input type="checkbox" id="af_g_tos"${g.toeslag === false ? '' : ' checked'}> Vaste ploegen- of functietoeslagen tellen mee</label>
          <label class="check"><input type="checkbox" id="af_g_eju"${g.eju === false ? '' : ' checked'}> Vaste dertiende maand of eindejaarsuitkering telt mee</label>
          <label class="check"><input type="checkbox" id="af_g_ovg"${g.overig === false ? '' : ' checked'}> Overige vaste, structurele toeslagen tellen mee</label>
        </div></div>

      <div class="card kl-af-sec"><div class="card-h"><div class="h2">Facturatie en garantie</div></div>
        <div class="card-b"><div class="f-grid">
          <div class="f-row"><label for="af_fm">Factuurmoment</label>
            <select id="af_fm">${opt(CRM.fee.FACTUURMOMENTEN, a.factuurmoment || 'contract')}</select></div>
          <div class="f-row"><label for="af_bt">Betaaltermijn (dagen)</label>
            <input type="number" id="af_bt" min="0" max="180" step="1" value="${nr(a.betaaltermijn != null ? a.betaaltermijn : 30)}"></div>
          <div class="f-row"><label for="af_gs">Garantieregeling</label>
            <select id="af_gs">${opt(CRM.fee.GARANTIESOORTEN, a.garantie_soort || 'vervanging')}</select></div>
          <div class="f-row"><label for="af_gm">Garantieduur (maanden)</label>
            <input type="number" id="af_gm" min="0" max="24" step="1" value="${nr(a.garantie_mnd != null ? a.garantie_mnd : 2)}"></div>
        </div>
        <div class="f-row"><label for="af_note">Notitie <span class="meta">(afwijkingen, wie akkoord gaf)</span></label>
          <textarea id="af_note" rows="2">${h(a.notitie||'')}</textarea></div>
        </div></div>

      <div class="card kl-af-sec kl-af-vb"><div class="card-h"><div class="h2">Voorbeeldberekening</div></div>
        <div class="card-b">
          <p class="meta kl-af-uitleg">Vul een maandloon in en zie meteen wat de grondslag en de fee worden —
            zo merk je een verkeerd ingevulde afspraak nu, niet bij de eerste plaatsing.</p>
          <div class="f-grid kl-af-vbin">
            <div class="f-row"><label for="vb_loon">Bruto maandsalaris</label>
              <input type="number" id="vb_loon" min="0" step="50" value="2960"></div>
            <div class="f-row"><label for="vb_functie">Functie</label>
              <input type="text" id="vb_functie" value="${h((a.fee_regels[0] && (a.fee_regels[0].functiegroep||'')) || '')}" placeholder="Bijv. Procesoperator"></div>
            <div class="f-row"><label for="vb_tos">Ploegentoeslag (%)</label>
              <input type="number" id="vb_tos" min="0" max="100" step="0.5" value="15"></div>
            <div class="f-row"><label for="vb_eju">Dertiende maand (%)</label>
              <input type="number" id="vb_eju" min="0" max="100" step="0.01" value="8.33"></div>
          </div>
          <div id="vb_uit"></div>
        </div></div>

      <div class="card kl-af-sec"><div class="card-h"><div class="h2">Eerdere afspraken</div><span class="spacer"></span>
          ${bestaat ? '<button class="btn sub sm" id="af_hist_nieuw">+ Nieuwe versie</button>' : ''}</div>
        <div class="card-b" id="af_hist"></div></div>
    </div>
    <div class="drawer-f">
      ${bestaat ? '<button class="btn sub" id="af_weg">Verwijderen</button>' : ''}
      <span class="spacer"></span>
      <button class="btn ghost" data-close>Annuleren</button>
      <button class="btn" id="af_ok">Opslaan</button>
    </div>`, {onOpen(dr){

      /* ── De soort bepaalt de taal van het formulier ────────────
         W&S en detachering rekenen in procenten over een grondslag;
         uitzenden rekent in een factor over het uurloon, met een
         overnamegrens in uren (Thermon: 2,4 en 1200 uur). Grondslag,
         garantie en voorbeeldberekening zijn W&S-begrippen en verdwijnen
         bij uitzenden — een leeg formulier onderhouden is ruis. */
      const zetSoort = () => {
        const uitzend = a.soort === 'uitzenden';
        dr.querySelector('#af_tariefkop').textContent = uitzend ? 'Factor per functiegroep' : 'Fee per functiegroep';
        dr.querySelector('#af_stdlbl').innerHTML = uitzend
          ? 'Standaardfactor <span class="meta">(als geen functiegroep past, bijv. 2,4)</span>'
          : 'Standaardpercentage <span class="meta">(als geen functiegroep past)</span>';
        const std = dr.querySelector('#af_std');
        std.max = uitzend ? 10 : 100; std.step = uitzend ? 0.05 : 0.1;
        /* Zelfde display-truc als hieronder: hidden werkt niet op een f-row. */
        dr.querySelector('#af_ovnrij').style.display = uitzend ? '' : 'none';
        dr.querySelector('#af_kp').hidden = !uitzend;
        dr.querySelectorAll('.kl-af-sec').forEach(sec => {
          const kop = sec.querySelector('.h2');
          if(kop && /Grondslag|Facturatie|Notitie \(facturatie|Voorbeeldberekening/.test(kop.textContent))
            sec.hidden = uitzend && !/Facturatie|Notitie \(facturatie/.test(kop.textContent);
        });
        /* Bij uitzenden loopt facturatie én garantie volledig via Pronkert
           (Tjeerd, 22 aug 2026) — dus ook de betaaltermijn weg; alleen de
           notitie blijft. De sectiekop zegt dan waarom hij zo leeg is.
           Via style.display, niet het hidden-attribuut: .f-row heeft
           display:flex in de css en die wint van [hidden] — de velden
           bleven daardoor gewoon zichtbaar staan. */
        const gs = dr.querySelector('#af_gs'), gm = dr.querySelector('#af_gm'),
              fm = dr.querySelector('#af_fm'), bt = dr.querySelector('#af_bt');
        [gs, gm, fm, bt].forEach(el => { if(el) el.closest('.f-row').style.display = uitzend ? 'none' : ''; });
        const fgKop = [...dr.querySelectorAll('.kl-af-sec .h2')].find(x => /Facturatie|Notitie/.test(x.textContent));
        if(fgKop) fgKop.textContent = uitzend ? 'Notitie (facturatie en garantie lopen via Pronkert)' : 'Facturatie en garantie';
      };

      /* ── Dienstverleningsknoppen: geen exclusieve keuze ─────────
         Elke soort is een eigen afspraak. Klik op een soort die al
         loopt → die afspraak opent; op een soort zonder afspraak →
         nieuwe vastleggen. Alleen een vers, nog niet opgeslagen
         concept wisselt gewoon van soort, zodat je niets kwijtraakt. */
      const soortSeg = dr.querySelector('#af_soortseg');
      const tekenSoortSeg = () => {
        /* Soorten met weg:true (detachering) niet meer aanbieden — tenzij
           je juist zo'n oude afspraak aan het bewerken bent. */
        soortSeg.innerHTML = CRM.fee.SOORTEN.filter(s => !s.weg || s.k === a.soort).map(s => {
          const loopt = perSoort[s.k] && String(perSoort[s.k].id) !== String(a.id);
          return `<button data-soort="${h(s.k)}"${s.k === a.soort ? ' class="on"' : ''}>${h(s.lbl)}${
            loopt ? ' <span class="kl-af-vinkje">✓</span>' : ''}</button>`;
        }).join('');
        soortSeg.querySelectorAll('[data-soort]').forEach(b => b.onclick = () => kiesSoort(b.dataset.soort));
        const nieuweVersie = !bestaat && perSoort[a.soort] && String(perSoort[a.soort].id) !== String(a.id);
        dr.querySelector('#af_soortnote').innerHTML = nieuweVersie
          ? `<div class="note info kl-af-note">Er loopt al een afspraak voor ${h(soortLbl(a.soort))} —
              je legt nu een nieuwe versie vast. De oude schuift naar het archief.</div>` : '';
      };
      function kiesSoort(sk){
        if(sk === a.soort) return;
        const er = perSoort[sk];
        if(er && String(er.id) !== String(a.id)) return afspraakDrawer(k, er.id);
        if(bestaat) return afspraakDrawer(k, null, true, sk);
        a.soort = sk;
        /* tekenRegels() moet mee: 'vorm' (percentage/vast/maanden vs.
           factor) hangt af van de soort, en zonder herteken bleef hier een
           %-veld staan nadat je naar Uitzenden wisselde (bug, losstaand van
           de kostprijs-assistent, gevonden tijdens het testen ervan). */
        tekenSoortSeg(); zetSoort(); tekenRegels(); voorbeeld(); kpBereken();
      }
      tekenSoortSeg();
      zetSoort();

      /* ── Kostprijs-assistent (alleen bij uitzenden) ─────────────
         Rekent live mee met CAO + contractfase + uurloon en zet op één
         klik de voorgestelde verkoopfactor in het standaardfactor-veld.
         Zet nooit zelf iets in de tarieventabel — de AM kiest zelf of
         het voorstel ook echt de standaardfactor wordt. */
      function kpBereken(){
        const cao = dr.querySelector('#kp_cao').value;
        const fase = dr.querySelector('#kp_fase').value;
        const loon = Number(dr.querySelector('#kp_loon').value);
        const uit = dr.querySelector('#kp_uit');
        if(!cao){ uit.innerHTML = '<p class="meta kl-af-leeg">Kies een CAO om de kostprijs te zien.</p>'; return; }
        if(!loon){ uit.innerHTML = '<p class="meta kl-af-leeg">Vul een bruto uurloon in om de kostprijs te zien.</p>'; return; }
        const r = CRM.kostprijsfactor(cao, fase, loon);
        if(!r){ uit.innerHTML = '<p class="meta kl-af-leeg">Kan hier niet mee rekenen — controleer CAO, fase en uurloon.</p>'; return; }
        const factorTxt = n => n.toLocaleString('nl-NL', {minimumFractionDigits:4, maximumFractionDigits:4});
        /* Eigen verkoopfactor ingevuld? Dan rekent alles daarmee — de
           vaste +0,6 is het voorstel, niet de wet (Tjeerd, 22 aug 2026:
           "ik wil ook zelf de verkoopfactor kunnen invullen en dat hij
           het voor mij uitrekent"). Leeg veld = het voorstel. */
        const eigenVf = Number(dr.querySelector('#kp_vf').value) || null;
        const vf = eigenVf || r.verkoopfactorVoorstel;
        const margeUur = (vf - r.kostprijsfactor) * loon;
        uit.innerHTML = `
          <div class="tblwrap"><table class="tbl kl-af-tbl"><tbody>
            <tr><td>Kostprijsfactor (Pronkert)</td><td class="num n">${h(factorTxt(r.kostprijsfactor))}×</td></tr>
            <tr><td>Kostprijs per uur</td><td class="num n">${h(CRM.euro(r.tariefKostprijs))}</td></tr>
          </tbody><tfoot>
            <tr class="kl-af-fee"><td>${eigenVf ? 'Jouw verkoopfactor' : 'Voorgestelde verkoopfactor <span class="meta">(kostprijs + 0,6)</span>'}</td>
              <td class="num n">${h(factorTxt(vf))}×</td></tr>
          </tfoot></table></div>
          ${eigenVf && margeUur < 0 ? '<div class="note warn kl-af-note">Deze factor ligt ónder de kostprijs — elke gewerkte uur kost dan geld.</div>' : ''}
          <p class="meta kl-af-waarom">Marge bij dit uurloon: ${h(CRM.euro(margeUur))}/u
            (klanttarief ${h(CRM.euro(vf * loon))}/u)${eigenVf ? ` · verschil met kostprijs: ${h(factorTxt(vf - r.kostprijsfactor))} factorpunt` : ''}.</p>
          ${(() => {
            /* Wat levert dit op tót de kosteloze overname? Marge per uur ×
               de overnamegrens uit het veld hieronder — dat is het bedrag
               dat deze uitzendafspraak maximaal waard is voor de klant
               hem gratis mag overnemen (Tjeerd, 22 aug 2026). */
            const ovn = Number(dr.querySelector('#af_ovn').value);
            return ovn > 0 ? `<p class="meta kl-af-waarom">Tot overname (<span class="num">${h(ovn)}</span> uur):
              <b class="num">${h(CRM.euro(margeUur * ovn))}</b> marge.</p>` : '';
          })()}
          <button type="button" class="btn sub sm" id="kp_gebruik">↳ Gebruik als standaardfactor</button>`;
        uit.querySelector('#kp_gebruik').onclick = () => {
          dr.querySelector('#af_std').value = vf.toFixed(2);
          voorbeeld();
          CRM.toast('Standaardfactor ingevuld — controleer en sla op', 'ok');
        };
      }
      ['#kp_cao','#kp_fase','#kp_loon','#kp_vf','#af_ovn'].forEach(sel => {
        const el = dr.querySelector(sel);
        el.addEventListener('input', kpBereken); el.addEventListener('change', kpBereken);
      });
      kpBereken();

      /* ── Fee-regels: rijen toevoegen en verwijderen ───────────── */
      const regelsEl = dr.querySelector('#af_regels');
      /* Per regel drie vormen (Tjeerd, 5 aug 2026: "ik heb ook vaak een
         fixed fee, of 2× een maandsalaris"): percentage over de
         grondslag, een vast bedrag, of n × het bruto maandsalaris. De
         vormkeuze bepaalt welk invoerveld ernaast staat. */
      const tekenRegels = () => {
        /* Bij uitzenden rekent élke regel in een omrekenfactor over het
           uurloon — daar valt niets te kiezen. De soortkeuze hoort dus
           alleen bij W&S, waar een fee een percentage, een vast bedrag óf
           een aantal maandsalarissen kan zijn (naam: Tjeerd, 6 aug 2026:
           "alle functies op een rij, daar de tarieven, dus omrekenfactor
           of W&S"). */
        const uitzend = a.soort === 'uitzenden';
        regelsEl.innerHTML = a.fee_regels.length ? a.fee_regels.map((r,i) => {
          const vorm = uitzend ? 'factor' : (r.vorm === 'vast' || r.vorm === 'maanden' ? r.vorm : 'pct');
          const veld = vorm === 'factor'
            ? `<input type="number" data-rp="${i}" min="0" max="10" step="0.05" value="${nr(r.pct)}" placeholder="2,40">`
            : vorm === 'vast'
            ? `<input type="number" data-rb="${i}" min="0" step="50" value="${nr(r.bedrag)}" placeholder="bedrag">`
            : vorm === 'maanden'
            ? `<input type="number" data-rm="${i}" min="0" max="12" step="0.5" value="${nr(r.maanden)}" placeholder="aantal">`
            : `<input type="number" data-rp="${i}" min="0" max="100" step="0.1" value="${nr(r.pct)}" placeholder="23">`;
          const eenheid = {factor:'× uurloon', pct:'%', vast:'€', maanden:'× maandsalaris'}[vorm];
          return `<div class="kl-af-regel">
            <input type="text" data-rf="${i}" value="${h(r.functiegroep || r.functie || '')}" placeholder="Functiegroep, bijv. Operator (verlading en proces)">
            ${uitzend ? '' : `<select data-rv="${i}" title="Hoe rekent deze fee?">
              <option value="pct"${vorm==='pct'?' selected':''}>percentage</option>
              <option value="vast"${vorm==='vast'?' selected':''}>vast bedrag</option>
              <option value="maanden"${vorm==='maanden'?' selected':''}>maandsalarissen</option>
            </select>`}
            ${veld}
            <span class="kl-af-eenheid">${h(eenheid)}</span>
            <button class="btn sub sm" data-rweg="${i}" title="Regel verwijderen" aria-label="Regel verwijderen">×</button>
          </div>`;
        }).join('')
          : `<p class="meta kl-af-leeg">Nog geen functiegroepen — dan geldt ${uitzend?'de standaardfactor':'het standaardpercentage'} voor alles.</p>`;
        regelsEl.classList.toggle('kl-af-uitzend', uitzend);
        regelsEl.querySelectorAll('[data-rf]').forEach(inp => inp.oninput = () => {
          a.fee_regels[+inp.dataset.rf].functiegroep = inp.value; traag();
        });
        regelsEl.querySelectorAll('[data-rv]').forEach(sel => sel.onchange = () => {
          a.fee_regels[+sel.dataset.rv].vorm = sel.value; tekenRegels(); voorbeeld();
        });
        regelsEl.querySelectorAll('[data-rp]').forEach(inp => inp.oninput = () => {
          a.fee_regels[+inp.dataset.rp].pct = inp.value === '' ? null : Number(inp.value); traag();
        });
        regelsEl.querySelectorAll('[data-rb]').forEach(inp => inp.oninput = () => {
          a.fee_regels[+inp.dataset.rb].bedrag = inp.value === '' ? null : Number(inp.value); traag();
        });
        regelsEl.querySelectorAll('[data-rm]').forEach(inp => inp.oninput = () => {
          a.fee_regels[+inp.dataset.rm].maanden = inp.value === '' ? null : Number(inp.value); traag();
        });
        regelsEl.querySelectorAll('[data-rweg]').forEach(b => b.onclick = () => {
          a.fee_regels.splice(+b.dataset.rweg, 1); tekenRegels(); voorbeeld();
        });
      };
      dr.querySelector('#af_regel_add').onclick = () => {
        a.fee_regels.push({functiegroep:'', pct:a.fee_standaard != null ? a.fee_standaard : 23});
        tekenRegels(); voorbeeld();
      };

      /* ── Formulier terug in het object ────────────────────────── */
      const v = sel => dr.querySelector(sel);
      const num = sel => { const x = v(sel).value; return x === '' ? null : Number(x); };
      function lees(){
        /* a.soort staat al goed: de dienstverleningsknoppen schrijven
           direct op het object. */
        a.ingang = v('#af_ingang').value || null;
        a.einde  = v('#af_einde').value || null;
        a.exclusiviteit_wkn = num('#af_excl');
        a.actief = v('#af_actief').checked;
        a.fee_standaard = num('#af_std');
        a.grondslag = {
          maanden: num('#af_mnd') || 12,
          vt_pct:  num('#af_vt'),
          toeslag: v('#af_g_tos').checked,
          eju:     v('#af_g_eju').checked,
          overig:  v('#af_g_ovg').checked
        };
        a.factuurmoment  = v('#af_fm').value;
        a.betaaltermijn  = num('#af_bt') != null ? num('#af_bt') : 30;
        a.garantie_soort = v('#af_gs').value;
        a.garantie_mnd   = num('#af_gm') != null ? num('#af_gm') : 0;
        a.notitie        = v('#af_note').value.trim();
        a.overname_uren  = num('#af_ovn');
        a.fee_regels     = a.fee_regels
          .map(r => ({functiegroep:String(r.functiegroep || r.functie || '').trim(), pct:r.pct == null || r.pct === '' ? null : Number(r.pct)}));
        /* Kostprijsbasis van de kostprijs-assistent — alleen zinvol bij
           uitzenden, alleen dan blijft hij overeind (zie schema.sql 7c).
           Zonder dit kan de kandidaatkaart nooit de échte Pronkert-kostprijs
           uitrekenen, alleen het kale uurloon. */
        if(a.soort === 'uitzenden'){
          a.cao = v('#kp_cao').value || '';
          a.contractfase = v('#kp_fase').value || '';
        } else { a.cao = ''; a.contractfase = ''; }
      }

      /* ── Voorbeeldberekening ──────────────────────────────────── */
      function voorbeeld(){
        lees();
        const vandaag = CRM.todayISO();
        const proef = {
          naam:'Voorbeeld', klant:k.naam, functie:v('#vb_functie').value.trim(),
          maandloon: num('#vb_loon'), toeslagPct: num('#vb_tos'),
          vtPct: null, ejuPct: num('#vb_eju'), overigPct: 0,
          geplaatstOp: vandaag, start: vandaag
        };
        const r = CRM.fee.bereken(proef, a);
        const uit = dr.querySelector('#vb_uit');
        if(!r.grondslag.compleet){
          uit.innerHTML = '<p class="meta kl-af-leeg">Vul een bruto maandsalaris in om de berekening te zien.</p>';
          return;
        }
        const regels = r.grondslag.opbouw.map(o => `<tr><td>${h(o.label)}${
            o.pct ? ` <span class="meta num">${h(CRM.pct(o.pct, o.pct % 1 ? 2 : 0))}</span>` : ''}</td>
          <td class="num n">${h(CRM.euro(o.bedrag))}</td></tr>`).join('');
        const buiten = r.grondslag.buiten.map(b =>
          `<tr class="kl-af-buiten"><td>${h(b.label)} <span class="meta">${h(b.reden)}</span></td><td class="num n">—</td></tr>`).join('');
        uit.innerHTML = `
          <div class="tblwrap"><table class="tbl kl-af-tbl">
            <tbody>${regels}${buiten}</tbody>
            <tfoot>
              <tr class="kl-af-tot"><td>Grondslag (bruto jaarsalaris)</td><td class="num n">${h(CRM.euro(r.grondslag.jaarSalaris))}</td></tr>
              <tr class="kl-af-fee"><td>Fee${r.pct != null ? ` <span class="num">${h(CRM.pct(r.pct, r.pct % 1 ? 1 : 0))}</span>` : ''}</td>
                <td class="num n">${r.fee != null ? h(CRM.euro(r.fee)) : '—'}</td></tr>
            </tfoot>
          </table></div>
          <p class="meta kl-af-waarom">${h(r.uitleg)}</p>
          <p class="meta kl-af-waarom">Factuur ${h(String(factuurLbl(r.factuurmoment)).toLowerCase())} · betaaltermijn
            <span class="num">${r.betaaltermijn}</span> dagen${r.vervaldatum ? ' · vervalt ' + h(CRM.fmtDate(r.vervaldatum)) : ''}${
            r.garantieTot ? ' · garantie tot ' + h(CRM.fmtDate(r.garantieTot)) : ''}</p>
          ${r.waarschuwingen.map(w => `<div class="note warn kl-af-note">${h(w)}</div>`).join('')}`;
      }
      const traag = CRM.debounce(voorbeeld, 220);

      dr.querySelectorAll('.drawer-b input, .drawer-b select, .drawer-b textarea')
        .forEach(el => {
          /* Het plak-vak hoort niet bij het formulier: elke toetsaanslag
             daar zou anders de voorbeeldberekening laten draaien. */
          if(el.closest('.kl-af-import')) return;
          el.oninput = traag; el.onchange = voorbeeld;
        });

      /* ── Overeenkomst inlezen ─────────────────────────────────── */
      const impVak = dr.querySelector('#af_imp_vak');
      dr.querySelector('#af_imp_knop').onclick = () => {
        impVak.hidden = !impVak.hidden;
        if(!impVak.hidden) dr.querySelector('#af_imp_tekst').focus();
      };
      const fmtFactor = n => n.toLocaleString('nl-NL', {minimumFractionDigits:2, maximumFractionDigits:2}) + '×';
      dr.querySelector('#af_imp_lees').onclick = () => {
        const uitEl = dr.querySelector('#af_imp_uit');
        const p = parseOvereenkomst(dr.querySelector('#af_imp_tekst').value);
        const nieuwe = afsprakenUitParse(p, k.naam);
        if(!nieuwe.length){
          uitEl.innerHTML = '<div class="note warn kl-af-note">Geen tarieventabel herkend. Controleer of de tabel met functies en percentages (of factoren) in de geplakte tekst staat — of vul het formulier hieronder gewoon met de hand in.</div>';
          return;
        }
        const blok = af => {
          const uitzend = af.soort === 'uitzenden';
          const rijen = af.fee_regels.map(r => `<tr><td>${h((r.functiegroep ?? r.functie) || 'Alle functies')}</td>
              <td class="num n">${
                r.vorm === 'vast' ? '€ ' + h(Number(r.bedrag).toLocaleString('nl-NL')) + ' vast'
              : r.vorm === 'maanden' ? h(String(r.maanden).replace('.', ',')) + '× maandsalaris'
              : uitzend ? h(fmtFactor(r.pct)) : h(CRM.pct(r.pct, r.pct % 1 ? 1 : 0))}</td></tr>`).join('')
            + (af.fee_standaard != null ? `<tr><td class="meta">Standaard (als geen functiegroep past)</td>
              <td class="num n">${uitzend ? h(fmtFactor(af.fee_standaard)) : h(CRM.pct(af.fee_standaard, af.fee_standaard % 1 ? 1 : 0))}</td></tr>` : '');
          const vw = [];
          if(af.ingang) vw.push('ingang ' + CRM.fmtDate(af.ingang));
          vw.push(`betaaltermijn <span class="num">${af.betaaltermijn}</span> dgn`);
          if(p.betaalschema) vw.push('facturatie ' + h(p.betaalschema));
          if(uitzend){
            if(af.overname_uren != null) vw.push(`overname na <span class="num">${af.overname_uren}</span> uur`);
          }else{
            vw.push(af.garantie_soort === 'geen' ? 'geen garantie'
              : `garantie <span class="num">${af.garantie_mnd}</span> mnd (${garantieLbl(af.garantie_soort).toLowerCase()})`);
            if(af.exclusiviteit_wkn != null) vw.push(`exclusiviteit <span class="num">${af.exclusiviteit_wkn}</span> wkn`);
            if(af.grondslag.vt_pct != null) vw.push(`vakantiegeld <span class="num">${h(String(af.grondslag.vt_pct).replace('.', ','))}</span>%`);
          }
          const alBezig = perSoort[af.soort];
          return `<div class="kl-af-impkop label">${h(soortLbl(af.soort))}</div>
            <div class="tblwrap"><table class="tbl kl-af-tbl"><tbody>${rijen}</tbody></table></div>
            <p class="meta kl-af-impvw">${vw.join(' · ')}</p>
            ${alBezig ? `<div class="note info kl-af-note">Er loopt al een ${h(soortLbl(af.soort))}-afspraak; die schuift na het vastleggen naar het archief.</div>` : ''}`;
        };
        const mist = [];
        if(p.vt_pct == null && nieuwe.some(x => x.soort !== 'uitzenden')) mist.push('vakantiegeld');
        if(p.betaaltermijn == null) mist.push('betaaltermijn');
        if(p.garantie_soort == null && nieuwe.some(x => x.soort !== 'uitzenden')) mist.push('garantieregeling');
        if(p.ingang == null) mist.push('ingangsdatum');
        uitEl.innerHTML = nieuwe.map(blok).join('')
          + (mist.length ? `<p class="meta kl-af-impmis">Niet in de tekst gevonden (de standaardwaarde geldt): ${mist.join(', ')}.</p>` : '')
          + `<div class="kl-af-impknoppen"><button class="btn" id="af_imp_ok">
              ${nieuwe.length === 1 ? 'Afspraak vastleggen' : 'Beide afspraken vastleggen'}</button></div>`;
        uitEl.querySelector('#af_imp_ok').onclick = async () => {
          let gelukt = 0;
          for(const af of nieuwe){
            af.door = CRM.me();
            if(await bewaarAfspraak(Object.assign({}, af), false)) gelukt++;
          }
          /* Alleen loggen (en sluiten) als er echt iets is opgeslagen —
             precies hier ontstond de spookvermelding bij Antoon Rijnbeek:
             Tjerk las de overeenkomst in, de opslag werd door de
             rechtenregel geweigerd, en het logboek meldde tóch succes. */
          if(gelukt){
            CRM.logActiviteit('klant', k.naam, 'systeem',
              'Commerciële afspraken ingelezen uit de overeenkomst (' + nieuwe.map(x => soortLbl(x.soort)).join(' en ') + ')');
            CRM.drawer.close();
            CRM.render();
          }
        };
      };

      /* ── Overeenkomst als bestand: lezen én bewaren ────────────── */
      const impFile = dr.querySelector('#af_imp_file');
      const impBestandKnop = dr.querySelector('#af_imp_bestand');
      const leesOvereenkomstBestand = async f => {
        if(!f) return;
        const stat = dr.querySelector('#af_imp_bstat');
        stat.textContent = 'Bestand lezen…';
        try{
          if(!CRM.cvParse?.leesBestand) throw new Error('De bestandslezer is niet geladen — herlaad de pagina.');
          /* Dezelfde lezer als het cv-inlezen: pdf via de tekstlaag, docx
             via de eigen zip-lezer — maar zónder kolomdetectie: een
             overeenkomst is één kolom, en de detectie hakte de
             Staalduinen-tarieventabel doormidden (5 aug 2026). */
          const gel = await CRM.cvParse.leesBestand(f, {zonderKolommen: true});
          const tekst = String(gel && gel.tekst || '').trim();
          dr.querySelector('#af_imp_vak').hidden = false;
          dr.querySelector('#af_imp_tekst').value = tekst;
          if(tekst) dr.querySelector('#af_imp_lees').click();
          /* Het bestand zelf is het contract — dat hoort bij Documenten,
             ook als de tarieventabel niet herkend wordt. */
          const rij = await uploadKlantDoc(k, f, 'SWO');
          stat.textContent = (tekst ? 'Gelezen' : 'Geen tekst gevonden — is dit een scan? Plak de tekst dan hieronder.')
            + (rij ? ' · bewaard bij Documenten' : '');
        }catch(e){
          stat.textContent = '';
          CRM.toast(String((e && e.message) || e), 'err');
        }
      };
      if(impBestandKnop) impBestandKnop.onclick = () => impFile.click();
      if(impFile) impFile.onchange = () => { const f = impFile.files[0]; impFile.value = ''; leesOvereenkomstBestand(f); };
      /* Slepen mag ook (Tjeerd, 5 aug 2026): de hele importkaart is het
         doel — laat het bestand vallen en het lezen begint. */
      const impKaart = impBestandKnop ? impBestandKnop.closest('.card') : null;
      if(impKaart){
        ['dragenter','dragover'].forEach(ev => impKaart.addEventListener(ev, e => {
          e.preventDefault(); impKaart.classList.add('kl-drop');
        }));
        impKaart.addEventListener('dragleave', e => {
          if(e.relatedTarget && impKaart.contains(e.relatedTarget)) return;
          impKaart.classList.remove('kl-drop');
        });
        impKaart.addEventListener('drop', e => {
          e.preventDefault(); impKaart.classList.remove('kl-drop');
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if(f) leesOvereenkomstBestand(f);
        });
      }

      /* ── Historie ─────────────────────────────────────────────── */
      const hist = dr.querySelector('#af_hist');
      const andere = alle.filter(x => String(x.id) !== String(a.id));
      hist.innerHTML = andere.length ? `<div class="kl-af-hist">${andere.map(x => {
        const n = CRM.fee.normaliseer(x);
        const loopt = n.actief && CRM.fee.geldigOp(x, CRM.todayISO());
        const bereik = feeBereik(n);
        return `<div class="kl-af-hrij">
          <div style="min-width:0">
            <b class="trunc">${h(soortLbl(n.soort))}${bereik ? ' · ' : ''}<span class="num">${h(bereik)}</span></b>
            <div class="meta num">${h(looptijdTekst(n))}${n.door ? ' · ' + h(n.door) : ''}</div>
          </div>
          <span class="spacer"></span>
          ${loopt ? '<span class="chip green">Loopt</span>' : '<span class="chip">Afgelopen</span>'}
          <button class="btn sub sm" data-open="${h(String(x.id))}">Openen</button>
        </div>`;
      }).join('')}</div>` : '<p class="meta kl-af-leeg">Dit is de eerste vastgelegde afspraak met deze klant.</p>';
      hist.querySelectorAll('[data-open]').forEach(b => b.onclick = () => afspraakDrawer(k, b.dataset.open));
      /* Nieuwe versie van déze soort — voor als de voorwaarden opnieuw
         onderhandeld zijn; de huidige afspraak schuift dan naar het archief. */
      const histNieuw = dr.querySelector('#af_hist_nieuw');
      if(histNieuw) histNieuw.onclick = () => afspraakDrawer(k, null, true, a.soort);

      /* ── Opslaan / verwijderen ────────────────────────────────── */
      dr.querySelector('#af_ok').onclick = async () => {
        lees();
        a.fee_regels = a.fee_regels.filter(r => r.functiegroep || r.pct != null);
        if(a.fee_standaard == null && !a.fee_regels.some(r => r.pct != null))
          return CRM.toast(a.soort === 'uitzenden' ? 'Vul minstens één factor in' : 'Vul minstens één percentage in','err');
        if(a.ingang && a.einde && a.einde < a.ingang)
          return CRM.toast('De einddatum ligt vóór de ingangsdatum','err');
        if(!a.door) a.door = CRM.me();
        CRM.drawer.close();
        /* Alleen loggen wat er écht gebeurd is — het logboek zei eerder
           "vastgelegd" terwijl de opslag geweigerd was. */
        if(await bewaarAfspraak(Object.assign({}, a), bestaat))
          CRM.logActiviteit('klant', k.naam, 'systeem',
            bestaat ? 'Commerciële afspraak bijgewerkt' : 'Commerciële afspraak vastgelegd');
        CRM.render();
      };
      const weg = dr.querySelector('#af_weg');
      if(weg) weg.onclick = async () => {
        if(!await CRM.bevestig('Afspraak verwijderen?', 'De vastgelegde voorwaarden voor ' + k.naam + ' verdwijnen.')) return;
        CRM.drawer.close();
        await verwijderAfspraak(a.id);
        CRM.render();
      };

      tekenRegels();
      voorbeeld();
    }});
}

/* ─── Rail: contactpersonen — altijd in beeld naast de tabs ────── */
function contactBlokHtml(){
  return `<div class="card kl-railkaart kl-r-ct">
    <div class="card-h"><div class="h2">Contactpersonen</div></div>
    <div class="card-b">
      <div class="searchbox kl-ctzoek">
        <input type="search" id="ct_zoek" autocomplete="off" placeholder="Zoek op naam of functie…" value="${h(contactZoek)}">
      </div>
      <div id="ct_lijst"></div>
      <button class="btn ghost sm kl-railknop" id="ct_nieuw">+ Contactpersoon</button>
    </div></div>`;
}

/* ─── Rail: open taken — dé takenplek van de klantkaart ────────── */
function takenBlokHtml(){
  return `<div class="card kl-railkaart kl-r-tk">
    <div class="card-h"><div class="h2">Open taken</div><span class="spacer"></span>
      <button class="btn sm" id="rt_nieuw">+ Taak</button></div>
    <div class="card-b" id="rt_lijst"></div></div>`;
}

/* ─── Rail: notities — het gezamenlijke geheugen van de relatie ── */
/* Het linksboven-blok is sinds 4 aug 2026 niet meer "Notities" maar de
   héle activiteitenstroom. Tjeerd: "ik wil meteen de activiteiten &
   notities naar links, zodat je dit meteen ziet — en vanuit daar wil ik
   alles noteren." Twee dingen veranderden mee:
   - Lange gespreksverslagen worden op drie regels afgekapt (klik = de
     volledige tekst in de tijdlijn). Eén uitgebreid verslag maakte de
     hele zijbalk anders metershoog.
   - Wat je het vaakst vastlegt is de úitkomst van een poging: gebeld,
     geen gehoor, voicemail, appje gestuurd. Dat zijn nu knoppen van één
     klik — allemaal echte contactmomenten, dus laatst_contact loopt mee. */
/* Vierde kolom: telt dit als contactmoment? Een notitie is dat niet — je
   hebt niemand gesproken — en een taak al helemaal niet, die gaat over de
   toekomst. Zonder dat onderscheid zou "even iets opschrijven" de klant op
   het salesbord uit de stiltefilter halen terwijl er geen contact was.
   (Tjeerd, 6 aug 2026: notitie en taak erbij, mét dezelfde
   contactpersoon-koppeling als de belknoppen.) */
/* LinkedIn als eigen contactsoort. Hoort thuis in CRM.ACT_SOORTEN (js/data.js),
   maar dat bestand is van core — zie het VERZOEK AAN CORE onderaan. Tot die tijd
   registreren we hem hier, en alleen als hij nog niet bestaat: alle tijdlijnen
   lezen `CRM.ACT_SOORTEN[soort]` op, dus hiermee toont hij overal netjes in
   plaats van als kale tekst met een bolletje.
   (Tjeerd, 11 aug 2026: "ik doe ook veel leads contacten via LinkedIn. Hier moet
   ook een optie voor zijn in het CRM bij activiteit & notities.") */
if(CRM.ACT_SOORTEN && !CRM.ACT_SOORTEN.linkedin)
  CRM.ACT_SOORTEN.linkedin = {ico:'🔗', lbl:'LinkedIn'};

/* Taak stond hier ooit ook als losse uitkomst, maar taken horen bij de
   rail/het dashboard te staan, niet als activiteit tussen de belpogingen
   (Tjeerd, 13 aug 2026: "taken hoeft niet hier, mag gewoon zoals altijd").
   "Vastleggen + taak" hieronder blijft wél bestaan — dat is een taak ná
   een gelogd contactmoment, geen losse uitkomst. */
const SNEL_UITKOMSTEN = [
  ['bel',      'Gebeld',       'Gebeld',                          true],
  ['bel',      'Geen gehoor',  'Gebeld, geen gehoor',             true],
  ['bel',      'Voicemail',    'Gebeld, voicemail achtergelaten', true],
  ['whatsapp', 'WhatsApp',     'WhatsApp gestuurd',               true],
  ['linkedin', 'LinkedIn',     'Bericht via LinkedIn gestuurd',   true],
  ['mail',     'Gemaild',      'Gemaild',                         true],
  ['notitie',  'Notitie',      '',                                false]
];
/* De knoppenrij plus het invulveldje dat ná een klik verschijnt. Eén klik
   en Enter is genoeg ("Gebeld, geen gehoor" staat er dan), maar wíe wil,
   typt eerst wat er besproken is — dat komt achter de uitkomst te staan.
   (Tjeerd, 4 aug 2026: "dat je wel erbij kan zetten wat er besproken is.") */
function uitkomstenHtml(){
  return `<div class="row tight kl-uitkomsten">${SNEL_UITKOMSTEN.map(([,lbl], i) =>
      `<button type="button" class="chip btn-like" data-uitkomst="${i}">${h(lbl)}</button>`).join('')}
    </div>
    <div class="kl-uitveld" data-uitveld hidden>
      <div class="label" data-uitkop style="margin-bottom:4px"></div>
      <div class="row tight kl-uitwie" data-uitwie style="margin-bottom:6px"></div>
      <textarea rows="2" data-uittekst placeholder="Wat is er besproken? Leeg laten mag — Enter legt vast."></textarea>
      <div class="row tight" style="margin-top:6px">
        <button type="button" class="btn sm" data-uitok>Vastleggen</button>
        <button type="button" class="btn ghost sm" data-uitoktaak>Vastleggen + taak</button>
        <button type="button" class="btn ghost sm" data-uitweg>Annuleren</button>
      </div>
    </div>`;
}
/* opts.contact: sta je al op de kaart van één persoon, dan is de vraag
   "met wie?" overbodig en landt alles meteen op die persoon. Zo kan de
   contactkaart dezelfde knoppenrij gebruiken (naam: Tjeerd, 7 aug 2026)
   zonder dat er twee versies van dezelfde logica ontstaan. */
function bindUitkomsten(root, k, na, opts){
  const vast = (opts && opts.contact) || null;
  const veld = root.querySelector('[data-uitveld]'); if(!veld) return;
  const tekst = veld.querySelector('[data-uittekst]');
  CRM.dictee?.hang(tekst);
  const wieEl = veld.querySelector('[data-uitwie]');
  let keuze = null, wie = null;
  /* Mét wie? Tjeerd (5 aug 2026): "ik werk vanuit de relatiekaart, maar
     ik bel een specifieke contactpersoon — die moet ik kunnen aantikken
     zonder naar de contactkaart te gaan." Kies je een persoon, dan wordt
     de activiteit op díe persoon vastgelegd; zijn kaart en zijn "laatste
     contact" lopen dan vanzelf mee, en de relatiekaart toont hem toch al
     (die mengt contactpersoon-activiteiten mee). */
  const tekenWie = () => {
    if(vast){ wieEl.hidden = true; wie = vast; return; }
    const cts = (CRM.state.contacten||[]).filter(x => x.klant === k.naam);
    if(!cts.length){ wieEl.hidden = true; wie = null; return; }
    wieEl.hidden = false;
    wieEl.innerHTML = `<span class="meta">met</span>
      <button type="button" class="chip btn-like${!wie?' sel':''}" data-wie="">de klant algemeen</button>`
      + cts.map(ct => `<button type="button" class="chip btn-like${wie && String(wie.id)===String(ct.id)?' sel':''}"
          data-wie="${h(String(ct.id))}">${h(ct.naam)}</button>`).join('');
    CRM.$$('[data-wie]', wieEl).forEach(b => b.onclick = () => {
      const id = b.dataset.wie;
      wie = id ? cts.find(ct => String(ct.id) === id) || null : null;
      tekenWie();
      tekst.focus();
    });
  };
  const taakKnop = veld.querySelector('[data-uitoktaak]');

  const toon = i => { keuze = i;
    const [soort,, standaard] = SNEL_UITKOMSTEN[i];
    veld.hidden = false;
    /* Bij bellen en appen is de uitkomst de kop ("Gebeld, geen gehoor").
       Notitie heeft geen standaardzin — daar is de tekst zelf de inhoud,
       dus daar dient de kop alleen als opschrift. */
    veld.querySelector('[data-uitkop]').textContent = standaard || 'NOTITIE';
    tekst.placeholder = soort === 'notitie'
      ? 'Wat wil je vastleggen? Tip: @collega stuurt diegene een melding.'
      : 'Wat is er besproken? Leeg laten mag — Enter legt vast.';
    tekenWie();
    tekst.value = ''; tekst.focus(); };
  const dicht = () => { veld.hidden = true; keuze = null; wie = null; };
  const vastleggen = async (metTaak) => {
    if(keuze == null) return;
    const [soort,, standaard, isContact] = SNEL_UITKOMSTEN[keuze];
    const extra = tekst.value.trim();
    const met = wie;

    /* ── Bellen, appen, notitie: activiteit ── */
    const regel = standaard ? (extra ? standaard + ': ' + extra : standaard) : extra;
    if(!regel){ tekst.focus(); return; }        /* een lege notitie zegt niets */
    dicht();
    if(met) await CRM.logActiviteit('contact', String(met.id), soort, regel);
    else await CRM.logActiviteit('klant', k.naam, soort, regel);
    if(extra) CRM.verwerkTags(extra, met ? 'contact' : 'klant', met ? String(met.id) : k.naam);
    /* Alleen een écht contactmoment verzet "laatste contact". Een notitie
       is geen gesprek; die zou de klant anders ten onrechte uit de
       stiltefilter op het salesbord halen. */
    if(isContact) await bewaarKlant(k.naam, {laatst_contact: CRM.todayISO()});
    na();
    /* "Vastleggen + taak": pas ná het opslaan, zodat het contactmoment
       vaststaat ook als de taak hierna wordt geannuleerd — de notitie is
       het geheugen, de taak alleen het vervolg. Zelfde CRM.taakModal als
       op de contactkaart (naam: Tjeerd, 10 aug 2026: "dit moet met al
       deze knoppen"). */
    if(metTaak && CRM.taakModal){
      const naam = met ? met.naam : k.naam;
      const r = await CRM.taakModal({
        entiteit: met ? 'contact' : 'klant', ref: met ? String(met.id) : k.naam,
        refLabel: met ? `${met.naam} (${k.naam})` : k.naam,
        tekst: naam + ' '
      });
      if(r) na();
    }
  };
  CRM.$$('[data-uitkomst]', root).forEach(b => b.onclick = () => toon(+b.dataset.uitkomst));
  veld.querySelector('[data-uitok]').onclick = () => vastleggen(false);
  if(taakKnop) taakKnop.onclick = () => vastleggen(true);
  veld.querySelector('[data-uitweg]').onclick = dicht;
  tekst.onkeydown = e => {
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); vastleggen(false); }
    if(e.key === 'Escape') dicht();
  };
}
function notitiesBlokHtml(){
  return `<div class="card kl-railkaart kl-r-nt">
    <div class="card-h"><div class="h2">Activiteiten & notities</div></div>
    <div class="card-b">
      ${uitkomstenHtml()}
      <div id="rn_lijst"></div>
      <div class="f-row kl-ntinvoer">
        <textarea id="rn_tekst" rows="2" placeholder="Korte notitie… (@naam meldt een collega)"></textarea>
        <button class="btn sm" id="rn_opslaan" style="align-self:flex-end">Opslaan</button>
      </div>
    </div></div>`;
}

function railNotities(mount, k){
  const el = mount.querySelector('#rn_lijst'); if(!el) return;
  const naarTijdlijn = () => {
    tabActief = 'activiteiten';
    mount.querySelectorAll('#k_tabs .tab').forEach(x => x.classList.toggle('on', x.dataset.t === 'activiteiten'));
    tabInhoud(mount, k);
  };
  const teken = () => {
    /* Alle soorten, ook die bij contactpersonen van deze relatie —
       iedereen ziet hetzelfde beeld, en "Gebeld · geen gehoor" hoort er
       net zo goed bij als een verslag. */
    const ctIds = new Set((CRM.state.contacten||[]).filter(x => x.klant === k.naam).map(c => String(c.id)));
    /* Ook de vacatures van deze klant: de AM legt daar vast, de relatie
       moet het tonen (Tjeerd, 6 aug 2026). */
    const vacBij = new Map();
    (index().vac.get(k.naam) || LEEG).forEach(vc => vacBij.set(String(vc.id), vc));
    const alle = CRM.state.activiteiten
      .filter(a => (a.entiteit==='klant' && a.ref===k.naam)
                || (a.entiteit==='contact' && ctIds.has(String(a.ref)))
                || (a.entiteit==='vacature' && vacBij.has(String(a.ref))))
      .sort((a,b) => String(b.op||'').localeCompare(String(a.op||'')));
    const top = alle.slice(0, 5);
    el.innerHTML = top.length ? top.map(a => `
      <div class="rn-item" data-rnitem title="Klik voor de volledige tijdlijn">
        <div class="rn-kop">${h(((CRM.ACT_SOORTEN||{})[a.soort]||{}).lbl || a.soort)}${a.extra?.verslag?' · verslag':''}${
          a.entiteit==='vacature' ? ' · ' + h(vacBij.get(String(a.ref))?.functie || 'vacature') : ''}</div>
        <div class="rn-tekst">${h(a.tekst)}</div>
        <div class="meta num">${h(a.door||'—')} · ${h(CRM.geleden(a.op))}</div>
      </div>`).join('') + (alle.length > 5
        ? `<button class="btn sub sm" id="rn_alle">Alle ${alle.length} in de tijdlijn →</button>` : '')
      : `<div class="meta">Nog niets vastgelegd — wat hier staat ziet het hele team.</div>`;
    const alleBtn = el.querySelector('#rn_alle');
    if(alleBtn) alleBtn.onclick = naarTijdlijn;
    CRM.$$('[data-rnitem]', el).forEach(d => d.onclick = naarTijdlijn);
  };
  const blok = mount.querySelector('.kl-r-nt');
  if(blok) bindUitkomsten(blok, k, teken);
  const inp = mount.querySelector('#rn_tekst');
  CRM.dictee?.hang(inp);
  mount.querySelector('#rn_opslaan').onclick = async () => {
    const tekst = inp.value.trim(); if(!tekst) return;
    await CRM.logActiviteit('klant', k.naam, 'notitie', tekst);
    CRM.verwerkTags(tekst, 'klant', k.naam);
    inp.value = '';
    teken();
    CRM.toast('Notitie opgeslagen','ok');
  };
  teken();
}

function railTaken(el, k){
  if(!el) return;
  /* Niet alleen de taken die aan de relatie zelf hangen, ook die aan haar
     contactpersonen. Een taak die je via de belknoppen op een persoon zet
     (entiteit 'contact') was hier onzichtbaar — terwijl juist dát de nette
     manier van vastleggen is. Alleen het Opvolgingen-tabblad van Sales
     telde ze mee, dus de kaart en de lijst spraken elkaar tegen.
     (Tjeerd, 20 aug 2026: "de taak is niet altijd te zien daar.") */
  const ctNaam = new Map((CRM.state.contacten||[]).filter(x => x.klant === k.naam)
    .map(x => [String(x.id), x.naam]));
  const taken = (CRM.state.taken||[]).filter(t => !t.klaar
      && ((t.entiteit === 'klant' && t.ref === k.naam)
       || (t.entiteit === 'contact' && ctNaam.has(String(t.ref)))))
    .sort((a,b) => String(a.datum||'').localeCompare(String(b.datum||'')));
  if(!taken.length){
    el.innerHTML = '<p class="meta" style="margin:0">Geen open taken bij deze klant.</p>';
    return;
  }
  el.innerHTML = `<div class="kl-taken">${taken.map(t => {
    const wie = [t.voor ? 'voor ' + t.voor : '', t.door && t.door !== t.voor ? 'van ' + t.door : '']
      .filter(Boolean).join(' · ');
    const bijPersoon = t.entiteit === 'contact' ? ctNaam.get(String(t.ref)) : '';
    return `<div class="kl-taak">
      <label><input type="checkbox" data-taak="${h(t.id)}">
        <div style="flex:1;min-width:0"><b>${h(t.tekst)}</b>
          <div class="meta"><span class="num">${h(CRM.fmtDate(t.datum))}</span>${wie ? ' · ' + h(wie) : ''}${
            bijPersoon ? ' · bij ' + h(bijPersoon) : ''}</div></div>
        ${t.prioriteit==='Hoog'?'<span class="chip amber">Hoog</span>':''}
      </label>
      <button type="button" class="lnk kl-taakbewerk" data-taakbewerk="${h(t.id)}" title="Taak aanpassen">bewerk</button>
    </div>`;
  }).join('')}</div>`;
  el.querySelectorAll('[data-taak]').forEach(cb => cb.onchange = async () => {
    const t = CRM.state.taken.find(x => String(x.id) === cb.dataset.taak);
    if(!t) return;
    await bewaarRij('crm_taken','taken', Object.assign({}, t, {klaar:true}), true);
    if(CRM.salesmeter) CRM.salesmeter.belTaakAf(t);
    CRM.navBadges();
    railTaken(el, k);
  });
  /* Niet alleen afvinken — ook aanpassen als de datum of het onderwerp
     toch anders moet. Zelfde gedeelde taakvenster als overal, nu in
     bewerkstand (Tjeerd, 13 aug 2026). */
  el.querySelectorAll('[data-taakbewerk]').forEach(b => b.onclick = async () => {
    const t = CRM.state.taken.find(x => String(x.id) === b.dataset.taakbewerk);
    if(!t) return;
    const rij = await CRM.taakModal({bewerken:t});
    if(rij){ CRM.navBadges(); railTaken(el, k); }
  });
}

/* Contactpersonenlijst op de pagina verversen (bv. na een nieuw verslag). */
function contactLijstVerversen(k){
  const el = document.getElementById('ct_lijst');
  if(el) contactLijst(el, k);
}

/* "Geen gehoor": zelfde halfautomatische WhatsApp-ritueel als in het
   Verkoop-bord (js/sales.js) — hier óók, want dit is de pagina waar
   accountbeheer de belronde daadwerkelijk doet. Bewust dezelfde tekst en
   logica, niet gedeeld over de modules heen (zelfde opzet als bewaarKlant
   hierboven, dat ook per module een eigen kopie heeft). */
function geenGehoorBericht(contactNaam, klantNaam){
  const voornaam = String(contactNaam||'').trim().split(/\s+/)[0] || '';
  const afzender = String(CRM.me()||'').trim().split(/\s+/)[0] || 'Ploeggenoten';
  const bedrijf = String(klantNaam||'').trim();
  return `Hoi${voornaam?' '+voornaam:''}, met ${afzender} van Ploeggenoten. Wij zijn een recruitmentbureau voor productie, logistiek en industrie, met een sterke focus op social media marketing.

We filmen wervingsvideo's bij${bedrijf?' '+bedrijf:' jullie'} op de vloer en zetten die gericht uit via Meta. Zo versterk je je werkgeversmerk en bereik je ook wie niet actief zoekt. De hele werving pakken wij op, uitzenden of werving en selectie, alles op no cure no pay.

Ik probeerde je net al te bellen. Heb je vandaag tijd om elkaar even te spreken?`;
}
async function geenGehoor(k, contactId){
  const c = (CRM.state.contacten||[]).find(x => String(x.id) === String(contactId));
  if(!c || !c.telefoon) return;
  const link = CRM.waHref(c.telefoon, geenGehoorBericht(c.naam, k.naam));
  if(link) window.open(link, '_blank', 'noopener');
  await CRM.logActiviteit('klant', k.naam, 'bel', `Gebeld, geen gehoor — WhatsApp-appje klaargezet voor ${c.naam}`);
  await bewaarKlant(k.naam, {laatst_contact: CRM.todayISO()});
  CRM.toast(`Belpoging vastgelegd — WhatsApp geopend voor ${c.naam}`, 'ok');
  contactLijstVerversen(k);
}

/* Laatste contactmoment met déze persoon (uit de contact-activiteiten). */
function laatsteContactPersoon(ct){
  const ops = CRM.activiteitenVoor('contact', ct.id)
    .map(a => (a.extra && a.extra.datum) || a.op).filter(Boolean).sort();
  return ops.length ? ops[ops.length-1] : null;
}

/* Wie is er deze maand jarig bij deze klant? Dát is het moment waarop een AM
   belt — daarom staat het boven de contactpersonenlijst en niet weggestopt in
   een dossier. Alleen dag en maand; het jaartal blijft in de database.
   Staat de kolom nog niet in de database, dan komt hier niets: dan hoort er
   ook niets te staan. Geen enkele verjaardag deze maand → geen blok (de lege
   staat van de lijst eronder vertelt de rest). */
function jarigBlokHtml(contacten){
  if(!heeftGeboortedatum()) return '';
  const vandaag = CRM.todayISO();
  const maandNu = vandaag.slice(5,7), dagNu = vandaag.slice(8,10);
  const rij = contacten
    .map(c => ({c, md: mmdd(c.geboortedatum)}))
    .filter(x => x.md.slice(0,2) === maandNu)
    .sort((a,b) => a.md.localeCompare(b.md) || String(a.c.naam).localeCompare(String(b.c.naam),'nl'));
  if(!rij.length) return '';
  return `<div class="kl-jarig">
    <span class="kl-jarig-kop">Jarig deze maand</span>
    ${rij.map(({c, md}) => {
      const dag = md.slice(3);
      const wanneer = dag === dagNu ? 'vandaag'
        : (dag < dagNu ? 'was ' : '') + dagMaand(c.geboortedatum);
      return `<div class="kl-jarig-rij${dag === dagNu ? ' nu' : ''}" data-ct="${h(c.id)}"
        title="Open het dossier van ${h(c.naam)}">
        <b class="trunc">${h(c.naam)}</b><span class="num">${h(wanneer)}</span>
      </div>`;
    }).join('')}
  </div>`;
}

function contactLijst(el, k){
  if(!el) return;
  const q = contactZoek.trim().toLowerCase();
  const alle = contactenVan(k.naam).slice()
    .sort((a,b) => (b.hoofd?1:0) - (a.hoofd?1:0) || String(a.naam).localeCompare(String(b.naam),'nl'));
  const rij = q ? alle.filter(x => (String(x.naam)+' '+String(x.functie||'')).toLowerCase().includes(q)) : alle;
  /* Boven de lijst, dus ook zichtbaar als het zoekveld de jarige wegfiltert
     of de lijst mobiel is ingeklapt. */
  const jarig = jarigBlokHtml(alle);

  /* Zoekveld alleen tonen als er iets te zoeken valt — bij nul of twee
     contactpersonen is het een dood bedieningselement in een smalle rail. */
  const zoekBox = document.querySelector('.kl-r-ct .kl-ctzoek');
  if(zoekBox) zoekBox.hidden = alle.length < 4 && !q;

  if(!alle.length){
    el.innerHTML = CRM.ui.leeg('Nog geen contactpersonen','Leg vast met wie je bij deze klant schakelt.');
    return;
  }
  if(!rij.length){
    el.innerHTML = jarig + CRM.ui.leeg('Geen contactpersoon gevonden','Probeer een ander zoekwoord.');
    el.querySelectorAll('[data-ct]').forEach(r => r.onclick = () => contactDrawer(k, r.dataset.ct));
    return;
  }
  /* Mobiel: ingeklapt tot de eerste drie, met "toon alle". */
  const mobiel = window.matchMedia && window.matchMedia('(max-width:900px)').matches;
  const inklappen = mobiel && !contactAlles && !q && rij.length > 3;
  const toon = inklappen ? rij.slice(0,3) : rij;
  el.innerHTML = jarig + `<div class="kl-contacten">${toon.map(x => {
    const lc = laatsteContactPersoon(x);
    return `
    <div class="kl-ct" data-ct="${h(x.id)}" title="Open het dossier van ${h(x.naam)}">
      <div class="kl-ct-wie">
        <div class="row tight"><b>${h(x.naam)}</b>${x.hoofd?'<span class="chip green">Hoofdcontact</span>':''}</div>
        <div class="meta">${h(x.functie||'—')}</div>
      </div>
      <div class="kl-ct-links kl-contact">
        ${x.telefoon?`<a class="num" href="tel:${h(String(x.telefoon).replace(/\s/g,''))}">${h(x.telefoon)}</a>
          <span class="kl-sep">·</span><a href="${h(CRM.waHref(x.telefoon))}" target="_blank" rel="noopener" title="Open WhatsApp (Web) bij dit nummer">wa</a>
          <span class="kl-sep">·</span><a href="#" data-geengehoor="${h(x.id)}" title="Legt de belpoging vast en zet een WhatsApp-appje klaar">geen gehoor</a>`:''}
        ${x.telefoon&&x.email?'<span class="kl-sep">·</span>':''}
        ${x.email?`<a href="mailto:${h(x.email)}">${h(x.email)}</a>`:''}
        ${!x.telefoon&&!x.email?'<span class="meta">geen gegevens</span>':''}
      </div>
      <span class="meta num kl-ct-lc">${lc ? 'laatste contact: '+h(CRM.geleden(lc)) : 'nog geen verslag'}</span>
    </div>`;}).join('')}</div>
    ${inklappen ? `<button class="btn ghost sm kl-railknop" id="ct_alle">Toon alle <span class="num">${rij.length}</span></button>` : ''}`;

  /* Hele rij klikbaar → dossier; telefoon/mail-links blijven gewoon werken. */
  el.querySelectorAll('[data-ct]').forEach(r => r.onclick = () => contactDrawer(k, r.dataset.ct));
  el.querySelectorAll('.kl-ct a').forEach(a => a.onclick = e => e.stopPropagation());
  el.querySelectorAll('[data-geengehoor]').forEach(a => a.onclick = e => { e.preventDefault(); geenGehoor(k, a.dataset.geengehoor); });
  const alleBtn = el.querySelector('#ct_alle');
  if(alleBtn) alleBtn.onclick = () => { contactAlles = true; contactLijst(el, k); };
}

/* ─── Contactpersoon-dossier (drawer): gegevens + notities +
       gespreksverslagen + taak, alles per persoon ──────────────── */
function contactDrawer(k, ctId){
  const ct = (CRM.state.contacten||[]).find(x => String(x.id) === String(ctId));
  if(!ct) return;
  const acts = CRM.activiteitenVoor('contact', ct.id).slice()
    .sort((a,b) => new Date((b.extra&&b.extra.datum)||b.op) - new Date((a.extra&&a.extra.datum)||a.op));
  const items = acts.map(a => {
    const wanneer = (a.extra && a.extra.datum) || a.op;
    return {
      ico: (CRM.ACT_SOORTEN[a.soort]||{}).ico || '•',
      titel: (a.extra && a.extra.verslag ? 'Gespreksverslag' : (CRM.ACT_SOORTEN[a.soort]||{}).lbl || a.soort)
             + (a.door ? ' · ' + a.door : ''),
      wanneer: CRM.fmtDate(wanneer) + ' · ' + CRM.geleden(wanneer),
      tekst: a.tekst
    };
  });
  /* Verjaardag: alleen dag en maand, en alleen als de kolom er is én iemand
     hem heeft ingevuld. Vandaag jarig krijgt een chip, want dan bel je nú. */
  const jarigOp = heeftGeboortedatum() ? dagMaand(ct.geboortedatum) : '';
  const jarigNu = !!jarigOp && mmdd(ct.geboortedatum) === CRM.todayISO().slice(5);
  const links = [
    ct.telefoon ? `<a class="num" href="tel:${h(String(ct.telefoon).replace(/\s/g,''))}">${h(ct.telefoon)}</a>` : '',
    ct.telefoon && CRM.waHref(ct.telefoon) ? `<a href="${h(CRM.waHref(ct.telefoon))}" target="_blank" rel="noopener" title="Open WhatsApp (Web) bij dit nummer">WhatsApp</a>` : '',
    ct.email    ? `<a href="mailto:${h(ct.email)}">${h(ct.email)}</a>` : '',
    veiligeUrl(ct.linkedin) ? `<a href="${h(veiligeUrl(ct.linkedin))}" target="_blank" rel="noopener">LinkedIn</a>` : ''
  ].filter(Boolean).join('<span class="kl-sep">·</span>');

  CRM.drawer.open(`
    <div class="drawer-h">
      <div style="min-width:0;flex:1">
        <div class="row tight" style="gap:10px"><div class="h2" style="font-size:17px">${h(ct.naam)}</div>
          ${ct.hoofd?'<span class="chip green">Hoofdcontact</span>':''}
          ${jarigNu?'<span class="chip green">Jarig vandaag</span>':''}</div>
        <div class="meta" style="margin-top:3px">${h([ct.functie, k.naam].filter(Boolean).join(' · '))}${
          jarigOp && !jarigNu ? ` · jarig op <span class="num">${h(jarigOp)}</span>` : ''}</div>
        ${links ? `<div class="kl-contact">${links}</div>` : '<div class="kl-contact meta">Nog geen contactgegevens</div>'}
      </div>
      <button class="btn ghost sm x" data-close>Sluiten</button>
    </div>
    <div class="drawer-b">
      <div class="row tight" style="margin-bottom:18px">
        <button class="btn ghost sm" id="cd_notitie">Notitie</button>
        <button class="btn ghost sm" id="cd_verslag">Gespreksverslag</button>
        ${ct.email ? '<button class="btn ghost sm" id="cd_mail">Mailen</button>' : ''}
        ${outlookAan() && (ct.email || ct.telefoon)
          ? '<button class="btn ghost sm" id="cd_outlook" title="Zet deze persoon in je Outlook-adresboek, dan ziet je telefoon wie er belt">Naar Outlook</button>' : ''}
        <button class="btn ghost sm" id="cd_plan">Inplannen</button>
        <button class="btn sm" id="cd_taak">+ Taak</button>
        <span class="spacer"></span>
        <button class="btn sub sm" id="cd_bewerk">Bewerken</button>
      </div>
      ${ct.note ? `<div class="note info" style="margin-bottom:16px">${h(ct.note)}</div>` : ''}
      <div class="label" style="margin-bottom:10px">Notities & gespreksverslagen</div>
      ${CRM.ui.tijdlijn(items)}
      ${CRM.mailUI.blokHtml(ct.email, 'cd_mailblok')}
    </div>`, {onOpen(dr){
      /* Mail pas ophalen nu de drawer echt openstaat — nooit in de lijst. */
      CRM.mailUI.laad(dr, ct.email, 'cd_mailblok');
      const mailKnop = dr.querySelector('#cd_mail');
      if(mailKnop) mailKnop.onclick = () => mailAanContact(k, ct);
      const olKnop = dr.querySelector('#cd_outlook');
      if(olKnop) olKnop.onclick = () => CRM.naarOutlook(olKnop, {
        naam: ct.naam, email: ct.email, telefoon: ct.telefoon,
        bedrijf: k.naam, functie: ct.functie
      });
      /* Het mailadres in de kop opent hetzelfde venster (of blijft mailto). */
      CRM.mailUI.bindLinks(dr.querySelector('.drawer-h'), mailOptiesContact(k, ct));
      dr.querySelector('#cd_notitie').onclick = async () => {
        const tekst = await CRM.vraag('Notitie bij ' + ct.naam,
          {multiline:true, hint:'Tip: @collega stuurt diegene een melding.', knop:'Vastleggen'});
        if(!tekst) return;
        await CRM.logActiviteit('contact', String(ct.id), 'notitie', tekst);
        CRM.verwerkTags(tekst, 'contact', String(ct.id));
        CRM.toast('Vastgelegd','ok');
        contactLijstVerversen(k);
        contactDrawer(k, ct.id);
      };
      dr.querySelector('#cd_verslag').onclick = () => verslagModal(k, ct);
      /* Inplannen mét deze persoon al aangevinkt. */
      dr.querySelector('#cd_plan').onclick = () => planModal(k, {
        contactIds:[ct.id], titel:`Gesprek — ${ct.naam} (${k.naam})`,
        na(){ contactLijstVerversen(k); }
      });
      dr.querySelector('#cd_taak').onclick = () => {
        CRM.taakModal({entiteit:'klant', ref:k.naam, refLabel:`${ct.naam} (${k.naam})`});
      };
      dr.querySelector('#cd_bewerk').onclick = () =>
        contactModal(k, ct, verwijderd => { if(verwijderd) CRM.drawer.close(); else contactDrawer(k, ct.id); });
    }});
}

/* Mailen met een contactpersoon: met Outlook-koppeling een opstelvenster,
   zonder koppeling gewoon mailto. Na versturen wordt het gesprek gelogd en
   ververst de drawer (en dus ook het mailblok). */
function mailOptiesContact(k, ct){
  return {
    aan: ct.email || '',
    wie: `${ct.naam} — ${k.naam}`,
    set: 'klant',
    ctx: { voornaam: voornaamVan(ct.naam), klant: k.naam },
    entiteit: 'contact', ref: String(ct.id),
    na(){ contactLijstVerversen(k); contactDrawer(k, ct.id); }
  };
}
function mailAanContact(k, ct){ CRM.mailUI.opstellen(mailOptiesContact(k, ct)); }

/* Gespreksverslag: groter tekstvak + datum (standaard vandaag). */
function verslagModal(k, ct){
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Gespreksverslag</div>
      <p class="sub" style="margin:6px 0 0">${h(ct.naam)} — ${h(k.naam)}</p></div>
    <div class="modal-b">
      <div class="f-row"><label>Datum van het gesprek</label>
        <input type="date" id="vg_datum" value="${h(CRM.todayISO())}" style="max-width:180px"></div>
      <div class="f-row"><label>Verslag</label>
        <textarea id="vg_tekst" style="min-height:180px" placeholder="Wat is er besproken, welke afspraken zijn gemaakt, wat is de volgende stap…&#10;&#10;Tip: @collega stuurt diegene een melding."></textarea></div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="vg_ok">Verslag opslaan</button></div>`, {onOpen(m){
    setTimeout(()=>m.querySelector('#vg_tekst').focus(), 60);
    m.querySelector('#vg_ok').onclick = async () => {
      const tekst = m.querySelector('#vg_tekst').value.trim();
      if(!tekst) return CRM.toast('Schrijf eerst het verslag','err');
      const datum = m.querySelector('#vg_datum').value || CRM.todayISO();
      CRM.modal.close();
      await CRM.logActiviteit('contact', String(ct.id), 'gesprek', tekst, {verslag:true, datum});
      CRM.verwerkTags(tekst, 'contact', String(ct.id));
      CRM.toast('Gespreksverslag vastgelegd','ok');
      contactLijstVerversen(k);
      contactDrawer(k, ct.id);
    };
  }});
}

function contactModal(k, ct, na){
  const n = ct || {id:CRM.uid(), klant:k.naam, naam:'', functie:'', telefoon:'', email:'', linkedin:'', hoofd:false, note:''};
  const jarig = heeftGeboortedatum();
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">${ct?'Contactpersoon bewerken':'Nieuwe contactpersoon'}</div></div>
    <div class="modal-b">
      <div class="f-grid">
        <div class="f-row"><label>Naam</label><input type="text" id="c_naam" value="${h(n.naam)}"></div>
        <div class="f-row"><label>Functie</label><input type="text" id="c_functie" value="${h(n.functie)}"></div>
        <div class="f-row"><label>Telefoon</label><input type="tel" id="c_tel" value="${h(n.telefoon)}"></div>
        <div class="f-row"><label>E-mail</label><input type="email" id="c_mail" value="${h(n.email)}"></div>
        ${jarig ? `<div class="f-row"><label for="c_gb">Geboortedatum</label>
          <input type="date" id="c_gb" value="${h(String(n.geboortedatum||'').slice(0,10))}">
          <span class="hint">Alleen dag en maand komen in beeld — nooit het jaartal of de leeftijd.</span></div>` : ''}
      </div>
      <div class="f-row"><label>LinkedIn</label><input type="url" id="c_li" value="${h(n.linkedin||'')}" placeholder="https://linkedin.com/in/…"></div>
      <div class="f-row"><label>Notitie</label><textarea id="c_note">${h(n.note)}</textarea></div>
      <label class="check"><input type="checkbox" id="c_hoofd"${n.hoofd?' checked':''}> Hoofdcontact bij deze klant</label>
    </div>
    <div class="modal-f">
      ${ct?'<button class="btn sub" id="c_weg">Verwijderen</button>':''}
      <span class="spacer"></span>
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="c_ok">Opslaan</button>
    </div>`, {onOpen(m){
      /* Nieuw: naam herkennen uit je telefoonboek (js/telefoonboek.js). */
      if(!ct) CRM.telefoonboek?.hang(m, {naam:'#c_naam', functie:'#c_functie', tel:'#c_tel', mail:'#c_mail', klant:k.naam});
      m.querySelector('#c_ok').onclick = async () => {
        const rij = Object.assign({}, n, {
          naam:m.querySelector('#c_naam').value.trim(), functie:m.querySelector('#c_functie').value.trim(),
          telefoon:m.querySelector('#c_tel').value.trim(), email:m.querySelector('#c_mail').value.trim(),
          linkedin:m.querySelector('#c_li').value.trim(),
          note:m.querySelector('#c_note').value.trim(), hoofd:m.querySelector('#c_hoofd').checked
        });
        /* Geboortedatum alleen meesturen als de kolom bestaat; anders sneuvelt
           de hele update en kan er niets meer aan deze persoon gewijzigd
           worden. Leeg veld = leegmaken, dus expliciet null. */
        if(jarig) rij.geboortedatum = m.querySelector('#c_gb').value || null;
        if(!rij.naam) return CRM.toast('Vul een naam in','err');
        CRM.modal.close();
        /* Hooguit één hoofdcontact per klant. */
        if(rij.hoofd) for(const x of CRM.state.contacten.filter(x => x.klant === k.naam && x.hoofd && String(x.id)!==String(rij.id)))
          await bewaarRij('crm_contacten','contacten', Object.assign({}, x, {hoofd:false}), true);
        await bewaarRij('crm_contacten','contacten', rij, !!ct);
        CRM.render();
        if(na) na(false);
      };
      const weg = m.querySelector('#c_weg');
      if(weg) weg.onclick = async () => {
        if(!await CRM.bevestig('Contactpersoon verwijderen?', n.naam)) return;
        CRM.modal.close(); await verwijderRij('crm_contacten','contacten', n.id); CRM.render();
        if(na) na(true);
      };
    }});
}

/* ═══════════════════════════════════════════════════════════════
   VOOR HET DASHBOARD: wie is er jarig?

   CRM.contactVerjaardagen(datum, dagen) → [{contact, klant, eigenaar,
                                             wanneer, dagen, dagMaand}]

   • datum   ISO 'YYYY-MM-DD'; leeg of ongeldig = vandaag.
   • dagen   hoeveel dagen je vooruit kijkt, 0 (standaard) = alleen die dag.
   • wanneer de verjaardag in het jáár van de vraag ('2026-08-12') — nooit
             het geboortejaar. dagMaand is de kant-en-klare weergave ('12 aug')
             zodat een aanroeper de ruwe datum niet hoeft aan te raken.
   • contact bevat alléén wat je nodig hebt om te feliciteren
             ({id, naam, functie, telefoon, email}) — bewust zónder
             geboortedatum, zodat het geboortejaar deze module niet verlaat.

   Let op: bij een 29-februari-kind in een gewoon jaar is `wanneer` de 28e
   (dán zet je de taak) terwijl `dagMaand` '29 feb' blijft — dat is zijn
   verjaardag, en zo staat het ook op de klantkaart.

   Gesorteerd op datum, daarbinnen op naam. Bestaat de kolom nog niet in de
   database, dan heeft geen enkele rij een geboortedatum en komt er netjes
   een lege lijst uit — de aanroeper hoeft daar niets voor te doen. */
CRM.contactVerjaardagen = function(datum, dagen){
  const start = /^\d{4}-\d{2}-\d{2}$/.test(String(datum||'')) ? String(datum) : CRM.todayISO();
  const venster = Math.max(0, Math.min(366, Math.floor(Number(dagen)) || 0));
  const jarigen = (CRM.state.contacten || []).filter(c => mmdd(c.geboortedatum));
  const uit = [];
  if(!jarigen.length) return uit;
  const [jr, mnd, dg] = start.split('-').map(Number);
  for(let i = 0; i <= venster; i++){
    const d = new Date(jr, mnd - 1, dg + i);
    const iso = isoVan(d), md = iso.slice(5);
    const opDag = jarigen.filter(c => {
      const g = mmdd(c.geboortedatum);
      /* 29 februari: in een gewoon jaar vieren we hem op de 28e, anders zou
         die persoon drie jaar op vier van de lijst vallen. */
      return g === md || (g === '02-29' && md === '02-28' && !schrikkeljaar(d.getFullYear()));
    }).sort((a,b) => String(a.naam).localeCompare(String(b.naam),'nl'));
    for(const c of opDag){
      const kl = CRM.klant(c.klant);
      uit.push({
        contact: {id:c.id, naam:c.naam || '', functie:c.functie || '',
                  telefoon:c.telefoon || '', email:c.email || ''},
        klant: c.klant || '',
        eigenaar: (kl && kl.eigenaar) || '',
        wanneer: iso, dagen: i, dagMaand: dagMaand(c.geboortedatum)
      });
    }
  }
  return uit;
};

/* ─── Signalen — alleen tonen wat echt speelt ─────────────────── */
function signalenHtml(k, c, lc){
  const s = [];
  const d = CRM.dagenGeleden(lc);
  if(d == null)   s.push('Er is nog nooit contact vastgelegd bij deze klant.');
  else if(d > 30) s.push(`Al <b class="num">${d}</b> dagen geen contact — tijd voor een belletje.`);

  /* Oude vacatures samen in één regel: een klant met acht stilstaande
     vacatures kreeg anders acht losse bullets en dan leest niemand het. */
  const oud = c.open.map(v => ({v, dg: CRM.dagenGeleden(v.aangemaakt)}))
    .filter(x => x.dg != null && x.dg > 30).sort((a,b) => b.dg - a.dg);
  if(oud.length === 1)
    s.push(`Vacature <b>${h(oud[0].v.functie)}</b> staat <b class="num">${oud[0].dg}</b> dagen open.`);
  else if(oud.length > 1)
    s.push(`<b class="num">${oud.length}</b> vacatures staan langer dan 30 dagen open — langste: <b>${h(oud[0].v.functie)}</b> (<b class="num">${oud[0].dg}</b> dagen).`);

  const garantie = c.cs.filter(x => {
    if(x.fase !== 'Gestopt' || !x.gestoptOp || !x.geplaatstOp) return false;
    const mnd = (new Date(x.gestoptOp) - new Date(x.geplaatstOp)) / 2592000000;
    return mnd >= 0 && mnd <= (x.garantieMnd || 2);
  });
  if(garantie.length)
    s.push(`<b class="num">${garantie.length}</b> kandidaat${garantie.length===1?'':'en'} gestopt binnen de garantieperiode (${garantie.map(x=>h(x.naam)).join(', ')}).`);

  const afgewezen = c.cs.filter(x => x.afvalCat === 'Klant wees af');
  if(afgewezen.length >= 3)
    s.push(`Deze klant wees <b class="num">${afgewezen.length}</b> voorgestelde kandidaten af — scherper voorselecteren of verwachtingen bijstellen.`);

  if(!s.length) return '';
  return `<div class="card"><div class="card-h"><div class="h2">Signalen</div>
      <span class="chip amber num">${s.length}</span></div>
    <div class="card-b"><ul class="kl-sig">${s.map(x=>`<li>${x}</li>`).join('')}</ul></div></div>`;
}

/* ─── Tabs: vijf, geen dubbelingen ────────────────────────────── */
function tabsHtml(k, c){
  const acts  = CRM.activiteitenVoor('klant', k.naam);
  const docs  = (CRM.state.documenten||[]).filter(x => x.entiteit === 'klant' && x.ref === k.naam);
  const evals = acts.filter(a => a.extra && a.extra.evaluatie);
  /* Deze tab was de enige zonder teller (stond hard op 0). Daardoor moest
     je hem openklikken om te zien of er íets was vastgelegd, terwijl het
     detailpaneel in Sales die teller wél laat zien. */
  const actTab = ['activiteiten','Activiteiten & notities',
    acts.length + (CRM.state.contacten||[]).filter(x => x.klant === k.naam)
      .reduce((n,ct) => n + CRM.activiteitenVoor('contact', ct.id).length, 0)];
  const vacTab = ['vacatures','Vacatures', c.vs.length];
  return [
    /* Zonder vacatures voorop wat er dan speelt: het gesprek. */
    ...(salesModus(k.naam) ? [actTab, vacTab] : [vacTab]),
    ['kandidaten','Kandidaten', c.cs.length],
    ...(salesModus(k.naam) ? [] : [actTab]),
    ['evaluaties','Evaluaties', evals.length],
    ['documenten','Documenten', docs.length]
  ].map(([kk,lbl,n]) => `<button class="tab${tabActief===kk?' on':''}" data-t="${kk}">${h(lbl)}${n?`<span class="cnt num">${n}</span>`:''}</button>`).join('');
}

function tabInhoud(mount, k){
  const el = mount.querySelector('#k_tabinhoud');
  const c  = cijfers(k.naam);
  const fn = {
    vacatures:    () => tabVacatures(el, k, c),
    kandidaten:   () => tabKandidaten(el, k, c),
    activiteiten: () => tabActiviteiten(el, k),
    evaluaties:   () => tabEvaluaties(el, k),
    documenten:   () => tabDocumenten(el, k)
  }[tabActief];
  if(fn) fn(); else el.innerHTML = '';
}

/* ─── Tab: vacatures ──────────────────────────────────────────── */
/* ═══ O&O-sessies van deze klant ═══════════════════════════════════
   Een sessie wordt gehouden ÓP een vacature, maar je kijkt ernaar per
   relatie: "wanneer komen we bij Whisk langs en wie zit erin". Daarom staat
   het overzicht hier, onder de vacatures, en niet alleen op de vacaturekaart.

   Alles loopt via CRM.oo (js/data.js) — dezelfde bron als de vacaturekaart en
   de kandidatenkaart. Vroeger las dit blok een eigen lijstje uit
   js/recruitment.js en leidde het de functies af uit wie erin zat; dan zei de
   klantkaart iets anders dan het sessievenster zodra iemand doorschoof.
   Klant, functie en locatie komen nu uit de vacature; sessies van vóór die
   wijziging vallen in CRM.oo terug op hun eigen tekstvelden, dus die blijven
   gewoon leesbaar.

   (Tjeerd, 2 aug 2026: "via de klantenkaart kan ik matchen voor welke
   vacature(s) we de O&O sessie doen, soms meerdere functies in 1 sessie".) */

/* Vier kandidaten per sessie is het streefgetal — daaronder is niet fout,
   alleen nog niet vol. Eén constante, zodat de teller en de tekst in het
   plan-venster niet uit elkaar kunnen lopen. */
const OO_STREEF = 4;

const vacIsOpen = v => (v.status || 'Open') === 'Open';

/* Sorteervolgorde: aanstaande sessies eerst, oplopend (de eerstvolgende
   bovenaan — dat is de sessie waar je nog kandidaten voor zoekt), daarna wat
   geweest is, aflopend (de meest recente eerst). Sessies zonder datum staan
   onderaan de aanstaande groep: ze zijn nog niet geweest, maar ze zijn ook
   nergens in te plannen. */
function ooVanKlant(naam){
  if(!CRM.oo) return {komend:[], geweest:[], alles:[]};
  const vandaag = CRM.todayISO();
  const alle = CRM.oo.bijKlant(naam);
  const komend = alle.filter(s => !s.datum || s.datum >= vandaag)
    .sort((a,b) => String(a.datum || '9999').localeCompare(String(b.datum || '9999')) ||
                   String(a.tijd || '').localeCompare(String(b.tijd || '')));
  const geweest = alle.filter(s => s.datum && s.datum < vandaag)
    .sort((a,b) => String(b.datum).localeCompare(String(a.datum)));
  return {komend, geweest, alles: komend.concat(geweest)};
}

/* Welke vacatures je aan een sessie mag hangen: de open vacatures van deze
   klant, plus de vacatures die al aan déze sessie hangen — ook als die
   inmiddels vervuld of gesloten zijn. Anders zou een sessie wijzigen stilletjes
   een vacature loskoppelen die niemand heeft aangeraakt. */
function ooVacKeuze(naam, alGekozen){
  const houd = new Set((alGekozen || []).filter(Boolean).map(String));
  const uit = (CRM.vacaturesVan(naam) || []).filter(v => vacIsOpen(v) || houd.has(String(v.id)));
  /* Hangt er een vacature van een ándere relatie aan de sessie, dan zetten we
     die er alsnog bij. Zonder hem staat hij niet in de lijst, verdwijnt zijn
     vinkje en zou opslaan hem stilletjes loskoppelen. */
  const bekend = new Set(uit.map(v => String(v.id)));
  houd.forEach(id => {
    if(bekend.has(id)) return;
    const v = (CRM.state.vacs || []).find(x => String(x.id) === id);
    if(v) uit.push(v);
  });
  return uit.sort((a,b) => String(a.functie||'').localeCompare(String(b.functie||''),'nl'));
}

function ooRegelHtml(s, vandaag){
  const vacs   = CRM.oo.vacatures(s);
  /* Twee verschillende tellingen, bewust:
     • vóór de sessie tel je wie er nú op staat (leden) — dat is de vraag bij
       het plannen: "zitten er al vier in?";
     • ná de sessie tel je iedereen die erin heeft gezeten (deelnemers), want
       dan is iedereen doorgeschoven naar een volgende fase en zou een
       geslaagde sessie er als leeg bij staan. */
  const verleden = !!(s.datum && s.datum < vandaag);
  const mensen = CRM.oo.deelnemers(s.id);
  const aantal = verleden ? mensen.length : CRM.oo.leden(s.id).length;
  const loc = CRM.oo.locatie(s);
  /* De functietitel is de doorklik naar de vacaturekaart, net als bij de
     vacatureregels hierboven. Een oude sessie zonder vacature toont zijn eigen
     functietekst, grijs — er is niets om heen te klikken. */
  const wat = vacs.length
    ? vacs.map(v => `<button type="button" class="kl-oovac" data-oovac="${h(String(v.id))}"
        title="Open de vacaturekaart">${h(v.functie || 'vacature')}</button>`).join('')
    : `<span class="kl-oolos">${h(CRM.oo.functie(s) || 'niet aan een vacature gekoppeld')}</span>`;
  return `<div class="kl-oorij${verleden ? ' weg' : ''}">
    <div class="kl-oodat">
      <span class="num">${h(s.datum ? CRM.fmtDay(s.datum) : 'geen datum')}</span>
      ${s.tijd ? `<span class="num kl-ootijd">${h(s.tijd)}</span>` : ''}
    </div>
    <div class="kl-oowat">
      <div class="kl-oovacs">${wat}</div>
      <div class="meta">${loc ? h(loc) : 'locatie nog niet ingevuld'}</div>
      ${mensen.length ? `<div class="kl-oomensen">${mensen.map(c =>
        `<button type="button" class="kl-ookand" data-ookand="${h(String(c.id))}"
           title="Open de kandidatenkaart">${h(c.naam)}</button>`).join('')}</div>` : ''}
    </div>
    <span class="kl-ooaantal num${aantal >= OO_STREEF ? ' goed' : ''}"
      title="${verleden ? 'Deelnemers aan deze sessie' : 'Streef naar ' + OO_STREEF + ' kandidaten per sessie'}"
      >${aantal}${verleden ? '' : '/' + OO_STREEF}</span>
    <button type="button" class="btn ghost sm kl-oobew" data-oobew="${h(String(s.id))}">Wijzigen</button>
  </div>`;
}

function ooBlokHtml(k){
  if(!CRM.oo) return '';
  /* Alleen bij een relatie waar ook echt iets loopt. Bij een lead of prospect
     staat er geen vacature en geen kandidaat, en dan is een lege O&O-sectie
     ("nog geen sessies") ruis op een kaart die juist over acquisitie gaat.
     (Tjeerd, 3 aug 2026: "O&O sessie mag weg in de kaart" — bij een lead, waar
     hij niets toevoegt.) */
  const open = (CRM.vacaturesVan(k.naam) || []).filter(vacIsOpen);
  const {komend, alles} = ooVanKlant(k.naam);
  if(!alles.length && !open.length) return '';
  const vandaag = CRM.todayISO();
  return `<div class="kl-oo">
    <div class="kl-tabkop"><div class="h2">O&amp;O-sessies</div>
      <span class="meta">${komend.length
        ? `<b class="num">${komend.length}</b> gepland` : 'niets gepland'}</span>
      <span class="spacer"></span>
      ${open.length ? '<button class="btn ghost sm" id="k_oonieuw">+ Sessie plannen</button>' : ''}</div>
    ${alles.length ? `<div class="kl-oolijst">${alles.map(s => ooRegelHtml(s, vandaag)).join('')}</div>` : ''}
    ${!open.length
      ? `<p class="meta kl-oohint">Een sessie hoort altijd bij een vacature, en bij deze relatie staat er geen open. Voeg hierboven eerst een vacature toe — daarna kun je er een sessie op plannen.</p>`
      : (!alles.length
        ? `<p class="meta kl-oohint">Nog geen sessies voor deze relatie. Plan er een op een van de open vacatures en koppel er kandidaten aan — die komen dan op fase O&amp;O sessie te staan.</p>`
        : '')}
  </div>`;
}

function ooBlokBind(el, k){
  if(!CRM.oo) return;
  const nieuw = el.querySelector('#k_oonieuw');
  if(nieuw) nieuw.onclick = () => ooPlanModal(k, null);
  el.querySelectorAll('[data-oobew]').forEach(b =>
    b.onclick = () => ooPlanModal(k, b.dataset.oobew));
  /* Eigen attributen (data-oovac / data-ookand) in plaats van de data-vopen en
     data-kand van de vacaturelijst: dit blok moet blijven werken waar het ook
     wordt ingehangen, zonder van de bindingen van een andere lijst af te
     hangen. */
  el.querySelectorAll('[data-oovac]').forEach(b =>
    b.onclick = () => CRM.ga('hot', {id: b.dataset.oovac}));
  el.querySelectorAll('[data-ookand]').forEach(b =>
    b.onclick = () => CRM.ga('kandidaten', {id: b.dataset.ookand}));
}

/* ── Sessie plannen of wijzigen vanaf de relatiekaart ──────────────
   Anders dan op de vacaturekaart (js/hot.js) staat de hoofdvacature hier niet
   vast: je komt binnen bij de klant, dus je kiest zelf op wélke vacature de
   sessie wordt gehouden. Extra vacatures vink je daarnaast aan — voor als er
   kandidaten voor een tweede functie bij zitten.

   Bewust GEEN "snel een kandidaat aanmaken met alleen een naam": zo ontstond er
   een kaart zonder telefoonnummer, zonder bron en zonder intake, en die
   vervuiling kwam pas bij de klant aan het licht. Koppelen doe je op de
   vacature- of kandidatenkaart, waar de hele persoon in beeld is. */
function ooPlanModal(k, sid){
  const s = sid ? CRM.oo.van(sid) : null;
  const extraNu = new Set(((s && Array.isArray(s.extra_vacatures)) ? s.extra_vacatures : []).map(String));
  const opties = ooVacKeuze(k.naam, [s && s.vacature_id].concat([...extraNu]));
  if(!opties.length)
    return CRM.toast('Deze relatie heeft geen open vacature om een sessie op te plannen — voeg er eerst een toe','err');

  /* Een oude sessie zonder vacature krijgt een lege keuze bovenaan: hem stil
     aan de eerste de beste vacature hangen zou de geschiedenis verzinnen.
     Wél verplicht bij opslaan, zodat zo'n sessie er alsnog een krijgt. */
  const losseSessie = !!(s && !s.vacature_id);
  /* Een nieuwe sessie begint op de eerste open vacature — die keuze is bijna
     altijd goed en scheelt een klik. Een bestáánde sessie houdt de zijne, ook
     als die leeg is: dan staat de lege keuze bovenaan en kies je hem zelf. */
  const hoofdNu = s ? String(s.vacature_id || '') : String((opties[0] && opties[0].id) || '');
  const vacVan = id => opties.find(v => String(v.id) === String(id)) || null;
  /* De status erbij zodra een vacature niet meer open is, en de klantnaam als
     het er eentje van een andere relatie is — anders staat er tweemaal
     dezelfde functietitel zonder verschil. */
  const optieLbl = v => (v.functie || 'vacature')
    + (v.klant && v.klant !== k.naam ? ` — ${v.klant}` : '')
    + (vacIsOpen(v) ? '' : ` (${v.status || 'gesloten'})`);

  CRM.modal.open(`
    <div class="modal-h"><div class="h2">O&amp;O-sessie ${s ? 'wijzigen' : 'plannen'}</div>
      <div class="meta" style="margin-top:2px">${h(k.naam)}</div></div>
    <div class="modal-b" style="max-height:70vh;overflow-y:auto">
      <div class="f-row"><label for="oo_vac">Op welke vacature?</label>
        <select id="oo_vac">
          ${losseSessie ? '<option value="">— nog niet gekoppeld —</option>' : ''}
          ${opties.map(v => `<option value="${h(String(v.id))}"${
            String(v.id) === hoofdNu ? ' selected' : ''}>${h(optieLbl(v))}</option>`).join('')}
        </select>
        <span class="hint">Klant, functie en locatie komen hieruit. Zitten er kandidaten voor een tweede functie bij, vink die dan onderaan aan.</span></div>
      <div class="f-grid">
        <div class="f-row"><label for="oo_datum">Datum</label>
          <input type="date" id="oo_datum" value="${h(String((s && s.datum) || '').slice(0,10))}"></div>
        <div class="f-row"><label for="oo_tijd">Tijd</label>
          <input type="time" id="oo_tijd" value="${h((s && s.tijd) || '')}"></div>
      </div>
      <div class="f-row"><label for="oo_loc">Locatie</label>
        <input type="text" id="oo_loc" value="${h((s && s.locatie) || '')}">
        <span class="hint" id="oo_lochint"></span></div>
      <div class="f-row"><label>Zitten er kandidaten voor een andere functie bij?</label>
        <div id="oo_extra" class="kl-ooextra"></div></div>
      <div class="note err" id="oo_err" style="display:none"></div>
    </div>
    <div class="modal-f">
      ${s ? '<button class="btn sub" id="oo_weg">Verwijderen</button>' : ''}
      <span class="spacer"></span>
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="oo_ok">${s ? 'Wijzigingen bewaren' : 'Sessie plannen'}</button>
    </div>`, {onOpen(m){
      const sel  = m.querySelector('#oo_vac');
      const loc  = m.querySelector('#oo_loc');
      const hint = m.querySelector('#oo_lochint');
      const err  = m.querySelector('#oo_err');

      /* De locatie volgt de gekozen vacature zolang de gebruiker er zelf niets
         anders heeft neergezet. Bij een bestaande sessie met een eigen locatie
         blijft die dus staan, ook als je van vacature wisselt. */
      let locHandmatig = !!(s && s.locatie);
      loc.oninput = () => { locHandmatig = true; };

      const teken = () => {
        const hoofd = vacVan(sel.value);
        hint.textContent = hoofd && hoofd.locatie
          ? `De locatie van deze vacature is ${hoofd.locatie}.`
          : 'Waar de sessie plaatsvindt.';
        if(!locHandmatig) loc.value = (hoofd && hoofd.locatie) || k.locatie || '';
        /* De keuzelijst voor extra vacatures wordt opnieuw opgebouwd zodra de
           hoofdvacature wisselt — die mag er niet twee keer in staan. Wat al
           aangevinkt was onthouden we in extraNu, zodat opnieuw tekenen geen
           vinkjes wist. */
        const rest = opties.filter(v => String(v.id) !== String(sel.value));
        const bak = m.querySelector('#oo_extra');
        bak.innerHTML = rest.length
          ? rest.map(v => `<label class="check"><input type="checkbox" value="${h(String(v.id))}"${
              extraNu.has(String(v.id)) ? ' checked' : ''}>
              <span>${h(optieLbl(v))}${v.locatie ? ` <span class="meta">${h(v.locatie)}</span>` : ''}</span></label>`).join('')
          : `<span class="hint">${h(k.naam)} heeft verder geen vacature om bij te zetten.</span>`;
        bak.querySelectorAll('input[type=checkbox]').forEach(i => i.onchange = () => {
          if(i.checked) extraNu.add(i.value); else extraNu.delete(i.value);
        });
      };
      sel.onchange = teken;
      teken();

      m.querySelector('#oo_ok').onclick = async () => {
        const toon = tekst => { err.style.display = ''; err.textContent = tekst; };
        if(!sel.value){ toon('Kies op welke vacature deze sessie wordt gehouden.'); sel.focus(); return; }
        const datum = m.querySelector('#oo_datum').value;
        if(!datum){ toon('Kies de datum van de sessie.'); m.querySelector('#oo_datum').focus(); return; }
        /* Alleen de vinkjes die nog naast de gekozen hoofdvacature staan —
           extraNu kan er nog eentje bevatten die je net tot hoofdvacature
           promoveerde, en dan zou hij dubbel worden opgeslagen. */
        const extra = [...extraNu].filter(id => id !== String(sel.value));
        const rij = await CRM.oo.bewaar({
          id: s ? s.id : null,
          vacature_id: String(sel.value),
          extra_vacatures: extra,
          datum, tijd: m.querySelector('#oo_tijd').value || '',
          locatie: loc.value.trim()
        });
        /* Ging het mis, dan heeft CRM.oo.bewaar de melding al gegeven; het
           venster blijft open zodat je het opnieuw kunt proberen. */
        if(!rij) return;
        CRM.modal.close();
        const v = vacVan(sel.value);
        await CRM.logActiviteit('klant', k.naam, 'systeem',
          `O&O-sessie ${s ? 'gewijzigd' : 'gepland'} op ${CRM.fmtDate(datum)}${
            v ? ' voor ' + (v.functie || 'vacature') : ''}`);
        CRM.toast(s ? 'Sessie bijgewerkt' : 'Sessie gepland','ok');
        CRM.render();
      };

      const weg = m.querySelector('#oo_weg');
      if(weg) weg.onclick = async () => {
        const n = CRM.oo.deelnemers(s.id).length;
        const ok = await CRM.bevestig('O&O-sessie verwijderen?',
          `${CRM.oo.label(s)} verdwijnt.` + (n
            ? ` ${n === 1 ? 'De gekoppelde kandidaat raakt' : `De ${n} gekoppelde kandidaten raken`} los van de sessie; de kaarten blijven staan.`
            : ''),
          {gevaarlijk:true, knop:'Ja, verwijderen'});
        if(!ok) return;
        CRM.modal.close();
        await CRM.oo.verwijder(s.id);
        CRM.toast('Sessie verwijderd','ok');
        CRM.render();
      };
    }});
}

function tabVacatures(el, k, c){
  const alle = c.vs.slice().sort((a,b) =>
    String(a.status||'Open').localeCompare(String(b.status||'Open')) ||
    String(a.functie).localeCompare(String(b.functie),'nl'));
  el.innerHTML = `
    <div class="kl-tabkop"><div class="h2">Vacatures</div>
      <span class="meta num">${alle.length} totaal · ${c.open.length} open</span>
      <span class="spacer"></span>
      <button class="btn sm" id="v_nieuw">Vacature toevoegen</button></div>
    ${alle.length ? alle.map(v => vacatureHtml(v, k)).join('') :
      CRM.ui.leeg('Nog geen vacatures','Voeg de eerste opdracht van deze klant toe.')}
    ${ooBlokHtml(k)}`;

  ooBlokBind(el, k);
  el.querySelector('#v_nieuw').onclick = () => vacatureModal(k, null);
  /* De functietitel is de doorklik naar de vacaturekaart (naam: Tjeerd,
     5 aug 2026: "drukken op de vacature en doorgezet worden — niet via
     bewerken"). De losse Bewerken-knop is daarmee vervallen; preventDefault
     zodat de klik het blok niet óók uitklapt. */
  el.querySelectorAll('[data-vopen]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    CRM.ga('hot', {id: b.dataset.vopen});
  });
  /* Overleg over déze vacature inplannen — zelfde venster, ander onderwerp. */
  el.querySelectorAll('[data-vplan]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const v = c.vs.find(x => String(x.id) === b.dataset.vplan); if(!v) return;
    planModal(k, {titel:`Overleg ${v.functie} — ${k.naam}`});
  });
  /* Aanvullen opent hetzelfde venster, maar met het informatieblok al open —
     je klikte er tenslotte juist op om dat in te vullen. */
  el.querySelectorAll('[data-vinfo]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    vacatureModal(k, c.vs.find(v => String(v.id) === b.dataset.vinfo), {infoOpen:true});
  });
  el.querySelectorAll('[data-vweb]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    websiteModal(k, c.vs.find(v => String(v.id) === b.dataset.vweb));
  });
  el.querySelectorAll('[data-kand]').forEach(a => a.onclick = e => {
    e.preventDefault(); CRM.ga('kandidaten',{id:a.dataset.kand});
  });
}

function vacatureHtml(v, k){
  const dg = CRM.dagenGeleden(v.aangemaakt);
  const open = (v.status||'Open') === 'Open';
  const kandidaten = (index().kand.get(k.naam) || LEEG).filter(c =>
    String(c.vacatureId||'') === String(v.id) || (!c.vacatureId && c.functie === v.functie));
  /* Ook hier: fase '' = geïmporteerd, niet in traject. */
  const lopend = kandidaten.filter(c => !!c.fase && !CRM.DONE.includes(c.fase));
  const sal = (v.sal_min || v.sal_max)
    ? `<span class="chip num">${CRM.euro(v.sal_min)} – ${CRM.euro(v.sal_max)}</span>` : '';
  /* Zelfde kleurtaal als het Vacatures-bord (CRM.vacSignaal, js/hot.js):
     rode streep = hot, amber = knelt of on hold, grijs = incompleet, geen
     streep = loopt — en vervuld gedempt, want dat vraagt geen aandacht.
     Eén gedeelde functie, dus kaart en bord zeggen nooit iets anders. */
  const sig = CRM.vacSignaal ? CRM.vacSignaal(v) : {rand:'', lbl:'', kleur:''};
  /* Altijd dichtgeklapt (naam: Tjeerd, 5 aug 2026): open vacatures die
     zichzelf uitklapten maakten de kaart te druk. De functietitel is de
     doorklik naar de vacaturekaart; de rest van de regel klapt uit. */
  return `<details${CRM.ui.frand(sig.rand, 'kl-vac' + (sig.gedempt ? ' kl-vac-stil' : ''))}>
    <summary>
      <div style="min-width:0;flex:1">
        <b class="kl-vaclink" data-vopen="${h(String(v.id))}" title="Open de vacaturekaart">${h(v.functie)}</b>
        ${/* Wie gaat hier bij de klant over? Eén blik, geen doorklik
             (Tjeerd, 6 aug 2026). */''}
        <div class="meta">${h(v.locatie||k.locatie||'—')} · <span class="num">${Number(v.aantal)||1}</span> gevraagd · <span class="num">${lopend.length}</span> in traject${
          (() => { const ct = v.contact_id
            ? (CRM.state.contacten||[]).find(c => String(c.id) === String(v.contact_id)) : null;
            return ct ? ' · via ' + h(ct.naam) : ''; })()}</div>
      </div>
      ${sal}
      ${sig.lbl && !sig.gedempt ? `<span class="chip ${sig.kleur}">${h(sig.lbl)}</span>` : ''}
      ${/* Status is een wóórd, geen kleur — groen op "Open" suggereerde
           dat open goed nieuws is, terwijl open gewoon werk is. */''}
      <span class="chip">${h(v.status||'Open')}</span>
      ${open && dg!=null ? `<span class="chip${dg>30?' amber':''}">open <span class="num">${dg}</span> dgn</span>` : ''}
      <button class="btn sub sm" data-vplan="${h(String(v.id))}">Inplannen</button>
    </summary>
    <div class="kl-vac-b">
      ${/* Het websiteblok ("voor de website · 0 van 8") is hier weg —
           Tjeerd (5 aug 2026): "hier is rust nodig; op de vacaturekaart
           moet zelf staan dat hij incompleet is." Dat staat daar nu ook. */''}
      ${v.omschrijving ? `<p class="sub" style="margin:0 0 10px">${h(v.omschrijving)}</p>` : ''}
      ${/* Afgevallen kandidaten niet tussen de lopende trajecten — dat is
           ruis op de kaart (Tjeerd, 5 aug 2026). Ze blijven bestaan (tab
           Kandidaten, Uitval bij Recruitment); hier alleen de teller.
           Sortering: wie het meest recent bewoog bovenaan. */''}
      ${(() => {
        const actief = kandidaten.filter(c => c.fase !== 'Afgevallen')
          .sort((a,b) => String(laatsteKandContact(b)||'').localeCompare(String(laatsteKandContact(a)||'')));
        const afgevallen = kandidaten.length - actief.length;
        return (actief.length ? `<div class="kl-kandlijst">${actief.map(c=>kandRegel(c)).join('')}</div>`
            : '<p class="meta" style="margin:0">Nog geen kandidaten gekoppeld aan deze vacature.</p>')
          + (afgevallen ? `<p class="meta" style="margin:6px 0 0">${afgevallen} afgevallen kandida${afgevallen===1?'at':'ten'} — zie de tab Kandidaten.</p>` : '');
      })()}
    </div></details>`;
}

/* webChip en webBlokHtml zijn hier weggehaald (Tjeerd, 5 aug 2026): het
   websiteblok gaf ruis op de relatiekaart. De onderliggende gegevens en
   modals (vacInfo, mistTekst, data-vinfo/data-vweb) bestaan nog — de
   marketeer werkt ermee via het marketingbord en de vacaturekaart. */

function laatsteKandContact(c){
  let nieuwste = null;
  const kijk = op => { if(op && (!nieuwste || op > nieuwste)) nieuwste = op; };
  (index().actKand.get(String(c.id)) || LEEG).forEach(a => kijk(a.op));
  (c.notities || LEEG).forEach(n => kijk(n.op));
  return nieuwste || c.since || null;
}
function kandRegel(c){
  const lc = laatsteKandContact(c);
  const d  = CRM.dagenGeleden(lc);
  /* De hele rij in de tint van de fase, niet alleen het chipje — Tjeerd
     (5 aug 2026): "van mij mogen de kaarten echt de kleuren krijgen, dit
     geeft meer variatie". Tint licht (~8%), rand vol: zo blijft de tekst
     leesbaar en zie je tóch in één blik wie waar staat. */
  const kleur = c.fase ? CRM.faseKleur(c.fase) : '';
  const tint  = kleur ? ` style="border-left:3px solid ${kleur};background:${kleur}14"` : '';
  return `<a class="kl-kand"${tint} data-kand="${h(String(c.id))}" href="#kandidaten/${encodeURIComponent(c.id)}">
    <div class="kl-kand-wie"><b class="trunc">${h(c.naam)}</b>
      <div class="meta trunc">${h(c.functie||'—')}${c.woonplaats?' · '+h(c.woonplaats):''}</div></div>
    ${c.fase
      /* De chip in de tint van de fase — dezelfde kleurtaal als de
         kolommen op het Klanttrajecten-bord, zodat je in één blik ziet
         hoe ver iemand is (Tjeerd, 5 aug 2026). */
      ? `<span class="chip" style="background:${CRM.faseKleur(c.fase)}22;border-color:${CRM.faseKleur(c.fase)}88"><i class="dot" style="background:${CRM.faseKleur(c.fase)}"></i>${h(c.fase)}</span>`
      /* Geïmporteerde kandidaten hebben geen fase; een lege chip met alleen
         een stip zegt niets — benoem het gewoon. */
      : '<span class="chip">zonder fase</span>'}
    ${c.rec?`<span class="meta kl-rec">${h(c.rec)}</span>`:''}
    <span class="meta num kl-when${d!=null&&d>=14?' let':''}">${h(CRM.geleden(lc)||'—')}</span>
  </a>`;
}

/* ─── Tab: kandidaten ─────────────────────────────────────────── */
function tabKandidaten(el, k, c){
  const groepen = {};
  if(groepeer === 'vacature'){
    c.cs.forEach(x => {
      const v = c.vs.find(v => String(v.id) === String(x.vacatureId||''));
      const key = v ? v.functie : (x.functie || 'Zonder vacature');
      (groepen[key] = groepen[key] || []).push(x);
    });
  } else {
    CRM.PHASES.forEach(p => { const g = c.cs.filter(x => x.fase === p.k); if(g.length) groepen[p.k] = g; });
    const rest = c.cs.filter(x => !CRM.PHASES.some(p => p.k === x.fase));
    if(rest.length) groepen['Overig'] = rest;
  }
  el.innerHTML = `
    <div class="kl-tabkop"><div class="h2">Kandidaten</div>
      <span class="meta num">${c.cs.length} totaal · ${c.lopend.length} lopend</span>
      <span class="spacer"></span>
      <div class="seg" id="k_grp">
        <button data-g="fase" class="${groepeer==='fase'?'on':''}">Per fase</button>
        <button data-g="vacature" class="${groepeer==='vacature'?'on':''}">Per vacature</button>
      </div></div>
    ${Object.keys(groepen).length ? Object.keys(groepen).map(g => `
        <div class="kl-groep"><div class="label">${h(g)} <span class="num">${groepen[g].length}</span></div>
          <div class="kl-kandlijst">${groepen[g].map(x=>kandRegel(x)).join('')}</div></div>`).join('')
      : CRM.ui.leeg('Nog geen kandidaten','Zodra je iemand voorstelt bij deze klant verschijnt die hier.')}`;

  el.querySelectorAll('#k_grp button').forEach(b => b.onclick = () => {
    groepeer = b.dataset.g; P.set('groepeer', groepeer); tabKandidaten(el, k, c);
  });
  el.querySelectorAll('[data-kand]').forEach(a => a.onclick = e => { e.preventDefault(); CRM.ga('kandidaten',{id:a.dataset.kand}); });
}

/* ─── Tab: activiteiten & notities ────────────────────────────────
   Taken staan hier bewust NIET meer — de zijrail is dé takenplek.
   Afgeronde taken die als activiteit gelogd zijn verschijnen wel
   gewoon in de tijdlijn. ─────────────────────────────────────── */
/* ─── Opgeslagen activiteit bewerken ─────────────────────────────
   Tjeerd (4 aug 2026): "ik wil notities kunnen aanpassen als ze al
   opgeslagen zijn." Een typefout of een vergeten detail hoort geen tweede
   notitie te worden. Alleen handmatige soorten zijn bewerkbaar —
   systeemregels (fasewissels) en evaluaties niet, die zijn een meting.
   Wie bewerkt wordt vastgelegd in extra.bewerkt; de tijdlijn toont
   "· bewerkt" zodat niemand denkt dat dit de oorspronkelijke tekst is.
   Gedeeld via CRM.bewerkActiviteit: de contactkaart gebruikt hem ook. */
const BEWERKBAAR = new Set(['notitie','gesprek','bel','mail','whatsapp','linkedin','bezoek']);
/* Andere modules moeten "laatste contact" op een relatie kunnen bijwerken
   zonder de clients-tabel zelf aan te raken — de vacaturekaart legt
   belpogingen vast en het salesbord leest die stilte-teller.
   (Tjeerd, 6 aug 2026: werken vanuit de vacaturekaart.) */
CRM.bewaarKlantVeld = (naam, wijziging) => bewaarKlant(naam, wijziging);
CRM.magBewerken = a => a && BEWERKBAAR.has(a.soort) && !(a.extra && a.extra.evaluatie);
CRM.bewerkActiviteit = (a, na) => {
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Notitie aanpassen</div>
      <p class="sub" style="margin:6px 0 0">${h(((CRM.ACT_SOORTEN||{})[a.soort]||{}).lbl || a.soort)} · ${h(a.door||'—')} · ${h(CRM.fmtDate(a.op))}</p></div>
    <div class="modal-b">
      <div class="f-row"><textarea id="ab_tekst" rows="6">${h(a.tekst||'')}</textarea></div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="ab_ok">Opslaan</button></div>`, {onOpen(m){
    const veld = m.querySelector('#ab_tekst'); setTimeout(() => veld.focus(), 60);
    m.querySelector('#ab_ok').onclick = async () => {
      const tekst = veld.value.trim();
      if(!tekst) return CRM.toast('Een lege notitie kun je beter verwijderen dan leegmaken — dat kan nu nog niet, dus laat er iets in staan','err');
      const oud = {tekst: a.tekst, extra: a.extra};
      a.tekst = tekst;
      a.extra = Object.assign({}, a.extra, {bewerkt: CRM.me() + ' · ' + CRM.todayISO()});
      if(!CRM.demo){
        const {error} = await CRM.sb.from('crm_activiteiten')
          .update({tekst: a.tekst, extra: a.extra}).eq('id', a.id);
        if(error){ Object.assign(a, oud); return CRM.fout('Aanpassen mislukt', error); }
      }
      CRM.modal.close();
      CRM.toast('Notitie aangepast','ok');
      if(na) na();
    };
  }});
};

function tabActiviteiten(el, k){
  /* Klant-activiteiten + de notities/gespreksverslagen van al haar
     contactpersonen, gemengd op datum — zo blijft het klantbeeld compleet. */
  const conts = (CRM.state.contacten||[]).filter(x => x.klant === k.naam);
  /* Ook wat er op de vacatures van deze klant is vastgelegd — de AM werkt
     vanuit de vacaturekaart, maar het klantbeeld hoort compleet te zijn. */
  const vacs = index().vac.get(k.naam) || LEEG;
  const alle = CRM.activiteitenVoor('klant', k.naam).map(a => ({a, ct:null, vac:null}))
    .concat(conts.flatMap(ct => CRM.activiteitenVoor('contact', ct.id).map(a => ({a, ct, vac:null}))))
    .concat(vacs.flatMap(vc => (index().actVac.get(String(vc.id)) || LEEG).map(a => ({a, ct:null, vac:vc}))))
    .sort((x,y) => new Date(y.a.op) - new Date(x.a.op));
  const items = alle.map(({a, ct, vac}) => {
    const wanneer = (a.extra && a.extra.datum) || a.op;
    return {
      ico: (CRM.ACT_SOORTEN[a.soort]||{}).ico || '•',
      titel: (a.extra && a.extra.verslag ? 'Gespreksverslag' : (CRM.ACT_SOORTEN[a.soort]||{}).lbl || a.soort)
             + (ct ? ' met ' + ct.naam : '') + (vac ? ' · vacature ' + (vac.functie||'') : '')
             + (a.door ? ' · ' + a.door : ''),
      wanneer: CRM.fmtDate(wanneer) + ' · ' + CRM.geleden(wanneer)
             + (a.extra && a.extra.bewerkt ? ' · bewerkt' : ''),
      tekst: (a.extra && a.extra.evaluatie) ? evalSamenvatting(a.extra.evaluatie) : a.tekst
    };
  });
  el.innerHTML = `<div class="stack">
    <div class="card">
      <div class="card-h"><div class="h2">Activiteiten & notities</div><span class="spacer"></span>
        <div class="row tight">${['bel','mail','whatsapp','linkedin','gesprek','bezoek','notitie'].map(s =>
          `<button class="btn ghost sm" data-log="${s}">${h((CRM.ACT_SOORTEN[s]||{}).lbl||s)}</button>`).join('')}</div>
      </div>
      <div class="card-b">
        ${uitkomstenHtml()}
        ${CRM.ui.tijdlijn(items)}</div>
    </div>
    <div class="card">${notitieHtml(k)}</div>
  </div>`;

  el.querySelectorAll('[data-log]').forEach(b => b.onclick = () => logVia(k, b.dataset.log, 'Wat leg je vast? Tip: @collega stuurt diegene een melding.'));
  /* Dezelfde uitkomstknoppen als in het zijbalkblok — in de sales-indeling
     is deze tab het hoofdscherm, dus hier moet vastleggen net zo snel. */
  bindUitkomsten(el, k, () => tabActiviteiten(el, k));
  /* Bewerk-knop per regel, ná de render erin gehangen: de tijdlijn-helper
     van core kent geen knoppen, en de regels staan in dezelfde volgorde
     als `alle` — dus regel i hoort bij activiteit i. */
  const tl = el.querySelector('.card-b .tl');
  if(tl) [...tl.querySelectorAll(':scope > .tl-i')].forEach((node, i) => {
    const a = alle[i] && alle[i].a;
    if(!CRM.magBewerken(a)) return;
    const top = node.querySelector('.tl-top');
    if(top) top.insertAdjacentHTML('beforeend',
      `<button type="button" class="lnk tl-bewerk" data-abewerk="${i}" title="Notitie aanpassen">bewerk</button>`);
  });
  el.querySelectorAll('[data-abewerk]').forEach(b => b.onclick = () =>
    CRM.bewerkActiviteit(alle[+b.dataset.abewerk].a, () => tabActiviteiten(el, k)));
  bindNotitie(el, k);
}

/* ─── Accountnotitie: leesstand of bewerkstand, nooit allebei ─────
   Zonder notitie (niets te bewaren) of net op "Bewerken" gedrukt: een
   textarea met Opslaan/Annuleren. Mét een opgeslagen notitie: platte
   tekst met een Bewerken-knop, zodat duidelijk is dat het vastligt in
   plaats van dat er permanent een open tekstveld staat te wachten. */
function notitieHtml(k){
  if(k.note && !notitieBewerken) return `
    <div class="card-h"><div class="h2">Accountnotitie</div>
      <button class="btn ghost sm" id="n_bewerk">Bewerken</button></div>
    <div class="card-b"><p style="white-space:pre-wrap;margin:0">${h(k.note)}</p></div>`;
  return `
    <div class="card-h"><div class="h2">Accountnotitie</div></div>
    <div class="card-b">
      <div class="f-row" style="margin-bottom:10px"><textarea id="n_note" placeholder="Vaste afspraken, tarieven, voorkeuren, wie beslist…">${h(k.note||'')}</textarea></div>
      <div class="row tight">
        <button class="btn ghost sm" id="n_bewaar">Opslaan</button>
        ${k.note ? '<button class="btn ghost sm" id="n_annuleer">Annuleren</button>' : ''}
      </div>
    </div>`;
}
function bindNotitie(el, k){
  CRM.dictee?.hang(el.querySelector('#n_note'));
  const bewerk = el.querySelector('#n_bewerk');
  if(bewerk) bewerk.onclick = () => { notitieBewerken = true; tabActiviteiten(el, k); };
  const annuleer = el.querySelector('#n_annuleer');
  if(annuleer) annuleer.onclick = () => { notitieBewerken = false; tabActiviteiten(el, k); };
  const bewaar = el.querySelector('#n_bewaar');
  if(bewaar) bewaar.onclick = async () => {
    await bewaarKlant(k.naam, {note: el.querySelector('#n_note').value.trim()});
    notitieBewerken = false;
    tabActiviteiten(el, k);
  };
}

/* Activiteit of notitie vastleggen. @collega in de tekst geeft die
   collega automatisch een melding (CRM.verwerkTags). */
async function logVia(k, soort, hint){
  const lbl = (CRM.ACT_SOORTEN[soort]||{}).lbl || 'Activiteit';
  const tekst = await CRM.vraag(lbl, {multiline:true, hint, knop:'Vastleggen'});
  if(!tekst) return;
  await CRM.logActiviteit('klant', k.naam, soort, tekst);
  CRM.verwerkTags(tekst, 'klant', k.naam);
  if(soort !== 'notitie') await bewaarKlant(k.naam, {laatst_contact: CRM.todayISO()});
  /* Ná bewaarKlant: die meldt "Opgeslagen", dezelfde tekst als bij het
     bewaren van de klantgegevens. Zeg liever wát er is vastgelegd. */
  CRM.toast(`${lbl} vastgelegd bij ${k.naam}`, 'ok');
  CRM.render();
}

/* Taak aanmaken — ALTIJD via het gedeelde taakvenster (collega-toewijzing,
   prioriteit, Outlook en meldingen zitten daar al in). De nieuwe taak
   verschijnt direct in de zijrail. */
function nieuweTaak(k){
  CRM.taakModal({entiteit:'klant', ref:k.naam, refLabel:k.naam}).then(rij => {
    if(rij){ CRM.navBadges(); CRM.render(); }
  });
}

/* ─── Tab: evaluaties ─────────────────────────────────────────── */
function gem(ev){
  const w = EVAL_CRIT.map(c => Number((ev.cijfers||{})[c.k])).filter(n => n > 0);
  return w.length ? w.reduce((a,b)=>a+b,0) / w.length : null;
}
function evalSamenvatting(ev){
  const g = gem(ev);
  return 'Evaluatie samenwerking' + (g ? ' — gemiddeld ' + g.toFixed(1) + ' / 5' : '')
    + (ev.goed  ? '\nWat gaat goed: '  + ev.goed  : '')
    + (ev.beter ? '\nWat kan beter: ' + ev.beter : '');
}
function tabEvaluaties(el, k){
  const evals = CRM.activiteitenVoor('klant', k.naam).filter(a => a.extra && a.extra.evaluatie)
    .map(a => a.extra.evaluatie)
    .sort((a,b) => String(b.datum||'').localeCompare(String(a.datum||'')));
  const alle   = evals.map(gem).filter(n => n != null);
  const totaal = alle.length ? (alle.reduce((a,b)=>a+b,0) / alle.length) : null;

  el.innerHTML = `
    <div class="kl-tabkop"><div class="h2">Evaluaties</div>
      ${totaal!=null?`<span class="chip${totaal>=4?' green':totaal>=3?'':' amber'}">Gemiddeld <span class="num">${totaal.toFixed(1)}</span> / 5</span>`:''}
      <span class="spacer"></span>
      <button class="btn sm" id="ev_nieuw">Evaluatie invullen</button></div>
    ${evals.length ? `
      <div class="card kl-evverloop"><div class="card-b">
        <div class="label">Verloop gemiddelde</div>
        <div class="kl-evrij">${evals.slice().reverse().map(e => {
          const g = gem(e) || 0;
          return `<div class="kl-evtick">
            ${CRM.ui.bar(g/5*100, g>=4?'green':g>=3?'':'amber')}
            <span class="num">${g?g.toFixed(1):'—'}</span>
            <span class="meta num">${h(CRM.fmtDateShort(e.datum))}</span></div>`;
        }).join('')}</div>
      </div></div>
      ${evals.map(e => evalHtml(e)).join('')}`
      : CRM.ui.leeg('Nog geen evaluatie','Beoordeel periodiek hoe de samenwerking loopt — dat maakt het gesprek met deze klant concreet.')}`;
  el.querySelector('#ev_nieuw').onclick = () => evalModal(k);
}

function evalHtml(e){
  const g = gem(e);
  return `<div class="kl-eval">
    <div class="row" style="margin-bottom:10px">
      <b class="num">${h(CRM.fmtDate(e.datum))}</b>
      <span class="meta">door ${h(e.door||'—')}</span>
      <span class="spacer"></span>
      ${g!=null?`<span class="chip${g>=4?' green':g>=3?'':' amber'}"><span class="num">${g.toFixed(1)}</span> / 5</span>`:''}
    </div>
    <div class="kl-evcrit">${EVAL_CRIT.map(c => {
      const w = Number((e.cijfers||{})[c.k]) || 0;
      return `<div class="kl-evc"><span class="sub">${h(c.lbl)}</span>
        ${CRM.ui.bar(w/5*100, w>=4?'green':w>=3?'':'amber')}
        <span class="num">${w||'—'}</span></div>`;
    }).join('')}</div>
    ${e.goed  ? `<div class="kl-evtxt"><span class="label">Wat gaat goed</span><p>${h(e.goed)}</p></div>`  : ''}
    ${e.beter ? `<div class="kl-evtxt"><span class="label">Wat kan beter</span><p>${h(e.beter)}</p></div>` : ''}
  </div>`;
}

function evalModal(k){
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Evaluatie samenwerking</div>
      <p class="sub" style="margin:6px 0 0">${h(k.naam)} — cijfer van 1 (slecht) tot 5 (uitstekend).</p></div>
    <div class="modal-b">
      ${EVAL_CRIT.map(c => `<div class="f-row kl-evinput"><label>${h(c.lbl)}</label>
        <select id="ev_${c.k}">${[5,4,3,2,1].map(n=>`<option value="${n}"${n===4?' selected':''}>${n}</option>`).join('')}</select></div>`).join('')}
      <div class="f-row"><label>Wat gaat goed</label><textarea id="ev_goed" placeholder="Snelle terugkoppeling, korte lijnen…"></textarea></div>
      <div class="f-row"><label>Wat kan beter</label><textarea id="ev_beter" placeholder="Besluitvorming duurt lang…"></textarea></div>
      <div class="f-grid">
        <div class="f-row"><label>Datum</label><input type="date" id="ev_datum" value="${h(CRM.todayISO())}"></div>
        <div class="f-row"><label>Door</label><input type="text" id="ev_door" value="${h(CRM.me())}"></div>
      </div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="ev_ok">Evaluatie opslaan</button></div>`, {onOpen(m){
    m.querySelector('#ev_ok').onclick = async () => {
      const cijfers = {};
      EVAL_CRIT.forEach(c => { cijfers[c.k] = Number(m.querySelector('#ev_'+c.k).value); });
      const ev = {
        datum: m.querySelector('#ev_datum').value || CRM.todayISO(),
        door:  m.querySelector('#ev_door').value.trim() || CRM.me(),
        cijfers,
        goed:  m.querySelector('#ev_goed').value.trim(),
        beter: m.querySelector('#ev_beter').value.trim()
      };
      CRM.modal.close();
      await CRM.logActiviteit('klant', k.naam, 'notitie', evalSamenvatting(ev), {evaluatie:ev});
      CRM.toast('Evaluatie vastgelegd','ok');
      tabActief = 'evaluaties'; CRM.render();
    };
  }});
}

/* ─── Tab: documenten ─────────────────────────────────────────── */
function tabDocumenten(el, k){
  const docs = (CRM.state.documenten||[]).filter(x => x.entiteit === 'klant' && x.ref === k.naam)
    .sort((a,b) => String(b.op||'').localeCompare(String(a.op||'')));
  el.innerHTML = `
    <div class="kl-tabkop"><div class="h2">Documenten</div><span class="spacer"></span>
      <button class="btn sm" id="d_nieuw">Document koppelen</button></div>
    ${docs.length ? `<div class="tblwrap"><table class="tbl"><thead><tr>
        <th>Document</th><th>Soort</th><th>Toegevoegd</th><th>Door</th><th></th></tr></thead><tbody>
        ${docs.map(d => `<tr>
          <!-- Geen <a href> meer: sinds de documentenmap dicht staat bewaren we
               het PAD, niet een url. De ondertekende link ontstaat pas bij de
               klik (CRM.opslag.open), verloopt vanzelf en staat dus nergens in
               de DOM waar hij gekopieerd of gedeeld kan worden. -->
          <td>${d.url ? `<button class="lnk" data-docopen="${h(d.id)}">${h(d.naam)}</button>` : h(d.naam)}</td>
          <td class="sub">${h(d.soort||'—')}</td>
          <td class="sub num">${h(CRM.fmtDate(d.op))}</td>
          <td class="sub">${h(d.door||'—')}</td>
          <td class="n"><button class="btn sub sm" data-dweg="${h(d.id)}">Verwijderen</button></td>
        </tr>`).join('')}</tbody></table></div>`
      : CRM.ui.leeg('Nog geen documenten','Koppel de SWO, offerte of andere afspraken zodat iedereen ze terugvindt.')}
    ${CRM.bestandenUI ? CRM.bestandenUI.blokHtml(k.naam, 'kl_bestanden') : ''}`;

  if(CRM.bestandenUI) CRM.bestandenUI.laad(el, k.naam, 'kl_bestanden');
  el.querySelector('#d_nieuw').onclick = () => docModal(k);
  el.querySelectorAll('[data-docopen]').forEach(b => b.onclick = async () => {
    const rij = (CRM.state.documenten||[]).find(x => String(x.id) === b.dataset.docopen);
    if(!rij) return;
    const oud = b.textContent; b.textContent = 'Even…'; b.disabled = true;
    try{ await CRM.opslag.open(rij.url); }
    finally{ b.textContent = oud; b.disabled = false; }
  });
  el.querySelectorAll('[data-dweg]').forEach(b => b.onclick = async () => {
    if(!await CRM.bevestig('Document loskoppelen?', '', {gevaarlijk:true, knop:'Ja, loskoppelen'})) return;
    await verwijderRij('crm_documenten','documenten', b.dataset.dweg); CRM.render();
  });
}
/* Een bestand uploaden naar de afgeschermde map en als document aan de
   klant koppelen. Eén helper voor het Documenten-venster én de
   overeenkomst-lezer: zelfde pad, zelfde rij, zelfde "Openen"-knop.
   (Tjeerd, 5 aug 2026: "ik moet een document gewoon kunnen toevoegen als
   bestand, nu kan ik alleen een link koppelen.") */
async function uploadKlantDoc(k, file, soort, naam){
  const rij = {id:CRM.uid(), entiteit:'klant', ref:k.naam,
    naam: (naam||'').trim() || file.name, soort: soort || 'Overig',
    url:'', grootte:file.size, door:CRM.me(), op:new Date().toISOString()};
  if(file.size > 25*1024*1024){ CRM.toast('Groter dan 25 MB — dat is geen document meer','err'); return null; }
  if(!CRM.demo){
    const slug = String(k.naam).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'') || 'klant';
    const pad = `klanten/${slug}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g,'_')}`;
    const {error} = await CRM.sb.storage.from(CRM.opslag.map).upload(pad, file, {upsert:true});
    if(error){ CRM.fout('Bestand opslaan mislukt', error); return null; }
    rij.url = pad;
  }
  await bewaarRij('crm_documenten','documenten', rij, false);
  return rij;
}
function docModal(k){
  let gekozen = null;
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Document toevoegen</div></div>
    <div class="modal-b">
      <div class="f-row"><label>Naam</label><input type="text" id="d_naam" placeholder="SWO ${h(k.naam)}"></div>
      <div class="f-row"><label>Soort</label><select id="d_soort">
        ${['SWO','Offerte','Plan van aanpak','Contract','Overig'].map(s=>`<option>${s}</option>`).join('')}</select></div>
      <div class="f-row"><label>Bestand</label>
        <div class="row tight">
          <button type="button" class="btn ghost sm" id="d_kies">Bestand kiezen…</button>
          <span class="meta" id="d_bstat">nog niets gekozen</span>
        </div>
        <input type="file" id="d_file" hidden></div>
      <div class="f-row"><label>Of een link</label><input type="url" id="d_url" placeholder="https://…">
        <span class="hint">Eén van beide is genoeg: een bestand van je computer, of een link (Drive, SharePoint).</span></div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="d_ok">Toevoegen</button></div>`, {onOpen(m){
    const inp = m.querySelector('#d_file');
    m.querySelector('#d_kies').onclick = () => inp.click();
    inp.onchange = () => {
      gekozen = inp.files[0] || null;
      m.querySelector('#d_bstat').textContent = gekozen ? gekozen.name : 'nog niets gekozen';
      const naamVeld = m.querySelector('#d_naam');
      if(gekozen && !naamVeld.value.trim()) naamVeld.value = gekozen.name.replace(/\.[a-z0-9]+$/i,'');
    };
    m.querySelector('#d_ok').onclick = async () => {
      const naam = m.querySelector('#d_naam').value.trim();
      const soort = m.querySelector('#d_soort').value;
      const link = m.querySelector('#d_url').value.trim();
      if(gekozen){
        m.querySelector('#d_ok').disabled = true;
        const rij = await uploadKlantDoc(k, gekozen, soort, naam);
        CRM.modal.close();
        if(rij) CRM.render();
        return;
      }
      if(!naam || !link) return CRM.toast('Kies een bestand, of vul een naam en link in','err');
      const rij = {id:CRM.uid(), entiteit:'klant', ref:k.naam, naam, soort,
        url:link, door:CRM.me(), op:new Date().toISOString()};
      CRM.modal.close();
      await bewaarRij('crm_documenten','documenten', rij, false);
      CRM.render();
    };
  }});
}

/* ═══════════════════════════════════════════════════════════════
   AFSPRAAK INPLANNEN — één venster voor de hele app.
   De klantkaart, het contactpersoon-dossier, een vacature én het
   salesbord roepen hetzelfde venster aan via CRM.klantInplannen(),
   zodat "even inplannen" overal hetzelfde werkt.
   ═══════════════════════════════════════════════════════════════ */
/* Soort afspraak zet slimme standaarden; alles blijft aanpasbaar. */
const AFSPRAAK_SOORTEN = [
  {k:'Kennismaking',   duur:45, teams:false, opLocatie:true},
  {k:'Vervolggesprek', duur:45, teams:false, opLocatie:true},
  {k:'Bedrijfsbezoek', duur:60, teams:false, opLocatie:true},
  {k:'Evaluatie',      duur:45, teams:false, opLocatie:true},
  {k:'Online',         duur:30, teams:true,  opLocatie:false}
];
const DUREN = [15,30,45,60,90];
const plusDagen = (iso, n) => {
  const d = new Date(String(iso||'') + 'T12:00:00');
  if(isNaN(d)) return CRM.todayISO();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv-SE');
};
const geldigMail = s => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(s||'').trim());

/* opts: {contactIds:[id], titel, soort, na()} */
function planModal(klant, opts = {}){
  const k = typeof klant === 'string' ? CRM.klant(klant) : klant;
  if(!k) return CRM.toast('Klant niet gevonden','err');

  const conts = (CRM.state.contacten||[]).filter(x => x.klant === k.naam)
    .sort((a,b) => (b.hoofd?1:0)-(a.hoofd?1:0) || String(a.naam).localeCompare(String(b.naam),'nl'));
  const gekozenIds = new Set((opts.contactIds||[]).map(String));
  const aanStart = ct => !!ct.email && (gekozenIds.size ? gekozenIds.has(String(ct.id)) : !!ct.hoofd);
  const iemandAan = conts.some(aanStart);

  const soortStart = opts.soort || (opts.titel ? '' : 'Kennismaking');
  const soortDef   = AFSPRAAK_SOORTEN.find(s => s.k === soortStart) || null;
  const titelStart = opts.titel || `${soortStart||'Afspraak'} — ${k.naam}`;
  const datumStart = plusDagen(CRM.todayISO(), 1);

  const deelHtml = [
    ...conts.map(ct => `
      <label class="kl-deel${ct.email?'':' uit'}">
        <input type="checkbox" data-ct="${h(String(ct.id))}" value="${h(ct.email||'')}"
          ${aanStart(ct)?'checked':''}${ct.email?'':' disabled'}>
        <span class="kl-deel-wie">
          <b class="trunc">${h(ct.naam)}</b>
          <span class="meta trunc">${h([ct.functie||'', ct.email||'geen e-mailadres'].filter(Boolean).join(' · '))}</span>
        </span>
        ${ct.hoofd?'<span class="chip green">Hoofd</span>':''}
      </label>`),
    k.email ? `
      <label class="kl-deel">
        <input type="checkbox" data-alg="1" value="${h(k.email)}"${iemandAan?'':' checked'}>
        <span class="kl-deel-wie">
          <b class="trunc">${h(k.naam)}</b>
          <span class="meta trunc">algemeen e-mailadres · ${h(k.email)}</span>
        </span>
      </label>` : ''
  ].filter(Boolean).join('');

  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Inplannen</div>
      <p class="sub" style="margin:6px 0 0">${h(k.naam)}</p></div>
    <div class="modal-b">
      <div class="kl-soorten" id="kp_soort">${AFSPRAAK_SOORTEN.map(s =>
        `<button type="button" class="chip btn-like${s.k===soortStart?' on':''}" data-s="${h(s.k)}">${h(s.k)}</button>`).join('')}</div>

      <div class="f-row"><label>Onderwerp</label><input type="text" id="kp_titel" value="${h(titelStart)}"></div>
      <div class="f-grid">
        <div class="f-row"><label>Datum</label><input type="date" id="kp_datum" value="${h(datumStart)}"></div>
        <div class="f-row"><label>Tijd</label><input type="time" id="kp_tijd" value="10:00"></div>
        <div class="f-row"><label>Duur</label><select id="kp_duur">${DUREN.map(n =>
          `<option value="${n}"${n===(soortDef?soortDef.duur:45)?' selected':''}>${n} minuten</option>`).join('')}</select></div>
        <div class="f-row"><label>Locatie</label><input type="text" id="kp_loc"
          value="${h(soortDef && !soortDef.opLocatie ? '' : (k.locatie||''))}"></div>
      </div>
      <label class="check"><input type="checkbox" id="kp_teams"${soortDef&&soortDef.teams?' checked':''}> Teams-videocall</label>

      <div class="f-row" style="margin-top:14px"><label>Wie nodig je uit?</label>
        ${deelHtml ? `<div class="kl-deelnemers">${deelHtml}</div>`
          : '<p class="meta" style="margin:0 0 8px">Nog geen contactpersonen bij deze klant — vul hieronder een adres in.</p>'}
        <input type="text" id="kp_extra" placeholder="naam@bedrijf.nl, collega@bedrijf.nl">
        <span class="hint">Extra e-mailadressen, gescheiden door een komma.</span>
      </div>

      <div class="f-row"><label>Notitie</label>
        <textarea id="kp_body" placeholder="Voor in de uitnodiging…"></textarea></div>

      <label class="check"><input type="checkbox" id="kp_opvolg"> Zet ook een opvolgtaak</label>
      <div class="f-row kl-opvolg" id="kp_opvolgrij" hidden style="margin-top:8px">
        <label>Nabellen op</label>
        <input type="date" id="kp_opvolgdatum" value="${h(plusDagen(datumStart, 7))}" style="max-width:180px">
      </div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="kp_ok">Inplannen</button></div>`, {onOpen(m){

    const $ = s => m.querySelector(s);
    const titelEl = $('#kp_titel'), datumEl = $('#kp_datum'), duurEl = $('#kp_duur');
    const locEl = $('#kp_loc'), teamsEl = $('#kp_teams');
    const opvolgEl = $('#kp_opvolg'), opvolgRij = $('#kp_opvolgrij'), opvolgDatum = $('#kp_opvolgdatum');
    let opvolgAangeraakt = false;

    /* Soort kiezen: onderwerp voorvullen + duur, locatie en Teams zetten. */
    m.querySelectorAll('#kp_soort [data-s]').forEach(b => b.onclick = () => {
      const s = AFSPRAAK_SOORTEN.find(x => x.k === b.dataset.s); if(!s) return;
      m.querySelectorAll('#kp_soort [data-s]').forEach(x => x.classList.toggle('on', x === b));
      titelEl.value = `${s.k} — ${k.naam}`;
      duurEl.value  = String(s.duur);
      teamsEl.checked = s.teams;
      locEl.value = s.opLocatie ? (k.locatie||'') : '';
    });

    datumEl.onchange = () => { if(!opvolgAangeraakt) opvolgDatum.value = plusDagen(datumEl.value, 7); };
    opvolgDatum.onchange = () => { opvolgAangeraakt = true; };
    opvolgEl.onchange = () => { opvolgRij.hidden = !opvolgEl.checked; };

    $('#kp_ok').onclick = async () => {
      const gekozen = [...m.querySelectorAll('.kl-deel input:checked')];
      const uitContacten = gekozen.filter(c => c.dataset.ct)
        .map(c => conts.find(x => String(x.id) === c.dataset.ct)).filter(Boolean);
      const extra = $('#kp_extra').value.split(/[,;]/).map(s => s.trim()).filter(geldigMail);
      const d = {
        titel: titelEl.value.trim(),
        datum: datumEl.value, tijd: $('#kp_tijd').value || '10:00',
        duurMin: Number(duurEl.value) || 45,
        locatie: locEl.value.trim(),
        teams: teamsEl.checked,
        body: $('#kp_body').value.trim(),
        deelnemers: [...new Set(gekozen.map(c => c.value).filter(Boolean).concat(extra))]
      };
      if(!d.titel) return CRM.toast('Vul een onderwerp in','err');
      if(!d.datum) return CRM.toast('Kies een datum','err');
      const opvolg = opvolgEl.checked ? (opvolgDatum.value || plusDagen(d.datum, 7)) : null;
      CRM.modal.close();

      try{
        const r = await CRM.outlook.maakAfspraak(d);
        CRM.toast(r.via === 'graph' ? 'In je agenda gezet' : 'Outlook geopend — klik daar op Opslaan','ok');

        const wie = uitContacten.map(c => c.naam).join(', ');
        const regel = `Afspraak ingepland: ${d.titel} op ${CRM.fmtDate(d.datum)} ${d.tijd}`
          + (wie ? ` — met ${wie}` : '') + (d.locatie ? ` (${d.locatie})` : d.teams ? ' (Teams)' : '');
        await CRM.logActiviteit('klant', k.naam, 'gesprek', regel, {afspraak:{datum:d.datum, tijd:d.tijd, titel:d.titel}});
        /* Ook in het dossier van iedereen die je uitnodigt. */
        for(const ct of uitContacten)
          await CRM.logActiviteit('contact', String(ct.id), 'gesprek', regel, {afspraak:{datum:d.datum, tijd:d.tijd, titel:d.titel}});
        if(r.online) await CRM.logActiviteit('klant', k.naam, 'notitie', 'Teams-link: ' + r.online);

        /* Laatste contact alleen bijwerken als de afspraak niet in de
           toekomst ligt — anders lijkt een klant "vers" terwijl je hem
           nog moet spreken. */
        if(d.datum <= CRM.todayISO()) await bewaarKlant(k.naam, {laatst_contact: d.datum});

        if(opvolg) await opvolgtaak(k, d, opvolg);
        verversAfspraken(k);
        CRM.render();
        if(typeof opts.na === 'function') opts.na();
      }catch(e){ CRM.fout('Inplannen mislukt', e); }
    };
  }});
}

/* Opvolgtaak zonder extra venster: dezelfde rij als CRM.taakModal maakt. */
async function opvolgtaak(k, d, datum){
  const rij = {
    id: CRM.uid(), tekst: 'Nabellen na ' + d.titel, datum, klaar: false,
    entiteit: 'klant', ref: k.naam, voor: CRM.me(), door: CRM.me(),
    prioriteit: '', created_at: new Date().toISOString()
  };
  CRM.state.taken.push(rij);
  if(!CRM.demo){
    const {error} = await CRM.sb.from('crm_taken').insert(rij);
    if(error){ CRM.fout('Opvolgtaak opslaan mislukt', error); return; }
  }
  if(CRM.outlook?.verbonden?.())
    CRM.outlook.maakTaak({titel: rij.tekst, datum, notities: k.naam}).catch(()=>{});
  CRM.navBadges?.();
  CRM.toast('Opvolgtaak gezet voor ' + CRM.fmtDate(datum), 'ok');
}

/* Voor sales.js en andere modules: hetzelfde venster, geen tweede modal. */
CRM.klantInplannen = (klant, opts) => planModal(klant, opts || {});
/* De uitkomstknoppen (gebeld, geen gehoor, voicemail, WhatsApp, gemaild,
   notitie, taak) worden ook op de contactpersoonkaart gebruikt. Eén bron,
   dus wat we hier veranderen geldt daar meteen ook. */
CRM.uitkomsten = {html: uitkomstenHtml, bind: bindUitkomsten};

/* ─── Klantgegevens bewerken ──────────────────────────────────── */
/* De vestigingskolommen (adres/postcode/plaats/kvk) komen pas in de database
   nadat supabase/schema.sql opnieuw is gedraaid. Zolang ze er niet zijn,
   mogen we ze ook niet meesturen bij het opslaan — dan faalt de hele update
   en kan er niets meer aan een klant gewijzigd worden. `select *` levert de
   kolom als sleutel op zodra hij bestaat, dus daar kunnen we op afgaan. */
const heeftVestigingVelden = () => {
  const rij = (CRM.state.clients || []).find(Boolean);
  return !!rij && 'adres' in rij;
};

/* CAO-keuzelijst, voorkeur (productie/logistiek/industrie) gescheiden van
   de rest — een select i.p.v. vrije tekst, want een tikfout in een
   CAO-naam laat CRM.kostprijsfactor stil "" teruggeven en niemand ziet
   dat de kostprijs dan nergens op gebaseerd is. */
function caoOptiesHtml(gekozen){
  const optie = n => `<option value="${h(n)}"${n===gekozen?' selected':''}>${h(n)}</option>`;
  const voorkeur = CRM.CAO_PRIORITEIT;
  const overig = CRM.caoAlleNamenGesorteerd().filter(n => !voorkeur.includes(n));
  return `<option value=""${gekozen?'':' selected'}>— kies CAO —</option>
    <optgroup label="Productie · logistiek · industrie">${voorkeur.map(optie).join('')}</optgroup>
    <optgroup label="Overige CAO's">${overig.map(optie).join('')}</optgroup>`;
}

function klantModal(k){
  const vest = heeftVestigingVelden();
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Klantgegevens</div></div>
    <div class="modal-b">
      <div class="f-row" style="margin-bottom:12px"><label>Naam</label>
        <input type="text" id="g_naam" value="${h(k.naam||'')}">
        <div class="hint">Hernoemen neemt álles mee: kandidaten, vacatures, contactpersonen, taken en de geschiedenis.</div></div>
      <div class="f-grid">
        <div class="f-row"><label>Fase</label><select id="g_fase">
          <option value=""${!k.fase?' selected':''}>Zonder fase</option>
          ${CRM.SALES_FASES.map(f=>`<option value="${h(f.k)}"${k.fase===f.k?' selected':''}>${h(f.k)}</option>`).join('')}</select></div>
        <div class="f-row"><label>Eigenaar (AM)</label><input type="text" id="g_eig" value="${h(k.eigenaar||'')}"></div>
        <div class="f-row"><label>Branche</label><input type="text" id="g_br" value="${h(k.branche||'')}"></div>
        <div class="f-row"><label>CAO</label>
          <select id="g_cao">${caoOptiesHtml(k.cao||'')}</select>
          <div class="hint" id="g_cao_hint" hidden>Voorstel op basis van de branche — controleer en pas aan indien nodig.</div>
        </div>
        <div class="f-row"><label>Locatie</label><input type="text" id="g_loc" value="${h(k.locatie||'')}"></div>
        <div class="f-row"><label>Telefoon</label><input type="tel" id="g_tel" value="${h(k.telefoon||'')}"></div>
        <div class="f-row"><label>E-mail</label><input type="email" id="g_mail" value="${h(k.email||'')}"></div>
        <div class="f-row"><label>Website</label><input type="url" id="g_web" value="${h(k.website||'')}"></div>
        <div class="f-row"><label>Laatste contact</label><input type="date" id="g_lc" value="${h(k.laatst_contact||'')}"></div>
      </div>
      <!-- Vestigingsgegevens: staan op de partijkaart van elke samenwerkings-
           overeenkomst. Eén keer hier invullen scheelt ze per contract
           opnieuw intypen. -->
      ${vest ? `
      <div class="label" style="margin-top:18px">Vestigingsgegevens</div>
      <p class="sub" style="margin:2px 0 10px">Worden overgenomen in de samenwerkingsovereenkomst.</p>
      <div class="f-grid">
        <div class="f-row"><label>Adres</label><input type="text" id="g_adres" value="${h(k.adres||'')}" placeholder="Straat en huisnummer"></div>
        <div class="f-row"><label>Postcode</label><input type="text" id="g_pc" value="${h(k.postcode||'')}" placeholder="1234 AB"></div>
        <div class="f-row"><label>Plaats</label><input type="text" id="g_pl" value="${h(k.plaats||'')}"></div>
        <div class="f-row"><label>KvK-nummer</label><input type="text" id="g_kvk" value="${h(k.kvk||'')}" inputmode="numeric"></div>
      </div>` : ''}
    </div>
    <div class="modal-f">
      <button class="btn ghost" id="g_opruim" style="color:var(--red)" title="Duplicaat samenvoegen of een lege kaart verwijderen">Verwijderen…</button>
      <span class="spacer"></span>
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="g_ok">Opslaan</button></div>`, {onOpen(m){
    m.querySelector('#g_opruim').onclick = () => { CRM.modal.close(); klantOpruimen(k); };
    /* Postcode automatisch opzoeken zodra adres + plaats bekend zijn
       (Tjeerd, 5 aug 2026: "dit invoeren kost allemaal teveel tijd").
       PDOK Locatieserver: de officiële adressenbron van de overheid,
       gratis en zonder sleutel. Alleen invullen zolang het veld leeg is
       of eerder automatisch gevuld — wat de AM zelf typt blijft staan.
       Een mislukte lookup is stil: het formulier mag er nooit last van
       hebben. */
    /* Een volledig adres plakken — "Wasbeekerlaan 6 2171 AE Sassenheim" —
       verdeelt zichzelf over straat, postcode en plaats (naam: Tjeerd,
       7 aug 2026). Alleen als er iets uit te halen valt; wat je zelf al
       had ingevuld blijft staan. */
    /* Ook het Locatie-veld: staat daar een volledig adres in (bijvoorbeeld
       uit een eerder aangemaakte relatie), dan valt het bij het verlaten
       van het veld vanzelf op zijn plek. */
    { const locEl = m.querySelector('#g_loc');
      if(locEl) locEl.addEventListener('blur', () => {
        const d = CRM.adresSplits(locEl.value);
        if(!d.postcode && !(d.adres && d.plaats)) return;
        locEl.value = d.plaats || locEl.value;
        const zet = (sel, val, forceer) => { const el = m.querySelector(sel);
          if(el && val && (forceer || !el.value.trim())) el.value = val; };
        zet('#g_adres', d.adres); zet('#g_pc', d.postcode); zet('#g_pl', d.plaats);
      });
    }
    /* CAO-suggestie: alleen als het veld nog leeg is (nooit een handmatige
       keuze overschrijven) en alleen als voorstel in het invoerveld — de
       AM ziet 'm staan en bevestigt door op te slaan, of typt iets anders.
       Tjeerd, 11 aug 2026: "voorstel + handmatige bevestiging". */
    { const brEl = m.querySelector('#g_br'), caoEl = m.querySelector('#g_cao'), hintEl = m.querySelector('#g_cao_hint');
      const suggereer = () => {
        if(!brEl || !caoEl || caoEl.value || caoEl.dataset.aangepast) return;
        const voorstel = CRM.caoSuggestieVoorBranche(brEl.value);
        if(voorstel){ caoEl.value = voorstel; if(hintEl) hintEl.hidden = false; }
      };
      if(caoEl) caoEl.addEventListener('change', () => { caoEl.dataset.aangepast = '1'; if(hintEl) hintEl.hidden = true; });
      if(brEl){ brEl.addEventListener('blur', suggereer); suggereer(); }
    }
    { const adresVeld = m.querySelector('#g_adres');
      if(adresVeld) adresVeld.addEventListener('blur', () => {
        const d = CRM.adresSplits(adresVeld.value);
        if(!d.postcode && !d.plaats) return;
        if(d.adres) adresVeld.value = d.adres;
        const zet = (sel, val) => { const el = m.querySelector(sel);
          if(el && val && !el.value.trim()) el.value = val; };
        zet('#g_pc', d.postcode); zet('#g_pl', d.plaats); zet('#g_loc', d.plaats);
      });
    }
    const pcVeld = m.querySelector('#g_pc');
    if(pcVeld){
      let autoPc = false;
      /* PDOK's /free zoekt fuzzy: bestaat de straat niet in de opgegeven
         plaats, dan komt er gewoon de beste treffer ELDERS in Nederland
         terug in plaats van niets. Geverifieerd met "Raadhuisstraat 1,
         Bodegraven" (bestaat niet): dat gaf zonder controle stilletjes
         de postcode van Beilen terug. Daarom hieronder de woonplaats van
         de treffer vergelijken met wat er is opgegeven, en bij een
         mismatch niets overnemen (Tjeerd, 14 aug 2026). */
      const normPlaats = s => String(s||'').toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const zoekPc = CRM.debounce(async () => {
        const adres = (m.querySelector('#g_adres')?.value || '').trim();
        const plaats = ((m.querySelector('#g_pl')?.value || m.querySelector('#g_loc')?.value) || '').trim();
        if(!adres || !/\d/.test(adres) || !plaats) return;
        if(pcVeld.value.trim() && !autoPc) return;
        try{
          const r = await fetch('https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?rows=1&fq=type:adres&q='
            + encodeURIComponent(adres + ' ' + plaats));
          const d = await r.json();
          const doc = d && d.response && d.response.docs && d.response.docs[0];
          const gevonden = normPlaats(doc && doc.woonplaatsnaam), gezocht = normPlaats(plaats);
          if(doc && doc.postcode
             && (gevonden === gezocht || gevonden.includes(gezocht) || gezocht.includes(gevonden))){
            pcVeld.value = String(doc.postcode).replace(/^(\d{4})\s*([A-Za-z]{2})$/, '$1 $2').toUpperCase();
            autoPc = true;
            /* Plaats én Locatie netjes meeschrijven als ze nog leeg
               waren — de kaart toont Locatie, dus die moet net zo goed
               mee (Tjeerd, 5 aug 2026: "locatie ook?"). */
            const pl = m.querySelector('#g_pl');
            if(pl && !pl.value.trim() && doc.woonplaatsnaam) pl.value = doc.woonplaatsnaam;
            const loc = m.querySelector('#g_loc');
            if(loc && !loc.value.trim() && doc.woonplaatsnaam) loc.value = doc.woonplaatsnaam;
          }
        }catch(e){ /* stil */ }
      }, 600);
      ['#g_adres','#g_pl','#g_loc'].forEach(s => {
        const el = m.querySelector(s);
        if(el) el.addEventListener('input', zoekPc);
      });
    }
    m.querySelector('#g_ok').onclick = async () => {
      const oudeFase = k.fase || '';
      const nieuweFase = m.querySelector('#g_fase').value;
      const w = {
        fase:nieuweFase, eigenaar:m.querySelector('#g_eig').value.trim(),
        branche:m.querySelector('#g_br').value.trim(), locatie:m.querySelector('#g_loc').value.trim(),
        telefoon:m.querySelector('#g_tel').value.trim(), email:m.querySelector('#g_mail').value.trim(),
        website:m.querySelector('#g_web').value.trim(), laatst_contact:m.querySelector('#g_lc').value || null
      };
      if(vest) Object.assign(w, {
        adres:m.querySelector('#g_adres').value.trim(), postcode:m.querySelector('#g_pc').value.trim(),
        plaats:m.querySelector('#g_pl').value.trim(), kvk:m.querySelector('#g_kvk').value.trim()
      });
      /* Fase wisselen hier moet hetzelfde doen als op het bord en in de
         zijrail: de teller "dagen in fase" opnieuw laten lopen en de wissel
         vastleggen. Anders klopt de doorlooptijd niet meer en staat er
         nergens wie de fase heeft veranderd. */
      const faseGewisseld = nieuweFase !== oudeFase;
      if(faseGewisseld) w.fase_sinds = CRM.todayISO();
      /* Team los opslaan: de kolom kan ontbreken zolang de aanvulling-SQL
         niet gedraaid is — dan mag de rest van de wijziging niet sneuvelen. */
      const nieuweNaam = m.querySelector('#g_naam').value.trim();
      const nieuweCao = m.querySelector('#g_cao').value.trim();
      CRM.modal.close();
      /* Getekend = nieuwe klant: eerst op wiens naam (Tjeerd, 9 nov 2026).
         Annuleren laat de fase staan, de rest van de wijziging gaat door. */
      let feest = null;
      if(faseGewisseld && CRM.SALES_KLANT.includes(nieuweFase) && !CRM.SALES_KLANT.includes(oudeFase) && CRM.feest?.kiesAM){
        const am = await CRM.feest.kiesAM(k.naam, w.eigenaar || k.eigenaar || '');
        if(am === null){ w.fase = oudeFase; delete w.fase_sinds; }
        else { if(am) w.eigenaar = am; feest = am || w.eigenaar || ''; }
      }
      const faseEcht = w.fase !== oudeFase;
      /* Eerst de gewone velden onder de huidige naam, dán pas hernoemen —
         andersom zoekt bewaarKlant een rij die net van naam veranderd is. */
      const gelukt = await bewaarKlant(k.naam, w);
      if(gelukt && feest != null) CRM.feest.klantGetekend({klant:k.naam, am:feest});
      if(nieuweCao !== (k.cao||'')) await bewaarCao(k, nieuweCao);
      if(faseEcht && gelukt)
        CRM.logActiviteit('klant', k.naam, 'fase', `Fase gewijzigd: ${oudeFase||'—'} → ${nieuweFase||'—'}`);
      if(nieuweNaam && nieuweNaam !== k.naam){
        const ok = await CRM.bevestig(`"${k.naam}" hernoemen naar "${nieuweNaam}"? Alle koppelingen — kandidaten, vacatures, contactpersonen, taken en geschiedenis — verhuizen mee.`);
        if(ok && await hernoemKlant(k, nieuweNaam)){
          klantOpen = k.naam;
          CRM.ga('klanten', {id: k.naam});
          return;
        }
      }
      CRM.render();
    };
  }});
}

/* ─── Nieuwe relatie ──────────────────────────────────────────────
   Vanuit Relaties én vanuit Sales (naam: Tjeerd, 7 aug 2026). Bewust een
   kort venster: naam is het enige dat echt moet, de rest vul je op de
   kaart aan zodra je hem opent. Een relatie zonder fase belandt in Lead
   op het salesbord — dat is waar een nieuwe naam thuishoort. */
async function nieuweRelatie(){
  const teamNamen = (CRM.teamNamen ? CRM.teamNamen() : []).filter(Boolean);
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Nieuwe relatie</div>
      <p class="sub" style="margin:6px 0 0">De rest van de gegevens vul je aan op de kaart.</p></div>
    <div class="modal-b">
      <div class="f-row"><label for="nr_naam">Bedrijfsnaam</label>
        <input type="text" id="nr_naam" placeholder="Bijv. Van Vliet Zoetwaren" autocomplete="off"></div>
      <div class="f-grid">
        <div class="f-row"><label for="nr_fase">Fase</label><select id="nr_fase">
          ${CRM.SALES_FASES.map((f,i)=>`<option value="${h(f.k)}"${i===0?' selected':''}>${h(f.k)}</option>`).join('')}
        </select></div>
        <div class="f-row"><label for="nr_eig">Accountmanager</label><select id="nr_eig">
          ${teamNamen.map(n=>`<option${n===CRM.me()?' selected':''}>${h(n)}</option>`).join('')}
        </select></div>
        <div class="f-row"><label for="nr_loc">Adres of plaats</label>
          <input type="text" id="nr_loc" placeholder="Malledijk 18, 3208 LA Spijkenisse">
          <div class="hint" id="nr_loch">Plak gerust het hele adres — straat, postcode en plaats worden vanzelf gescheiden.</div></div>
        <div class="f-row"><label for="nr_br">Branche</label><input type="text" id="nr_br"></div>
      </div>
      <div class="err" id="nr_err"></div>
    </div>
    <div class="modal-f"><button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="nr_ok">Relatie aanmaken</button></div>`, {onOpen(m){
      const naamEl = m.querySelector('#nr_naam');
      setTimeout(() => naamEl.focus(), 60);
      /* Terugkoppeling terwijl je typt: je ziet wat het systeem eruit haalt
         voordat je op aanmaken drukt. */
      { const locEl = m.querySelector('#nr_loc'), hint = m.querySelector('#nr_loch');
        locEl.oninput = () => {
          const d = CRM.adresSplits(locEl.value);
          hint.textContent = (d.postcode || (d.adres && d.plaats))
            ? `Wordt: ${[d.adres, d.postcode, d.plaats].filter(Boolean).join(' · ')}`
            : 'Plak gerust het hele adres — straat, postcode en plaats worden vanzelf gescheiden.';
        };
      }
      const maak = async () => {
        const naam = naamEl.value.trim();
        const err = m.querySelector('#nr_err');
        if(!naam){ err.textContent = 'Vul een bedrijfsnaam in.'; naamEl.focus(); return; }
        /* Dubbele namen zijn hier fataal: de hele app koppelt kandidaten,
           vacatures en contactpersonen op de klantnaam. */
        if((CRM.state.clients||[]).some(c => String(c.naam||'').trim().toLowerCase() === naam.toLowerCase())){
          err.textContent = 'Die relatie bestaat al.'; naamEl.focus(); return;
        }
        /* Eén regel adres uit elkaar halen, zodat "Malledijk 18, 3208 LA
           Spijkenisse" niet als plaatsnaam blijft staan (naam: Tjeerd,
           7 aug 2026). Locatie houdt alleen de plaats over; straat en
           postcode krijgen hun eigen veld. */
        const d = CRM.adresSplits(m.querySelector('#nr_loc').value);
        const rij = {
          naam, fase: m.querySelector('#nr_fase').value,
          eigenaar: m.querySelector('#nr_eig').value || CRM.me(),
          locatie: d.plaats || d.adres || '',
          branche: m.querySelector('#nr_br').value.trim(),
          fase_sinds: CRM.todayISO(), laatst_contact: null
        };
        /* Straat en postcode meesturen zonder eerst te raden of de kolommen
           bestaan: bij een schemafout proberen we het opnieuw zónder. Dat is
           betrouwbaarder dan de heuristiek "heeft de eerste rij dit veld",
           want een net toegevoegde rij heeft die velden nog niet. */
        if(d.adres)    rij.adres = d.adres;
        if(d.postcode) rij.postcode = d.postcode;
        if(d.plaats)   rij.plaats = d.plaats;
        (CRM.state.clients || (CRM.state.clients = [])).unshift(rij);
        if(!CRM.demo){
          let {error} = await CRM.sb.from('clients').insert(rij);
          if(error && /adres|postcode|plaats|schema cache/i.test(error.message||'')){
            const zonder = Object.assign({}, rij);
            delete zonder.adres; delete zonder.postcode; delete zonder.plaats;
            ({error} = await CRM.sb.from('clients').insert(zonder));
            if(!error) CRM.toast('Relatie aangemaakt — straat en postcode nog niet bewaard, draai supabase/schema.sql','err');
          }
          if(error){
            CRM.state.clients = CRM.state.clients.filter(c => c !== rij);
            return CRM.fout('Aanmaken mislukt', error);
          }
        }
        CRM.logActiviteit('klant', naam, 'systeem', 'Relatie aangemaakt');
        CRM.toast('Relatie aangemaakt','ok');
        /* Het venster NIET zelf sluiten: modal.close() zet een stap terug in
           de geschiedenis en die landde ná onze navigatie, zodat je op het
           overzicht bleef staan. CRM.ga sluit openstaande panelen zelf, op
           de manier die met de geschiedenis klopt. */
        klantOpen = naam;
        CRM.ga('klanten', {id: naam});
      };
      m.querySelector('#nr_ok').onclick = maak;
      naamEl.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); maak(); } };
    }});
}
CRM.nieuweRelatie = nieuweRelatie;

/* ─── Vacature toevoegen / bewerken ───────────────────────────── */
/* k mag null zijn: dan vraagt het venster zelf om de klant. Zo kun je ook
   vanaf het scherm Vacatures een nieuwe opdracht aanmaken, en niet alleen
   vanaf de kaart van één klant. (Tjeerd, 3 aug 2026.) */
function vacatureSnel(k){
  const kiesKlant = !k;
  const klanten = (CRM.state.clients||[]).map(x=>x.naam).filter(Boolean).sort((a,b)=>a.localeCompare(b,'nl'));
  if(kiesKlant && !klanten.length) return CRM.toast('Maak eerst een klant aan bij Relaties','err');
  k = k || CRM.klant(klanten[0]) || {naam:klanten[0], locatie:'', eigenaar:CRM.me()};
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Nieuwe vacature</div>
      <p class="sub" style="margin:6px 0 0">Alleen het begin — daarna sta je op de vacaturekaart en vul je daar alles in.</p></div>
    <div class="modal-b">
      ${kiesKlant ? `<div class="f-row"><label for="vs_klant">Klant</label>
        <select id="vs_klant">${klanten.map(x =>
          `<option${x===k.naam?' selected':''}>${h(x)}</option>`).join('')}</select></div>` : `<p class="sub" style="margin:0 0 10px"><b>${h(k.naam)}</b></p>`}
      <div class="f-grid">
        <div class="f-row"><label>Functie</label><input type="text" id="vs_functie" placeholder="Bijv. CNC Draaier"></div>
        <div class="f-row"><label>Aantal posities</label><input type="number" id="vs_aantal" min="1" value="1"></div>
      </div>
      <div class="note err" id="vs_err" style="display:none"></div>
    </div>
    <div class="modal-f">
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="vs_ok">Aanmaken — kaart invullen →</button>
    </div>`, {onOpen(m){
    setTimeout(()=>m.querySelector('#vs_functie').focus(), 60);
    m.querySelector('#vs_ok').onclick = async () => {
      const functie = m.querySelector('#vs_functie').value.trim();
      if(!functie){ const e=m.querySelector('#vs_err'); e.style.display=''; e.textContent='Vul de functie in.'; return; }
      const kSel = m.querySelector('#vs_klant');
      if(kSel && kSel.value){ k = CRM.klant(kSel.value) || {naam:kSel.value}; }
      const rij = {klant:k.naam, functie, locatie:k.locatie||'', aantal:Number(m.querySelector('#vs_aantal').value)||1,
        status:'Open', type:'W&S', eigenaar:k.eigenaar||CRM.me(), aangemaakt:CRM.todayISO(),
        sal_min:null, sal_max:null, omschrijving:''};
      /* In productie genereert de database het uuid; in demo maken we er zelf
         een, anders is de kaart niet te openen. */
      if(CRM.demo) rij.id = k.naam + '::' + functie;
      CRM.modal.close();
      await bewaarRij('vacatures','vacs', rij, false);
      await CRM.logActiviteit('klant', k.naam, 'systeem', 'Vacature ' + functie + ' aangemaakt');
      await meldNieuweVacature(k, rij);
      /* Meteen naar de kaart — daar gebeurt het invullen. */
      if(rij.id) CRM.ga('hot', {id:String(rij.id)});
      else CRM.render();
    };
  }});
}

function vacatureModal(k, v, opts){
  /* NIEUW aanmaken is sinds 4 aug 2026 een klein venster: klant + functie,
     en dan stá je op de vacaturekaart en vul je dáár alles in — de kaart is
     inline bewerkbaar. (Tjeerd: "ik wil dat het de kaart meteen aanmaakt en
     dat je de vacaturekaart meteen kan invullen.") Het grote formulier
     hieronder blijft bestaan voor Bewerken vanaf de klantkaart. */
  if(!v) return vacatureSnel(k, opts);
  const extra = heeftVacInfoVelden();
  const kaart = heeftVacKaartVelden();
  const kiesKlant = !k;
  const klanten = (CRM.state.clients||[]).map(x=>x.naam).filter(Boolean).sort((a,b)=>a.localeCompare(b,'nl'));
  if(kiesKlant && !klanten.length) return CRM.toast('Maak eerst een klant aan bij Relaties','err');
  k = k || CRM.klant(klanten[0]) || {naam:klanten[0], locatie:'', eigenaar:CRM.me()};
  const n = v || {id:'', klant:k.naam, functie:'', locatie:k.locatie||'', aantal:1,
    sal_min:null, sal_max:null, type:'W&S', status:'Open', eigenaar:k.eigenaar||CRM.me(),
    aangemaakt:CRM.todayISO(), omschrijving:''};
  const kies = (lijst, nu) => '<option value=""></option>' +
    lijst.map(s => `<option${nu===s?' selected':''}>${h(s)}</option>`).join('');
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">${v?'Vacature bewerken':'Nieuwe vacature'}</div>
      ${kiesKlant ? '' : `<p class="sub" style="margin:6px 0 0">${h(k.naam)}</p>`}</div>
    <div class="modal-b">
      ${kiesKlant ? `<div class="f-row"><label for="v_klant">Klant</label>
        <select id="v_klant">${klanten.map(x =>
          `<option${x===k.naam?' selected':''}>${h(x)}</option>`).join('')}</select>
        <div class="hint">De locatie en de accountmanager komen uit de klantkaart zodra je kiest.</div></div>` : ''}
      <div class="f-grid">
        <div class="f-row"><label>Functie</label><input type="text" id="v_functie" value="${h(n.functie)}"></div>
        <div class="f-row"><label>Locatie</label><input type="text" id="v_loc" value="${h(n.locatie)}"></div>
        <div class="f-row"><label>Aantal posities</label><input type="number" id="v_aantal" min="1" value="${Number(n.aantal)||1}"></div>
        <div class="f-row"><label>Status</label><select id="v_status">
          ${VAC_STATUS.map(s=>`<option${(n.status||'Open')===s?' selected':''}>${s}</option>`).join('')}</select></div>
        <div class="f-row"><label>Type</label><select id="v_type">
          ${['W&S','Flex'].concat((n.type||'')==='Detachering'?['Detachering']:[]).map(s=>`<option${(n.type||'W&S')===s?' selected':''}>${s}</option>`).join('')}</select></div>
        <div class="f-row"><label>Open sinds</label><input type="date" id="v_sinds" value="${h(String(n.aangemaakt||'').slice(0,10))}"></div>
        <div class="f-row"><label>Maandloon vanaf</label><input type="number" id="v_smin" value="${n.sal_min==null?'':n.sal_min}"></div>
        <div class="f-row"><label>Maandloon tot</label><input type="number" id="v_smax" value="${n.sal_max==null?'':n.sal_max}"></div>
        ${kaart ? `
        <div class="f-row"><label>Uurloon vanaf</label><input type="number" step="0.01" id="v_umin" value="${n.uurloon_min==null?'':n.uurloon_min}"></div>
        <div class="f-row"><label>Uurloon tot</label><input type="number" step="0.01" id="v_umax" value="${n.uurloon_max==null?'':n.uurloon_max}"></div>
        <div class="f-row"><label>Uren per week</label><input type="text" id="v_uren" value="${h(n.uren||'')}" placeholder="40"></div>
        <div class="f-row"><label>Vakantiegeld %</label><input type="number" step="0.1" id="v_vt" value="${n.vt_pct==null?'':n.vt_pct}" placeholder="8"></div>
        <div class="f-row"><label>Ploegentoeslag %</label><input type="number" step="0.1" id="v_toesl" value="${n.toeslag_pct==null?'':n.toeslag_pct}"></div>
        <div class="f-row"><label>13e mnd / eju %</label><input type="number" step="0.1" id="v_eju" value="${n.eju_pct==null?'':n.eju_pct}"></div>
        <div class="f-row"><label>Reiskosten</label><input type="text" id="v_reis" value="${h(n.reiskosten||'')}" placeholder="€0,23 / km"></div>` : ''}
      </div>
      <div class="f-row"><label>Omschrijving</label>
        <textarea id="v_oms" placeholder="Wat je collega's over deze opdracht moeten weten.">${h(n.omschrijving||'')}</textarea>
        ${extra ? '<span class="hint">Werktijden, certificaten en vervoer horen hieronder — dan komen ze bij de marketeer terecht.</span>' : ''}</div>
      ${extra ? `
      <details class="vacinfo" id="v_info"${opts && opts.infoOpen ? ' open':''}>
        <summary>
          <div style="min-width:0;flex:1">
            <b>Informatie voor de vacaturetekst</b>
            <div class="meta" id="v_infomist"></div>
          </div>
          <span class="chip" id="v_infotel"></span>
        </summary>
        <div class="vacinfo-b">
          <div class="f-grid">
            <div class="f-row"><label>Werktijden</label>
              <input type="text" id="v_tijden" value="${h(n.werktijden||'')}" placeholder="06:00–14:30, ma t/m vr"></div>
            <div class="f-row"><label>Ploegendienst</label>
              <select id="v_ploeg">${kies(CRM.PLOEGEN||[], n.ploegendienst||'')}</select></div>
            <div class="f-row"><label>Contractvorm</label>
              <select id="v_contract">${kies(VAC_CONTRACT, n.contractvorm||'')}</select></div>
            <div class="f-row"><label>Bereikbaarheid</label>
              <select id="v_bereik">${kies(VAC_BEREIK, n.bereikbaarheid||'')}</select></div>
          </div>
          <div class="f-row"><label>Ervaring en certificaten</label>
            <input type="text" id="v_eisen" value="${h(n.eisen||'')}" placeholder="Heftruckcertificaat, VCA, ervaring in de voedingsindustrie">
            <span class="hint">Staat er niets? Zet dan "geen ervaring nodig" — dat is ook informatie.</span></div>
          <div class="f-row"><label>Wat voor bedrijf is het</label>
            <textarea id="v_bedrijf" rows="2" placeholder="Familiebedrijf, 80 medewerkers, maakt maaltijdsalades voor supermarkten.">${h(n.over_bedrijf||'')}</textarea></div>
          <div class="f-row"><label>Waarom zou je hier willen werken</label>
            <textarea id="v_waarom" rows="2" placeholder="Vast team, warme sfeer, heftruckcertificaat op kosten van de zaak.">${h(n.waarom_hier||'')}</textarea></div>
        </div>
      </details>` :
      `<p class="meta" style="margin:0">De extra velden voor de website verschijnen zodra de databasewijziging gedraaid is.</p>`}
      ${kaart ? `
      <details class="vacinfo">
        <summary><div style="min-width:0;flex:1"><b>Vacaturetekst — de blokken van de website</b>
          <div class="meta">Openingszin, de baan en wat je krijgt. Eén punt per regel; het salaris komt er vanzelf bij uit de velden hierboven.</div></div></summary>
        <div class="vacinfo-b">
          <div class="f-row"><label>Openingszin</label>
            <input type="text" id="v_open" value="${h(n.openingszin||'')}" placeholder="Je hoeft nog niet alles te kunnen. Je leert het vak van ervaren monteurs.">
            <span class="hint">De regel die op de website direct onder de functietitel staat.</span></div>
          <div class="f-row"><label>Dit is de baan</label>
            <textarea id="v_baan" rows="4" placeholder="Meelopen met onderhoud en reparaties\nMachines demonteren, reviseren en weer opbouwen">${h(n.de_baan||'')}</textarea>
            <span class="hint">Eén punt per regel — wordt op de website een opsomming.</span></div>
          <div class="f-row"><label>Wat krijg je</label>
            <textarea id="v_krijg" rows="4" placeholder="Een leermeester die je het vak echt leert\nOpleidingen en certificaten betaald">${h(n.wat_krijg_je||'')}</textarea>
            <span class="hint">Zonder de salarisregel — die komt automatisch uit het maandloon, zodat de site nooit iets anders zegt dan het CRM.</span></div>
        </div>
      </details>
      ${CRM.magOpbrengstZien() ? `
      <details class="vacinfo">
        <summary><div style="min-width:0;flex:1"><b>Afwijkende afspraak voor deze vacature</b>
          <div class="meta">Leeg = de klantafspraak geldt. Vul alleen in wat voor déze vacature anders is.</div></div></summary>
        <div class="vacinfo-b"><div class="f-grid">
          <div class="f-row"><label>Fee %</label><input type="number" step="0.5" id="v_fee" value="${n.fee_pct==null?'':n.fee_pct}"></div>
          <div class="f-row"><label>Garantie (mnd)</label><input type="number" id="v_gar" value="${n.garantie_mnd==null?'':n.garantie_mnd}"></div>
          <div class="f-row"><label>Betaaltermijn (dgn)</label><input type="number" id="v_bet" value="${n.betaaltermijn_dgn==null?'':n.betaaltermijn_dgn}"></div>
          <div class="f-row"><label>Contactpersoon</label><select id="v_contactp">
            <option value=""></option>
            ${(CRM.state.contacten||[]).filter(ct=>ct.klant===k.naam).map(ct=>
              `<option value="${h(String(ct.id))}"${String(n.contact_id||'')===String(ct.id)?' selected':''}>${h(ct.naam)}</option>`).join('')}
          </select><span class="hint">Voor déze vacature — kan een ander zijn dan het hoofdcontact.</span></div>
        </div></div>
      </details>` : ''}` : ''}
    </div>
    <div class="modal-f">
      ${v?'<button class="btn sub" id="v_weg">Verwijderen</button>':''}
      <span class="spacer"></span>
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="v_ok">Opslaan</button>
    </div>`, {onOpen(m){
    const w = id => { const el = m.querySelector('#'+id); return el ? el.value.trim() : ''; };
    /* De marketingvelden en het salaris uitlezen als één vacature-achtig
       object, zodat de teller in dit venster exact hetzelfde rekent als de
       vacaturekaart en de melding aan de marketeer. */
    const nu = () => ({
      werktijden:w('v_tijden'), ploegendienst:w('v_ploeg'), contractvorm:w('v_contract'),
      eisen:w('v_eisen'), bereikbaarheid:w('v_bereik'),
      over_bedrijf:w('v_bedrijf'), waarom_hier:w('v_waarom'),
      sal_min: w('v_smin')==='' ? null : Number(w('v_smin')),
      sal_max: w('v_smax')==='' ? null : Number(w('v_smax'))
    });
    /* Meelopende teller: je ziet tijdens het invullen wat er nog mist, ook
       met het blok dichtgeklapt. Zonder die teller is een ingeklapt blok
       makkelijk te vergeten. */
    const tel = m.querySelector('#v_infotel'), mistEl = m.querySelector('#v_infomist');
    function verversTeller(){
      if(!tel) return;
      const inf = vacInfo(nu());
      tel.textContent = `${inf.klaar}/${inf.totaal}`;
      tel.className = 'chip' + (inf.mist.length ? (inf.klaar ? ' amber' : '') : ' green');
      mistEl.textContent = inf.mist.length
        ? 'Nog nodig: ' + mistTekst(inf)
        : 'Compleet — de marketeer kan hiermee vooruit.';
    }
    if(tel){
      verversTeller();
      ['v_tijden','v_ploeg','v_contract','v_eisen','v_bereik','v_bedrijf','v_waarom','v_smin','v_smax']
        .forEach(id => { const el = m.querySelector('#'+id); if(el) el.oninput = el.onchange = verversTeller; });
    }
    m.querySelector('#v_ok').onclick = async () => {
      const functie = m.querySelector('#v_functie').value.trim();
      if(!functie) return CRM.toast('Vul een functie in','err');
      const smin = m.querySelector('#v_smin').value, smax = m.querySelector('#v_smax').value;
      /* Vóór het overschrijven vastleggen: was de informatie hiervóór nog
         niet compleet? Alleen dán is aanvullen nieuws voor de marketeer. */
      const wasOnvolledig = extra && vacInfo(n).mist.length > 0;
      /* Bij het aanmaken vanaf Vacatures staat de klant in het venster zelf. */
      const kSel = m.querySelector('#v_klant');
      if(kSel && kSel.value){ k = CRM.klant(kSel.value) || {naam:kSel.value}; }
      const rij = Object.assign({}, n, {
        klant:k.naam, functie, locatie:m.querySelector('#v_loc').value.trim(),
        aantal:Number(m.querySelector('#v_aantal').value)||1,
        status:m.querySelector('#v_status').value, type:m.querySelector('#v_type').value,
        aangemaakt:m.querySelector('#v_sinds').value || CRM.todayISO(),
        sal_min: smin === '' ? null : Number(smin),
        sal_max: smax === '' ? null : Number(smax),
        omschrijving:m.querySelector('#v_oms').value.trim()
      });
      /* Alleen meesturen als de kolommen bestaan — zie heeftVacKaartVelden. */
      if(kaart){
        const getalOf = id => { const x = w(id); return x === '' ? null : Number(x); };
        Object.assign(rij, {
          uurloon_min: getalOf('v_umin'), uurloon_max: getalOf('v_umax'),
          uren: w('v_uren'), vt_pct: getalOf('v_vt'), toeslag_pct: getalOf('v_toesl'),
          eju_pct: getalOf('v_eju'), reiskosten: w('v_reis'),
          openingszin: w('v_open'),
          de_baan: (m.querySelector('#v_baan') ? m.querySelector('#v_baan').value : '').trim(),
          wat_krijg_je: (m.querySelector('#v_krijg') ? m.querySelector('#v_krijg').value : '').trim()
        });
        if(CRM.magOpbrengstZien()) Object.assign(rij, {
          fee_pct: getalOf('v_fee'), garantie_mnd: getalOf('v_gar'),
          betaaltermijn_dgn: getalOf('v_bet'), contact_id: w('v_contactp')
        });
      }
      /* Alleen meesturen als de kolommen bestaan — zie heeftVacInfoVelden. */
      if(extra) Object.assign(rij, nu(), {
        web_status:   n.web_status || 'Nog niet online',
        web_url:      n.web_url || '',
        web_online_op:n.web_online_op || null,
        web_door:     n.web_door || ''
      });
      /* In productie is vacatures.id een uuid met database-default — geen
         eigen id meesturen bij nieuw; in demo wél (geen database). */
      if(!rij.id && CRM.demo) rij.id = k.naam + '::' + functie;
      CRM.modal.close();
      await bewaarRij('vacatures','vacs', rij, !!v);
      if(!v){
        await CRM.logActiviteit('klant', k.naam, 'systeem', 'Vacature ' + functie + ' aangemaakt');
        /* De marketeer moet weten dat er iets te plaatsen valt. Bij bewerken
           niet opnieuw melden — dan zou elke tikfout een bericht opleveren. */
        const uit = await meldNieuweVacature(k, rij);
        if(uit) CRM.toast(vacInfo(rij).mist.length
          ? 'Opgeslagen — de marketeer heeft een melding, mét wat er nog mist'
          : 'Opgeslagen — de marketeer heeft een melding', 'ok');
      }else if(wasOnvolledig && extra && !vacInfo(rij).mist.length
               && (rij.web_status||'Nog niet online') === 'Nog niet online'){
        /* De andere kant van de lus: de AM heeft nagevraagd wat ontbrak, dus
           de marketeer kan nu verder. Eén keer, niet bij elke wijziging. */
        if(await meldInfoAangevuld(k, rij))
          CRM.toast('Opgeslagen — de marketeer weet dat de info compleet is','ok');
      }
      CRM.render();
    };
    const weg = m.querySelector('#v_weg');
    if(weg) weg.onclick = async () => {
      if(!await CRM.bevestig('Vacature verwijderen?', n.functie)) return;
      CRM.modal.close(); await verwijderRij('vacatures','vacs', n.id); CRM.render();
    };
  }});
}

/* ─── Websitestand van een vacature ───────────────────────────────
   Hiermee sluit de lus. De marketeer legt vast dat de vacature online
   staat; de AM die hem aanmeldde krijgt daar een melding van en ziet het
   daarna op de vacature zelf. Bewust geen workflow met stappen en
   goedkeuringen: drie standen, een datum en een link is genoeg.
   Iedereen mag het invullen — soms zet de AM een vacature zelf online,
   en dan hoort daar geen drempel voor te staan. */
function websiteModal(k, v){
  if(!v || !heeftVacInfoVelden()) return;
  const st   = v.web_status || 'Nog niet online';
  const info = vacInfo(v);
  const am   = v.eigenaar || k.eigenaar || '';
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Vacature op de website</div>
      <p class="sub" style="margin:6px 0 0">${h(v.functie)} — ${h(k.naam)}</p></div>
    <div class="modal-b">
      ${info.mist.length ? `<div class="note warn" style="margin:0 0 16px">Nog niet alles is bekend:
        ${h(mistTekst(info))}.${am ? ` Vraag dat eerst na bij ${h(am)}.` : ''}</div>` : ''}
      <div class="f-row"><label>Stand</label><select id="w_st">
        ${VAC_WEB.map(s=>`<option${st===s?' selected':''}>${h(s)}</option>`).join('')}</select></div>
      <div class="f-grid">
        <div class="f-row"><label>Online sinds</label>
          <input type="date" id="w_op" value="${h(String(v.web_online_op||'').slice(0,10))}"></div>
        <div class="f-row"><label>Link naar de pagina</label>
          <input type="url" id="w_url" value="${h(v.web_url||'')}" placeholder="https://ploeggenoten.nl/vacatures/…"></div>
      </div>
    </div>
    <div class="modal-f">
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="w_ok">Opslaan</button>
    </div>`, {onOpen(m){
    m.querySelector('#w_ok').onclick = async () => {
      const nieuw = m.querySelector('#w_st').value;
      const url   = m.querySelector('#w_url').value.trim();
      /* Online zonder datum is vandaag; staat de vacature niet online, dan
         hoort er ook geen datum of naam bij te blijven staan. */
      const op = nieuw === 'Staat online'
        ? (m.querySelector('#w_op').value || CRM.todayISO()) : '';
      const wasOnline = st === 'Staat online';
      const rij = Object.assign({}, v, {
        web_status: nieuw, web_url: url, web_online_op: op || null,
        web_door: nieuw === 'Staat online' ? (v.web_door || CRM.me()) : ''
      });
      CRM.modal.close();
      await bewaarRij('vacatures','vacs', rij, true);
      if(nieuw === 'Staat online' && !wasOnline){
        await CRM.logActiviteit('klant', k.naam, 'systeem',
          `Vacature ${v.functie} staat op de website`);
        await meldOnline(k, rij);
      }
      CRM.render();
    };
  }});
}

/* ═══════════════════════════════════════════════════════════════
   MAIL (Outlook) — gedeelde bouwstenen
   Wordt óók door js/kandidaten.js gebruikt; daarom aan CRM gehangen
   in plaats van twee keer geschreven (zie VERZOEK AAN CORE onderaan).
   Spelregels:
   · alleen zichtbaar als déze gebruiker Outlook verbonden heeft;
   · alleen correspondentie met één adres, nooit het hele postvak;
   · fragmenten zijn kort (de motor kapt op 220 tekens), nooit hele bodies;
   · pas laden als het blok echt in beeld staat — nooit in lijstweergaven;
   · nooit automatisch versturen: de gebruiker klikt zelf op Versturen.
   ═══════════════════════════════════════════════════════════════ */
const mailAan = () => !!(CRM.outlook && CRM.outlook.beschikbaar?.() && CRM.outlook.verbonden?.());
/* Zelfde voorwaarde, maar dan voor contacten en documenten: alleen als
   déze gebruiker zijn Microsoft-account gekoppeld heeft. */
const outlookAan = () => !!(CRM.outlook && CRM.outlook.beschikbaar?.() && CRM.outlook.verbonden?.());
const voornaamVan = n => String(n||'').trim().split(/\s+/)[0] || '';

/* Sjablonen: klein en nuchter, je-vorm, met de namen die we al weten
   ingevuld en [haakjes] waar de gebruiker zelf iets moet kiezen. */
const SJABLONEN = {
  klant: [
    /* Tjeerds vaste salesmail (CRM.salesTemplate in sales.js). */
    { lbl:'Acquisitie: info na belletje (vaste template)',
      onderwerp: c => 'Ploeggenoten' + (c.klant ? ' · ' + c.klant : ''),
      tekst: c => CRM.salesTemplate ? CRM.salesTemplate(c.voornaam) : '' },
    /* Opvolgmailtjes (3 nov 2026), zelfde regels als mailtemplate.md: de
       hele keten erin, linktree voluit, "Groet,", geen gedachtestreepjes.
       De handtekening komt er bij versturen vanzelf onder. */
    { lbl:'Acquisitie: opvolgen, geen reactie op de info',
      onderwerp: c => 'Even opvolgen' + (c.klant ? ' · ' + c.klant : ''),
      tekst: c => { const a = CRM.mailAfzender ? CRM.mailAfzender() : {voornaam:c.mij||''}; return `Hoi ${c.voornaam || '[naam]'},

Een paar dagen geleden stuurde ik je informatie over Ploeggenoten. Ik ben benieuwd of je er al naar hebt kunnen kijken.

Kort samengevat: wij doen het hele traject, van zichtbaarheid tot verloning en behoud. We maken per functie een wervingscampagne en zetten die uit via social media advertising, en daarna pakken we de recruitment op. De video's en het advertentiebudget zijn voor onze rekening, je betaalt pas als er via ons iemand bij jullie start.

Wat we maken staat hier: https://linktr.ee/ploeggenoten

[Vervolgstap: twee concrete tijdstippen, of: kan ik degene die hierover gaat deze week even kort spreken?]

Groet,
${a.voornaam}`; } },
    { lbl:'Acquisitie: geen gehoor, ik probeerde te bellen',
      onderwerp: c => 'Ik probeerde je te bellen' + (c.klant ? ' · ' + c.klant : ''),
      tekst: c => { const a = CRM.mailAfzender ? CRM.mailAfzender() : {voornaam:c.mij||'', wie:c.mij||''}; return `Hoi ${c.voornaam || '[naam]'},

Ik probeerde je net te bellen, maar kreeg je niet te pakken. Ik ben ${a.wie}, een uitzendbureau uit Alphen aan den Rijn voor productie, logistiek en industrie. Wij maken de wervingscampagnes zelf, zetten die uit via social media advertising en doen daarna het hele traject, van zichtbaarheid tot verloning en behoud.

Benieuwd hoe ${c.klant || 'jullie'} er voor staat met de bezetting. [Vervolgstap: twee concrete tijdstippen om even te bellen.]

Wat we maken staat hier: https://linktr.ee/ploeggenoten

Groet,
${a.voornaam}`; } },
    { lbl:'Kandidaat voorstellen',
      onderwerp: c => 'Kandidaat voor ' + (c.functie || 'jullie vacature'),
      tekst: c => `Beste ${c.voornaam || '[naam]'},

Ik heb een kandidaat die past bij ${c.functie ? 'de functie ' + c.functie : 'jullie openstaande functie'}: ${c.kandidaat || '[naam kandidaat]'}.

In het kort:
- ervaring: [in één regel]
- beschikbaar: [datum]
- woonplaats: [plaats]

Zal ik het cv sturen, of plan ik meteen een kennismaking in?

Met vriendelijke groet,
${c.mij || ''}` },
    { lbl:'Terugkoppeling na gesprek',
      onderwerp: () => 'Terugkoppeling na het gesprek',
      tekst: c => `Beste ${c.voornaam || '[naam]'},

Dank voor het gesprek. Hierbij de terugkoppeling.

Besproken:
- [punt]
- [punt]

Afgesproken vervolgstap: [stap], uiterlijk [datum].

Klopt dit met jouw beeld? Laat het weten, dan pak ik het verder op.

Met vriendelijke groet,
${c.mij || ''}` }
  ],
  kandidaat: [
    { lbl:'Uitnodiging intake',
      onderwerp: () => 'Uitnodiging voor een kennismaking',
      tekst: c => `Hoi ${c.voornaam || '[naam]'},

Goed dat we contact hebben. Ik wil je graag beter leren kennen: wat je zoekt, wat je kunt en wanneer je kunt starten.

Schikt [dag] om [tijd] je? Het gesprek duurt ongeveer drie kwartier en gaat [via video / op kantoor]. Komt dat niet uit, geef dan twee momenten door die wel passen.

Tot dan.

Met vriendelijke groet,
${c.mij || ''}` },
    { lbl:'Voorstel besproken bij klant',
      onderwerp: c => 'Je profiel is besproken bij ' + (c.klant || '[klant]'),
      tekst: c => `Hoi ${c.voornaam || '[naam]'},

Ik heb je profiel besproken bij ${c.klant || '[klant]'}${c.functie ? ' voor de functie ' + c.functie : ''}.

Stand van zaken: [reactie van de klant].

Vervolgstap: [stap]. Zodra ik meer weet, hoor je het van mij. Heb je in de tussentijd vragen, bel me gerust.

Met vriendelijke groet,
${c.mij || ''}` }
  ]
};

/* Eén rustige regel per mail; klikbaar naar Outlook (alleen https). */
function mailRegelHtml(m){
  const url = /^https:\/\//i.test(String(m.link||'')) ? String(m.link) : '';
  /* Uitgaand herkennen aan meer dan het exacte accountadres: wie via een
     alias verstuurt (tjeerd@… terwijl het inlogadres anders luidt) zag
     zijn eigen mail als "ontvangen" staan — dezelfde aliaskwestie als bij
     de Outlook-koppeling zelf. Alles wat van ons eigen domein komt is
     verstuurd. (Mail aan Donna, 4 aug 2026.) */
  const eigenDomein = String(CRM.user?.email || '').split('@')[1] || '';
  const uitgaand = m.uitgaand
    || (eigenDomein && String(m.van || '').toLowerCase().endsWith('@' + eigenDomein));
  /* In het gebundelde klantblok lopen meerdere personen door elkaar; de
     naam erbij ("verstuurd aan Donna") maakt het gesprek herkenbaar. In
     het blok van één contactpersoon blijft wieNaam leeg en staat er
     gewoon "verstuurd". */
  /* Teammail (js/mailsync.js): de mail van een collega, met zijn naam erbij. */
  const collega = m.door ? voornaamVan(m.door) : '';
  const richting = collega
    ? (m.uitgaand ? `${collega} verstuurde` + (m.wieNaam ? ' aan ' + m.wieNaam : '')
                  : `${collega} ontving` + (m.vanNaam ? ' van ' + m.vanNaam : (m.wieNaam ? ' van ' + m.wieNaam : '')))
    : uitgaand
    ? 'verstuurd' + (m.wieNaam ? ' aan ' + m.wieNaam : '')
    : 'ontvangen' + (m.vanNaam ? ' van ' + m.vanNaam : (m.wieNaam ? ' van ' + m.wieNaam : ''));
  const binnen = `<b class="trunc">${h(m.onderwerp || '(geen onderwerp)')}</b>
      <div class="meta">${h(richting)} · <span class="num">${h(CRM.geleden(m.op) || '')}</span></div>
      ${m.fragment ? `<p class="ml-frag">${h(String(m.fragment).slice(0,220))}</p>` : ''}`;
  return url
    ? `<a class="ml-i" href="${h(url)}" target="_blank" rel="noopener" title="Openen in Outlook">${binnen}</a>`
    : `<div class="ml-i">${binnen}</div>`;
}

/* Eigen live mail (Outlook) + teammail van collega's (crm_mails) voor één
   of meer adressen, ontdubbeld en nieuwste bovenaan. adressen: [[adres, naam]]. */
const metTeam = () => mailAan() || (!!CRM.teamMail && !CRM.demo);
async function mailVoor(adressen, aantal){
  const [eigen, team] = await Promise.all([
    Promise.all(adressen.map(([adres, naam]) => Promise.resolve(mailAan() ? CRM.outlook.mailMet(adres, aantal) : [])
      .then(r => (Array.isArray(r) ? r : []).map(m => ({...m, wieNaam: naam}))).catch(() => []))).then(g => g.flat()),
    CRM.teamMail ? CRM.teamMail.lees(adressen.map(a => a[0]), aantal * 2).catch(() => []) : []
  ]);
  const naamVan = a => (adressen.find(x => x[0] === a) || [])[1] || '';
  const teamRijen = team.map(t => ({mid: t.mid, onderwerp: t.onderwerp, van: t.van, vanNaam: t.van_naam,
    op: t.op, fragment: t.fragment, link: '', uitgaand: t.richting === 'uit', door: t.door,
    wieNaam: (t.adressen||[]).map(naamVan).find(Boolean) || ''}));
  /* Dezelfde mail kan bij twee adressen (cc) of twee collega's staan. */
  const gezien = new Set();
  return eigen.concat(teamRijen).filter(m => {
    const s = m.mid || m.link || (m.onderwerp + '|' + m.op);
    if(gezien.has(s)) return false; gezien.add(s); return true;
  }).sort((a, b) => new Date(b.op) - new Date(a.op)).slice(0, aantal);
}

/* Contactpersonen met een mailadres bij een bedrijf, hoofdcontact eerst. */
function mailContacten(klant){
  return (CRM.state.contacten||[]).filter(c => c.klant === klant && String(c.email||'').trim())
    .sort((a,b) => (b.hoofd?1:0) - (a.hoofd?1:0));
}

/* Outlook nog niet verbonden. Voorheen opende dan ongemerkt de mailapp van de
   computer, zonder handtekening en zonder spoor in het CRM. */
function eerstVerbinden(opts){
  CRM.modal.open(`
    <div class="modal-h"><div class="h2">Verbind eerst je Outlook</div></div>
    <div class="modal-b"><p class="sub" style="margin:0">Dan gaat de mail vanuit het CRM met jouw handtekening en staat hij meteen in de tijdlijn. Dit hoef je maar een keer te doen.</p></div>
    <div class="modal-f">
      <button class="btn sub" id="ev_app">Gewone mailapp (zonder handtekening)</button><span class="spacer"></span>
      <button class="btn ghost" data-mclose>Annuleren</button>
      <button class="btn" id="ev_ok">Outlook verbinden</button></div>`, {onOpen(m){
    m.querySelector('#ev_app').onclick = () => { CRM.modal.close(); CRM.mailUI.opstellen(Object.assign({}, opts, {zonderOutlook:true})); };
    m.querySelector('#ev_ok').onclick = async ev => {
      const knop = ev.currentTarget; knop.disabled = true;
      const ok = await CRM.outlook.verbind();
      knop.disabled = false;
      if(ok && mailAan()) CRM.mailUI.opstellen(opts);
    };
  }});
}

/* Elk mailadres van een klant of contactpersoon opent het opstelvenster, op
   welk scherm het ook staat (kop, gegevens, contactlijst, vacature). Voorheen
   deden alleen een paar plekken dat en ging de rest naar de mailapp van de
   computer, zonder handtekening. Niet binnen een venster: het opstelvenster
   zou dat overschrijven. Kandidaten en recruitmentleads houden hun eigen gedrag. */
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="mailto:"]');
  if(!a || a.dataset.mailvast || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  if(!CRM.outlook?.beschikbaar?.() || a.closest('#modal')) return;
  let adres = a.getAttribute('href').slice(7).split('?')[0];
  try{ adres = decodeURIComponent(adres); }catch(_){}
  const kl = s => String(s||'').trim().toLowerCase();
  if(!adres) return;
  const hier = a.closest('[data-ct]')?.dataset.ct;
  const cs = (CRM.state.contacten||[]).filter(c => kl(c.email) === kl(adres));
  let pad = ''; try{ pad = decodeURIComponent(location.hash); }catch(_){}
  const c = cs.find(x => String(x.id) === String(hier)) || cs.find(x => x.klant && pad.includes(x.klant)) || cs[0];
  const k = c ? null : (CRM.state.clients||[]).find(x => kl(x.email) === kl(adres));
  if(!c && !k) return;
  e.preventDefault(); e.stopPropagation();
  CRM.mailUI.opstellen(c
    ? {aan:adres, wie:`${c.naam}${c.klant ? ' — ' + c.klant : ''}`, set:'klant', ctx:{voornaam:voornaamVan(c.naam), klant:c.klant||''},
       entiteit:'contact', ref:String(c.id), na(){ if(!CRM.drawer._aan) CRM.render(); }}
    : {aan:adres, wie:k.naam, set:'klant', ctx:{klant:k.naam}, entiteit:'klant', ref:k.naam, na(){ if(!CRM.drawer._aan) CRM.render(); }});
}, true);

CRM.mailUI = {
  actief: mailAan,

  /* Mail vanaf een bedrijf: klantkaart én zijpaneel van het salesbord. Het
     hoofdcontact staat klaar (een persoon leest beter dan info@), de andere
     contactpersonen kies je in het venster zelf. */
  aanKlant(naam, na){
    const k = CRM.klant(naam) || {naam};
    const c = mailContacten(naam)[0];
    CRM.mailUI.opstellen({aan: c ? c.email : (k.email || ''), wie: naam, set:'klant',
      ctx:{klant:naam}, entiteit:'klant', ref:naam, na});
  },

  /* Leeg blok. Geen koppeling of geen adres → lege string: dan staat er
     niets op het scherm dat we toch niet kunnen waarmaken. Sinds de
     teammail (3 nov 2026) ook zonder eigen koppeling: dan zie je wat je
     collega's met dit adres mailden. */
  blokHtml(adres, id = 'ml_blok'){
    if(!metTeam() || !adres) return '';
    return `<div class="card ml-kaart" id="${h(id)}">
      <div class="card-h"><div class="h2">Mailwisseling</div>
        <span class="spacer"></span><span class="meta trunc ml-adres">${h(adres)}</span></div>
      <div class="card-b ml-b"><p class="meta ml-leeg">Mail ophalen…</p></div></div>`;
  },

  /* Vult het blok. Alleen aanroepen als de kaart/drawer daadwerkelijk open is. */
  laad(root, adres, id = 'ml_blok'){
    if(!metTeam() || !adres || !root) return;
    const kaart = root.querySelector('#' + id);
    if(!kaart) return;
    const body = kaart.querySelector('.ml-b');
    mailVoor([[String(adres).trim().toLowerCase(), '']], 10).then(rijen => {
      if(!Array.isArray(rijen) || !rijen.length){
        body.innerHTML = '<p class="meta ml-leeg">Geen mailwisseling gevonden met dit adres.</p>';
        return;
      }
      body.innerHTML = `<div class="ml-lijst">${rijen.map(mailRegelHtml).join('')}</div>`;
    }).catch(e => {
      console.warn('mailblok', e);
      body.innerHTML = '<p class="meta ml-leeg">Mail kon niet worden opgehaald.</p>';
    });
  },

  /* Mail opstellen. Zonder koppeling: gewone mailto, zoals altijd.
     opts: {aan, cc, onderwerp, tekst, wie, set:'klant'|'kandidaat',
            ctx:{voornaam,mij,klant,functie,kandidaat}, entiteit, ref, na} */
  opstellen(opts = {}){
    const aan = String(opts.aan || '').trim();
    if(!mailAan() && CRM.outlook?.beschikbaar?.() && !opts.zonderOutlook) return eerstVerbinden(opts);
    if(!mailAan()){
      /* Zonder Outlook-koppeling: mailto, mét de tekst als die er is
         (bijv. de conceptmail na "Info gemaild"). */
      const q = [opts.onderwerp ? 'subject=' + encodeURIComponent(opts.onderwerp) : '',
                 opts.tekst ? 'body=' + encodeURIComponent(opts.tekst) : ''].filter(Boolean).join('&');
      window.location.href = 'mailto:' + encodeURIComponent(aan) + (q ? '?' + q : '');
      return;
    }
    const set = SJABLONEN[opts.set] || [];
    const ctx = Object.assign({mij: CRM.me()}, opts.ctx || {});
    const adressen = s => String(s||'').split(/[;,]/).map(x => x.trim()).filter(Boolean);
    const zelfde = (a,b) => String(a||'').trim().toLowerCase() === String(b||'').trim().toLowerCase();
    /* Contactpersonen van dit bedrijf (en het algemene adres), één klik om
       aan of uit te zetten. Wie in Aan staat bepaalt de aanhef van het
       sjabloon en op wiens kaart de mail wordt vastgelegd. */
    const contacten = opts.set === 'klant' && ctx.klant ? mailContacten(ctx.klant) : [];
    const algemeen = opts.set === 'klant' && ctx.klant ? ((CRM.klant(ctx.klant)||{}).email || '') : '';
    const keuzes = contacten.map(c => ({naam:c.naam, email:c.email, hint:c.functie||''}))
      .concat(algemeen && !contacten.some(c => zelfde(c.email, algemeen)) ? [{naam:'Algemeen', email:algemeen, hint:algemeen}] : []);
    const inAan = lijst => contacten.filter(c => lijst.some(a => zelfde(a, c.email)));

    /* Opgemaakt als een mail (Tjeerd, 3 nov 2026: "best wel klein, ik wil
       dat het echt lijkt op een mail"): Van/Aan/CC/Onderwerp als kopregels,
       daaronder het blad in mail-letter met de echte handtekening eronder,
       precies zoals de ontvanger hem ziet. Klassen .mv-* in css/klanten.css. */
    const van = CRM.outlook.accountNaam?.() || CRM.user?.email || '';
    CRM.modal.open(`<div class="mv">
      <div class="mv-top"><b>Nieuw bericht</b>${opts.wie ? `<span class="meta trunc">${h(opts.wie)}</span>` : ''}
        <span class="spacer"></span>
        ${set.length ? `<label class="mv-sj"><span class="meta">Sjabloon</span>
          <select id="ml_sj"><option value="">Leeg bericht</option>${
            set.map((s,i) => `<option value="${i}">${h(s.lbl)}</option>`).join('')}</select></label>` : ''}</div>
      <div class="mv-kop">
        ${van ? `<div class="mv-r"><span class="mv-l">Van</span><span class="mv-van">${h(van)}</span></div>` : ''}
        <div class="mv-r"><label class="mv-l" for="ml_aan">Aan</label><input type="text" id="ml_aan" value="${h(aan)}" placeholder="naam@bedrijf.nl"></div>
        ${keuzes.length > 1 || (keuzes.length && !aan) ? `<div class="mv-r mv-kies"><span class="mv-l"></span><div class="mv-wie">${
          keuzes.map((c,i) => `<button type="button" class="chip btn-like" data-mlwie="${i}" title="${h([c.hint, c.email].filter(Boolean).join(' · '))}">${h(c.naam)}</button>`).join('')}</div></div>` : ''}
        <div class="mv-r"><label class="mv-l" for="ml_cc">CC</label><input type="text" id="ml_cc" value=""></div>
        <div class="mv-r mv-ond"><input type="text" id="ml_ond" value="${h(opts.onderwerp || '')}" placeholder="Onderwerp"></div>
      </div>
      <div class="mv-blad">
        <textarea id="ml_tekst" class="mv-tekst" placeholder="Schrijf je bericht…">${h(opts.tekst || '')}</textarea>
        <div class="mv-hk" id="ml_hk"></div>
      </div>
      <div class="mv-f"><span class="meta">Gaat via jouw Outlook${CRM.outlook.handtekeningUrl?.() ? ', met je handtekening' : ''}</span>
        <span class="spacer"></span>
        <button type="button" class="btn sub" id="ml_terug" style="display:none">Vorige tekst terug</button>
        <button class="btn ghost" data-mclose>Annuleren</button>
        <button class="btn" id="ml_send">Versturen</button></div>
    </div>`, {onOpen(m){
      const sj  = m.querySelector('#ml_sj');
      const ond = m.querySelector('#ml_ond');
      const tk  = m.querySelector('#ml_tekst');
      const terug = m.querySelector('#ml_terug');
      const aanVeld = m.querySelector('#ml_aan');
      const knoppen = [...m.querySelectorAll('[data-mlwie]')];
      const kleur = () => { const l = adressen(aanVeld.value);
        knoppen.forEach(b => b.classList.toggle('green', l.some(a => zelfde(a, keuzes[+b.dataset.mlwie].email)))); };
      knoppen.forEach(b => b.onclick = () => {
        const e = keuzes[+b.dataset.mlwie].email, l = adressen(aanVeld.value);
        const rest = l.filter(a => !zelfde(a, e));
        aanVeld.value = (rest.length < l.length ? rest : l.concat(e)).join('; ');
        kleur();
      });
      aanVeld.addEventListener('input', kleur); kleur();
      /* Het blad groeit mee met de tekst, net als in Outlook. */
      const groei = () => { tk.style.height = 'auto'; tk.style.height = Math.max(260, tk.scrollHeight + 4) + 'px'; };
      tk.addEventListener('input', groei); setTimeout(groei, 0);
      Promise.resolve(CRM.outlook.handtekeningHtml?.()).then(hk => { const d = m.querySelector('#ml_hk'); if(d && hk) d.innerHTML = hk; });
      setTimeout(() => (aan ? tk : m.querySelector('#ml_aan')).focus(), 60);

      if(sj) sj.onchange = async () => {
        const s = set[Number(sj.value)];
        if(!s){ return; }
        /* Geen bevestigvraag: CRM.bevestig gebruikt ditzelfde venster en
           veegde daarmee de hele mail weg. Wel een weg terug. */
        if(tk.value.trim()){
          const oud = {t:tk.value, o:ond.value};
          terug.style.display = '';
          terug.onclick = () => { tk.value = oud.t; ond.value = oud.o; sj.value = ''; terug.style.display = 'none'; groei(); tk.focus(); };
        }
        const wie = inAan(adressen(aanVeld.value))[0];
        const c2 = contacten.length ? Object.assign({}, ctx, {voornaam: wie ? voornaamVan(wie.naam)
          : (zelfde(aanVeld.value, aan) ? ctx.voornaam : '')}) : ctx;
        ond.value = s.onderwerp(c2);
        tk.value  = s.tekst(c2);
        groei(); tk.focus();
      };

      m.querySelector('#ml_send').onclick = async ev => {
        const knop = ev.currentTarget;
        const lijstAan = adressen(m.querySelector('#ml_aan').value);
        const tekst = tk.value.trim();
        const onderwerp = ond.value.trim();
        if(!lijstAan.length) return CRM.toast('Vul eerst een ontvanger in','err');
        if(!tekst) return CRM.toast('Schrijf eerst een bericht','err');
        knop.disabled = true; knop.textContent = 'Versturen…';
        try{
          await CRM.outlook.stuurMail({aan:lijstAan, cc:adressen(m.querySelector('#ml_cc').value),
                                       onderwerp, tekst});
          CRM.modal.close();
          CRM.toast('Mail verstuurd','ok');
          const regel = 'Mail verstuurd: ' + (onderwerp || '(geen onderwerp)');
          const gemaild = inAan(lijstAan);
          if(gemaild.length) for(const c of gemaild) await CRM.logActiviteit('contact', String(c.id), 'mail', regel);
          /* Vanaf een contactkaart, maar deze persoon staat niet in Aan: dan
             hoort de mail bij het bedrijf, niet bij hem of haar. */
          else if(opts.entiteit === 'contact' && contacten.length) await CRM.logActiviteit('klant', ctx.klant, 'mail', regel + ' aan ' + lijstAan.join(', '));
          else if(opts.entiteit && opts.ref) await CRM.logActiviteit(opts.entiteit, String(opts.ref), 'mail', regel);
          if(typeof opts.na === 'function') opts.na();
        }catch(e){
          knop.disabled = false; knop.textContent = 'Versturen';
          CRM.fout('Versturen mislukt', e);
        }
      };
    }});
  },

  /* Een bestaande mailto-link slim maken: met koppeling opent hij het
     opstelvenster, zonder koppeling blijft het gewoon mailto. */
  bindLinks(root, opts = {}){
    if(!mailAan() || !root) return;
    root.querySelectorAll('a[href^="mailto:"]').forEach(a => {
      a.dataset.mailvast = '1';   // eigen venster: de algemene afhandeling hieronder slaat hem over
      a.onclick = e => {
        e.preventDefault(); e.stopPropagation();
        CRM.mailUI.opstellen(Object.assign({}, opts,
          {aan: decodeURIComponent(a.getAttribute('href').slice(7).split('?')[0])}));
      };
    });
  }
};

/* ═══════════════════════════════════════════════════════════════
   BESTANDEN UIT ONEDRIVE EN SHAREPOINT — gedeeld met kandidaten.js.
   Zoeken, niet kopiëren: er wordt niets gedownload en niets in het
   CRM opgeslagen. We laten alleen zien wat er al staat en linken
   erheen. Zonder koppeling verschijnt het blok helemaal niet.
   ═══════════════════════════════════════════════════════════════ */
function bestandRegelHtml(b){
  const url = /^https:\/\//i.test(String(b.webUrl||'')) ? String(b.webUrl) : '';
  const meta = [b.waar || '', b.gewijzigd ? 'gewijzigd ' + CRM.geleden(b.gewijzigd) : '']
    .filter(Boolean).join(' · ');
  const binnen = `<b class="trunc">${h(b.naam)}</b>
    ${meta ? `<div class="meta">${h(meta)}</div>` : ''}`;
  return url
    ? `<a class="ob-i" href="${h(url)}" target="_blank" rel="noopener" title="Openen in OneDrive of SharePoint">${binnen}</a>`
    : `<div class="ob-i">${binnen}</div>`;
}

CRM.bestandenUI = {
  actief: outlookAan,

  /* Leeg blok. Geen koppeling of geen zoekterm → lege string. */
  blokHtml(term, id = 'ob_blok'){
    if(!outlookAan() || !String(term||'').trim()) return '';
    return `<div class="card ob-kaart" id="${h(id)}">
      <div class="card-h"><div class="h2">In OneDrive en SharePoint</div>
        <span class="spacer"></span><span class="meta trunc ob-term">${h(term)}</span></div>
      <div class="card-b ob-b"><p class="meta ob-leeg">Bestanden zoeken…</p></div></div>`;
  },

  /* Vult het blok. Alleen aanroepen als de kaart echt openstaat. */
  laad(root, term, id = 'ob_blok'){
    if(!outlookAan() || !String(term||'').trim() || !root) return;
    const kaart = root.querySelector('#' + id);
    if(!kaart) return;
    const body = kaart.querySelector('.ob-b');
    Promise.resolve(CRM.outlook.zoekBestanden(term, 12)).then(rijen => {
      if(!Array.isArray(rijen)){
        /* null = zoeken lukte niet; een lege lijst = niets gevonden. */
        body.innerHTML = '<p class="meta ob-leeg">Zoeken lukte niet.</p>';
        return;
      }
      if(!rijen.length){
        body.innerHTML = '<p class="meta ob-leeg">Niets gevonden in OneDrive of SharePoint.</p>';
        return;
      }
      body.innerHTML = `<div class="ob-lijst">${rijen.slice(0,8).map(bestandRegelHtml).join('')}</div>
        <a class="btn sub sm ob-meer" href="${h(CRM.outlook.zoekLink(term))}"
           target="_blank" rel="noopener">Meer in OneDrive</a>`;
    }).catch(e => {
      console.warn('bestandenblok', e);
      body.innerHTML = '<p class="meta ob-leeg">Zoeken lukte niet.</p>';
    });
  }
};

/* ═══════════════════════════════════════════════════════════════
   CONTACTPERSOON NAAR OUTLOOK — gedeeld met kandidaten.js.
   Zodat de telefoon laat zien wie er belt. Eén persoon per klik;
   bulk gaat via Instellingen.
   ═══════════════════════════════════════════════════════════════ */
CRM.naarOutlook = async function(knop, gegevens){
  if(!outlookAan()) return;
  if(!gegevens.email && !gegevens.telefoon)
    return CRM.toast('Geen e-mailadres of telefoonnummer om op te slaan','err');
  const oud = knop ? knop.textContent : '';
  if(knop){ knop.disabled = true; knop.textContent = 'Bezig…'; }
  const r = await CRM.outlook.zetContact(gegevens);
  if(knop){ knop.disabled = false; knop.textContent = oud; }
  if(!r) return CRM.toast('Opslaan in je Outlook-contacten lukte niet','err');
  CRM.toast(r.nieuw ? 'Toegevoegd aan je Outlook-contacten' : 'Bijgewerkt in je Outlook-contacten','ok');
};

/* ─── Registratie ─────────────────────────────────────────────── */
/* Het vacatureformulier wordt ook vanaf het scherm Vacatures gebruikt. Eén
   venster, één opslagroute — anders bestaan er twee formulieren voor
   hetzelfde ding en lopen de velden vroeg of laat uit elkaar. Zonder klant
   vraagt het venster er zelf om. */
CRM.vacatureModal = (klantNaam, v, opts) =>
  vacatureModal(klantNaam ? (CRM.klant(klantNaam) || {naam:klantNaam}) : null, v, opts);

CRM.registerModule('klanten', {
  title:'Relaties', icon:'▣', onderschrift:'Van lead tot klant — relatiekaarten en accountbeheer',
  render(mount, acties, params){
    zorgContacten();
    zorgFee();               // rekenmotor js/fee.js
    zorgAfspraken();         // alleen als deze gebruiker geld mag zien
    verversIndex();          // data kan buiten deze module gewijzigd zijn
    autoKlantFase();         // geplaatste kandidaat → relatie is klant (Afgerond)
    if(params && params.id) kaart(mount, acties, String(params.id));
    else overzicht(mount, acties);
  }
});
})();

/* VERZOEK AAN CORE — crm_afspraken in CRM.load():
   deze module haalt `crm_afspraken` zelf op (zorgAfspraken()) omdat de
   tabel bewust buiten de team-policy valt: alleen Tjeerd mag hem lezen.
   Zodra core een geld-tak in CRM.load() krijgt (naast de fin_*-tabellen
   van het financebord) hoort hij daar thuis — mét dezelfde harde
   voorwaarde `CRM.canSeeMoney()` vóór de query, niet erna. Voor een
   teamlid mag de query niet eens vertrekken. */

/* VERZOEK AAN CORE — LinkedIn als activiteitsoort (11 aug 2026):
   `CRM.ACT_SOORTEN` in js/data.js kent geen 'linkedin', terwijl er veel leads
   via LinkedIn benaderd worden. Deze module registreert hem nu zelf bovenaan
   (defensief, alleen als hij ontbreekt) zodat de knop werkt en tijdlijnen hem
   tonen. Graag verplaatsen naar js/data.js:
       linkedin:{ico:'🔗', lbl:'LinkedIn'}
   en tegelijk 'linkedin' toevoegen aan CONTACT in js/opvolging.js (regel 91) —
   een LinkedIn-bericht is net zo goed contact als een appje, dus het hoort mee
   te tellen in "laatste contact" en in de stiltefilter. In deze module telt het
   al mee (vierde kolom van SNEL_UITKOMSTEN), maar kandidaten en plaatsingen
   lezen die lijst uit opvolging.js. Zodra beide staan, kan de registratie
   bovenaan dit bestand weg. */

/* VERZOEK AAN CORE:
   1. `crm_contacten` wordt inmiddels wél door CRM.load() opgehaald — de
      eigen fallback hierboven (zorgContacten) kan weg zodra dat overal
      bevestigd is.
   2. js/outlook.js — `composeUrl()` zet geen gasten in de deeplink. Zonder
      gekoppelde Outlook (en in demo) vallen de aangevinkte contactpersonen
      dus stil weg. De Outlook-deeplink kent daarvoor `to=` (komma-gescheiden
      adressen); graag toevoegen aan composeUrl + maakAfspraak/composeLink,
      dan werkt "wie nodig je uit" ook zonder koppeling.
   3. js/outlook.js — `agenda()` haalt geen `attendees` op ($select). Daardoor
      kan de klantkaart komende afspraken alleen matchen op klantnaam in het
      onderwerp of de locatie, niet op het e-mailadres van een contactpersoon.
      Graag `attendees` meenemen en als `deelnemers:[email]` teruggeven — deze
      module leest dat veld al defensief uit. */

/* ═══════════════════════════════════════════════════════════════
   VERZOEK AAN COORDINATOR — databasewijziging (vacature → website)
   Onderstaande kolommen horen in supabase/nog-te-draaien.sql en daarna
   in supabase/schema.sql. Zolang ze er niet zijn draait alles gewoon
   door: heeftVacInfoVelden() verbergt de velden en stuurt ze niet mee.

   -- Informatie die de marketeer nodig heeft voor de vacaturetekst.
   alter table vacatures add column if not exists werktijden     text default '';
   alter table vacatures add column if not exists ploegendienst  text default '';
   alter table vacatures add column if not exists contractvorm   text default '';
   alter table vacatures add column if not exists eisen          text default '';
   alter table vacatures add column if not exists bereikbaarheid text default '';
   alter table vacatures add column if not exists over_bedrijf   text default '';
   alter table vacatures add column if not exists waarom_hier    text default '';

   -- Staat de vacature op de website? Sluit de lus terug naar de AM.
   alter table vacatures add column if not exists web_status    text default 'Nog niet online';
   alter table vacatures add column if not exists web_url       text default '';
   alter table vacatures add column if not exists web_online_op date;
   alter table vacatures add column if not exists web_door      text default '';
   ═══════════════════════════════════════════════════════════════ */

/* VERZOEK AAN COORDINATOR — js/dashboard.js, kolomRechts() (regel ~1022).
   De marketeer krijgt nu een melding in "Voor jou", maar heeft geen lijst van
   vacatures die nog online moeten. Voorstel: in de marketeer-tak van
   kolomRechts() een blok "Nog op de website zetten" tussen postenHTML() en
   waakhondBlok(), gevuld met:

     (CRM.state.vacs||[])
       .filter(v => (v.status||'Open')==='Open'
                 && (v.web_status||'Nog niet online')==='Nog niet online')
       .sort((a,b) => String(a.aangemaakt).localeCompare(String(b.aangemaakt)))

   Per regel: functie, klant en CRM.dagenGeleden(v.aangemaakt); klik naar
   CRM.ga('klanten',{id:v.klant}). Een vacature ouder dan 7 dagen in oranje —
   die grens staat hier als WEB_TRAAG_DAGEN en hoort op één plek te leven.

   Verder: het is beter als er een echte agenda-achtige herinnering komt zodra
   een open vacature een week niet online staat. Dat kan pas als er een plek is
   die dagelijks draait; CRM.opvolging.registreerBron(fn) is daar de aangewezen
   plek voor, maar dat bestand is niet van deze module. */

/* VERZOEK AAN CORE — js/core.js, teamsMelding() (regel ~487) en de
   meldingklik in js/dashboard.js (regel ~1213): allebei kennen ze alleen
   entiteit 'klant' | 'kandidaat' | 'lead' | 'taak'. Meldingen over een
   vacature landen daarom op de klantkaart en niet op de vacature zelf. Dat
   werkt (de kaart opent op het tabblad Vacatures), maar bij een klant met
   acht vacatures moet je nog zoeken. Graag entiteit 'vacature' toevoegen,
   met ref = het vacature-id, en doorsturen als #klanten/<klant>?vac=<id>. */

/* VERZOEK AAN CORE: de mail-bouwstenen (`CRM.mailUI` bovenaan de registratie in
   dit bestand + de `.ml-*`-stijl onderaan css/klanten.css) worden gedeeld met
   js/kandidaten.js. Ze staan hier alleen omdat een module geen core mag
   aanraken; ze horen thuis in js/core.js en css/base.css.
   Hetzelfde geldt inmiddels voor `CRM.bestandenUI` (OneDrive/SharePoint-blok,
   `.ob-*`-stijl) en `CRM.naarOutlook` (contactpersoon naar het adresboek):
   ook die worden door de kandidatenkaart gebruikt en horen in core. */
