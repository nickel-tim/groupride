"""Downloads the raw map data of every resort in resorts.json into ski/tools/raw.
OpenStreetMap via Overpass (ODbL) and terrain heights (Mapzen/Tilezen "terrarium" tiles, AWS Open Data).
Only the Python standard library; the app's map files are made from this by build_map.py."""
import json, math, pathlib, time, urllib.parse, urllib.request

HERE = pathlib.Path(__file__).resolve().parent; RAW = HERE / 'raw'; RAW.mkdir(exist_ok=True)
SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
UA = {'User-Agent': 'gruppenausfahrt-ski-map/1.0 (https://github.com/nickel-tim/groupride)'}
Q = '''[out:json][timeout:120][bbox:%s];
(way[aerialway];node[aerialway=station];way[railway=funicular];
 nwr["piste:type"~"downhill|connection|snow_park"];);
out body geom qt;
(nwr[tourism~"^(alpine_hut|chalet)$"];nwr[amenity~"^(restaurant|cafe|bar|pub|fast_food|biergarten)$"];nwr[emergency~"mountain_rescue|first_aid"];);
out center tags qt;
(node[natural=peak];node[place~"^(town|village|hamlet)$"];);
out qt;
(way[highway~"^(trunk|primary|secondary)$"];way[railway=rail];way[waterway=river];);
out tags geom qt;'''

def overpass(q):
    for i in range(9):
        url = SERVERS[i % len(SERVERS)]
        try:
            r = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers=UA)
            d = json.load(urllib.request.urlopen(r, timeout=180))
            if d.get('elements'): print(url, len(d['elements']), d.get('remark', '')); return d
        except Exception as e: print(url, e)
        time.sleep(15)
    raise SystemExit('Overpass nicht erreichbar')

def tile(lat, lon, z):
    n = 2 ** z; return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

for key, r in json.loads((HERE / 'resorts.json').read_text()).items():
    s, w, n, e = r['bbox']
    d = overpass(Q % ','.join(map(str, r['bbox'])))
    (RAW / (key + '.json')).write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    z = 12; x0, y0 = tile(n, w, z); x1, y1 = tile(s, e, z)
    for x in range(int(x0), int(x1) + 1):
        for y in range(int(y0), int(y1) + 1):
            u = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png' % (z, x, y)
            (RAW / ('h_%d_%d_%d.png' % (z, x, y))).write_bytes(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read())
    print(key, 'ok')
