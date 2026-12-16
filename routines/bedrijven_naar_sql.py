#!/usr/bin/env python3
"""Hoofdlijst van de ochtendroutine → importbestand voor crm_bedrijven.

Gebruik:
    python3 routines/bedrijven_naar_sql.py [pad/naar/hoofdlijst.json] [uitvoer.sql]

Standaard leest hij ~/ploeggenoten-leadradar/hoofdlijst.json en schrijft hij
~/ploeggenoten-leadradar/bedrijven-import.sql — BUITEN deze repository, want
de repo is openbaar (GitHub Pages). Plak dat bestand daarna in de SQL-editor
van Supabase, nadat supabase/saleskaart.sql één keer gedraaid heeft.

Alleen bedrijven met coördinaten en een status die op de kaart hoort. Staat
een bedrijf al als relatie of radarrij in het CRM, dan voegt de kaart het op
exacte naam samen (js/saleskaart.js); dubbele rijen zijn dus onschuldig. Opnieuw draaien
werkt de rijen bij, maar raakt de status niet aan als die in het CRM al is
veranderd (gebeld, genegeerd, → lead).
"""
import json
import os
import re
import sys

TONEN = {'nog_niet_bekeken', 'geen_signaal', 'receptie_bellen', 'net_niet', 'twijfel', 'klantkans'}

SECTOREN = [
    ('food', r'food|voeding|bakker|brood|kaas|zuivel|vlees|slager|\bvis\b|agf|groente|fruit|drank|brouwer|zoetwar|chocola|snack|koffie|meel|maaltijd'),
    ('kassen', r'\bkas\b|kassen|kweker|tuinbouw|horticultur|garden_centre|potplant|plant(en|s)\b|bloem|greenhouse|nursery|teelt|glastuin|paprika|tomaat|orchid'),
    ('logistiek', r'logist|orderpick|heftruck|magazijn|warehouse|distributie|transport|verlad|expeditie|koerier|chauffeur|groothandel|wholesal|opslag|fulfil|logistics|freight|courier|storage'),
    ('techniek', r'techni|monteur|metaal|staal|lasser|lassen|elektr|installat|onderhoud|engineering|\bcnc\b|draaier|frees|constructie|machinebouw|metal|welder|electric|plumb|hvac|mechanic'),
    ('productie', r'productie|operator|machine|fabriek|maakindustrie|verpakk|inpak|kunststof|plastic|assemblage|industri|manufactur|\bworks\b|chemie|drukkerij'),
    ('bouw', r'\bbouw|aannem|infra|grondverzet|beton|timmer|dakdek|stukadoor|schilder'),
]


def sector(tekst):
    for k, re_ in SECTOREN:
        if re.search(re_, tekst or '', re.I):
            return k
    return 'overig'


def q(v):
    if v is None or v == '':
        return "''"
    return "'" + str(v).replace("'", "''") + "'"


def num(v):
    return 'null' if v is None else repr(float(v))


def main():
    thuis = os.path.expanduser('~/ploeggenoten-leadradar')
    bron = sys.argv[1] if len(sys.argv) > 1 else os.path.join(thuis, 'hoofdlijst.json')
    uit = sys.argv[2] if len(sys.argv) > 2 else os.path.join(thuis, 'bedrijven-import.sql')
    repo = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    if os.path.abspath(uit).startswith(repo + os.sep):
        sys.exit('Schrijf het importbestand buiten de repository: die is openbaar.')

    data = json.load(open(bron, encoding='utf-8'))
    rijen = data['bedrijven'] if isinstance(data, dict) else data
    regels, gezien = [], set()
    for b in rijen:
        if b.get('status') not in TONEN or b.get('lat') is None or b.get('lon') is None:
            continue
        sleutel = b.get('osm') or b.get('naam')
        bid = 'bd_' + re.sub(r'[^a-z0-9]+', '_', str(sleutel).lower()).strip('_')
        if bid in gezien:
            continue
        gezien.add(bid)
        tekst = ' '.join(str(b.get(k) or '') for k in ('naam', 'soort', 'product', 'notitie'))
        regels.append('(' + ', '.join([
            q(bid), q(b.get('naam')), q(b.get('plaats')), num(b.get('lat')), num(b.get('lon')),
            num(b.get('km')), q(sector(tekst)), q(b.get('soort')), q(b.get('website')),
            q('hoofdlijst' + (':' + b['bron'] if b.get('bron') else '')), q(b.get('status')),
            q(b.get('notitie'))
        ]) + ')')

    with open(uit, 'w', encoding='utf-8') as f:
        f.write('-- Gegenereerd door routines/bedrijven_naar_sql.py — NIET in de repo zetten.\n')
        for i in range(0, len(regels), 500):
            f.write('insert into crm_bedrijven (id, naam, plaats, lat, lng, km_alphen, sector, soort, website, bron, status, notitie) values\n')
            f.write(',\n'.join(regels[i:i + 500]))
            f.write('\non conflict (id) do update set naam = excluded.naam, plaats = excluded.plaats,'
                    ' lat = excluded.lat, lng = excluded.lng, km_alphen = excluded.km_alphen,'
                    ' sector = excluded.sector, soort = excluded.soort, website = excluded.website,'
                    ' bijgewerkt = now();\n\n')
    print(f'{len(regels)} bedrijven → {uit}')


if __name__ == '__main__':
    main()
