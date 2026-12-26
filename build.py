#!/usr/bin/env python3
"""Folds index.html, CSS and all JS modules into a single file.

Handy for web hosting: upload one file, done. The font is embedded too,
so the page loads nothing from other servers.
"""
import re, base64, pathlib, sys

base = pathlib.Path(__file__).parent
html = (base / 'index.html').read_text(encoding='utf-8')

css = (base / 'css/app.css').read_text(encoding='utf-8')
font = base64.b64encode((base / 'fonts/archivo.woff2').read_bytes()).decode()
css = css.replace('../fonts/archivo.woff2', 'data:font/woff2;base64,' + font)
html = re.sub(r'<link rel="preload" href="fonts/[^>]*>\n', '', html)
html = html.replace('<link rel="stylesheet" href="css/app.css">',
                    '<style>\n' + css + '\n</style>')

def inline(m):
    src = m.group(1)
    code = (base / src).read_text(encoding='utf-8')
    return '<script>\n/* ==== ' + src + ' ==== */\n' + code + '\n</script>'

html, n = re.subn(r'<script src="(js/[^"]+)"></script>', inline, html)

out = base / 'ausfahrt.html'
out.write_text(html, encoding='utf-8')
print(f'{out.name}: {n} Module eingebettet, {len(html)/1024:.0f} KB')
