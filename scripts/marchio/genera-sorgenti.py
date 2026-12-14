# Genera le sorgenti SVG di public/brand/* (vedi docs/marchio.md). Uso: python3 scripts/marchio/genera-sorgenti.py
import os
root='public/brand'
NAVY='#172638'; TILE='#24384D'
steps=[(0,2),(1,1),(1,2),(2,0),(2,1),(2,2)]
def cells(fill):
    return ''.join(f'<rect x="{6+c*7}" y="{6+r*7}" width="6" height="6" rx="1.2" fill="{fill}"/>' for c,r in steps)
ATT_MARK=f'<path d="M8 8h16v3.2H11.4v3.4h10.2v3.2H11.4v3.4H24V24H8z" fill="#FFFFFF"/><rect x="20.6" y="13.6" width="3.4" height="1" fill="#D99A36"/><rect x="8" y="25.4" width="16" height="1.6" rx="0.8" fill="#D99A36"/>'
def svg(vb,body,w=None,h=None):
    a=f' width="{w}" height="{h}"' if w else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"{a}>{body}</svg>\n'
FONT='font-family="Geist, Inter, Helvetica, Arial, sans-serif"'
def horiz(mark_body, name, tagline, ink, sub):
    return svg('0 0 280 40', f'<g transform="translate(4 4)">{mark_body}</g><text x="46" y="19" {FONT} font-size="15" font-weight="700" fill="{ink}">{name}</text><text x="46" y="33" {FONT} font-size="10.5" fill="{sub}">{tagline}</text>',280,40)
v={
 'attuale':{'name':'EDILCONTROL','tag':'Gestionale per imprese edili',
   'chiaro':f'<rect width="32" height="32" rx="6" fill="{TILE}"/>{ATT_MARK}','scuro':f'<rect width="32" height="32" rx="6" fill="{TILE}"/>{ATT_MARK}'},
 'generico':{'name':'Gestionale Aziendale','tag':'Magazzino e cantieri',
   'chiaro':f'<rect width="32" height="32" rx="6" fill="{TILE}"/>{cells("#FFFFFF")}','scuro':cells(NAVY)},
}
for k,d in v.items():
    os.makedirs(f'{root}/{k}',exist_ok=True)
    open(f'{root}/{k}/icona-chiaro.svg','w').write(svg('0 0 32 32',d['chiaro']))
    open(f'{root}/{k}/icona-scuro.svg','w').write(svg('0 0 32 32',d['scuro']))
    # versione con testo: chiaro = per sfondi scuri (testo bianco), scuro = per sfondi chiari
    open(f'{root}/{k}/logo-orizzontale-chiaro.svg','w').write(horiz(d['chiaro'],d['name'],d['tag'],'#FFFFFF','#C3CCD7'))
    open(f'{root}/{k}/logo-orizzontale-scuro.svg','w').write(horiz(d['scuro'],d['name'],d['tag'],NAVY,'#5B6B7C'))
    # sorgenti delle icone PNG
    open(f'{root}/{k}/_any.svg','w').write(svg('0 0 32 32',d['chiaro'],512,512))
    inner = d['chiaro'] if k=='attuale' else cells('#FFFFFF')
    if k=='attuale': inner=ATT_MARK
    # a tutto campo navy, segno al 62% centrato (zona sicura maskable)
    s=0.62; off=(32-32*s)/2
    open(f'{root}/{k}/_full.svg','w').write(svg('0 0 32 32',f'<rect width="32" height="32" fill="{TILE}"/><g transform="translate({off} {off}) scale({s})">{inner}</g>',512,512))
