"""Carve the misty mountain scene used at the foot of the sidebar."""
from pathlib import Path
from random import Random
from math import hypot

rand = Random(517)
u = rand.uniform
parts = []
add = parts.append
gold, ink = '#dcb977', '#092527'


def n(v):
    return str(round(v, 1)).removesuffix('.0')


def dot(x,y):
    return n(x)+' '+n(y)


def points(p):
    return ' '.join(dot(*z) for z in p)


def path(d, fill='none', color=None, width=.6, opacity=1):
    s = f' stroke="{color}" stroke-width="{width}"' if color else ''
    a = f' opacity="{opacity:g}"' if opacity != 1 else ''
    add(f'<path d="{d}" fill="{fill}"{s}{a}/>')


def use(name, x, y, sx, sy=None):
    sy = sx if sy is None else sy
    add(f'<use xlink:href="#{name}" transform="translate({dot(x,y)}) scale({sx:g} {sy:g})"/>')


def wash(name, stops):
    add(f'<linearGradient id="{name}" x2="0" y2="1">')
    for t, color, op in stops:
        add(f'<stop offset="{t}" stop-color="{color}" stop-opacity="{op}"/>')
    add('</linearGradient>')


def split(x, y, a, b, rough):
    dx, dy = a-x, b-y
    if hypot(dx,dy) < 2.8:
        return [(x,y)]
    t, d = u(.35,.65), u(-rough,rough)
    m, n = x+t*dx+d*dy, y+t*dy-d*dx
    return split(x,y,m,n,rough*.91) + split(m,n,a,b,rough*.91)


def contour(p, rough=.14):
    line = []
    for a, b in zip(p,p[1:]):
        line += split(*a,*b,rough)
    return line + [p[-1]]


def range_of_hills(p, name, edge, depth, bottom):
    line = contour(p)
    ridge = 'M' + points(line)
    path(f'{ridge}V{bottom}H{p[0][0]}Z',f'url(#{name})')
    path(ridge,'none',gold,.66,edge)
    golds, darks = '', ''
    for (x,y),(a,b) in zip(line,line[1:]):
        run, fall = u(-.6,.35)*depth, u(.22,1.16)*depth
        trace = f'M{dot(x,y)}L{dot(a,b)}l{dot(run,fall)}Z'
        if u(0,1) < .31:
            golds += trace
        else:
            darks += trace
    path(golds,gold,None,0,edge*.13)
    path(darks,ink,None,0,.18)


def fold(p, w, alpha, lines=8):
    # A series of offset contours follows each fold of the rock face.
    d = ''
    for i in range(lines):
        t = i/lines
        trace = [(x+t*w*(j+.5)/len(p)+u(-1,1),y+t*4+u(-1.1,1.1))
                 for j,(x,y) in enumerate(p)]
        d += 'M'+points(contour(trace,.11))
    path(d,'none',gold,.43,round(alpha*.86,2))


def grove(p, h, count):
    for i in range(count):
        t = (i+u(0,.97))/count*(len(p)-1)
        (x,y),(a,b) = p[int(t):int(t)+2]
        scale = round(h*u(.3,1),2)
        use('pine',x+(a-x)*(t%1), y+(b-y)*(t%1)+1, round(scale*1.12,2), scale)


def symbols():
    add('<g id="bird">')
    path('M-8-4Q-3-4 0-.4Q3-3 8-2Q3-2 0 1.9Q-3-2-8-4Z',gold)
    add('</g><g id="cloud">')
    path('M0 9H21C26 9 26 5 21 5H15C11 5 11 1 15 1H22C24-7 36-8 40-3'
         'C46-9 56-5 57 1H62C66 1 66 5 62 5H37C31 5 31 9 37 9H80'
         'M28 0C29-4 38-4 39 1H49M6 13H43M62 0H74M54 13H63',
         'none',gold,.85)
    add('</g><g id="pine">')
    path('M-2 0L0-24 2 0L3 0Z'
         'M1-27L5-25 8-22 3-21 -8-21 -4-25Z'
         'M-3-21L-11-17 -8-16 -1-17 -2-18 10-17 7-21Z'
         'M-8-15L-15-11 -6-11 -7-9 2-12 13-11 11-14 4-16Z'
         'M-1-7L-10-9 -14-6 -5-6 -7-4 0-6 10-5 9-8Z',ink)
    path('M-6-23L0-27 4-25M-9-17L-3-21M-14-11L-8-15 -4-15'
         'M7-16L11-14M-6-8L-10-9 -14-6','none',gold,.77,.41)
    add('</g><g id="spire">')
    path('M-9 0L-4-39H4L9 0Z',ink,gold,.58)
    path('M0-39V-55M-1-52H1M-2-50H2M-3-48H3','none',gold,.78)
    for level in range(5):
        y = -7-8*level
        radius = 13-level*1.2
        add(f'<g transform="translate(0,{y}) scale({radius/12:.2f},1)">')
        path('M-6 0V6M-3 0V6M0 0V6M3 0V6M6 0V6','none',gold,.76,.76)
        top = 'M-13-3Q-6-1 0-9Q6-1 13-3' if level == 4 else 'M-13-3Q-8-1-6-5H6Q8-1 13-3'
        path(top+'L8 0H-8Z',ink,gold,.76)
        path('M-12-3Q-8-1 0-1Q8-1 12-3','none',gold,.52,.87)
        add('</g>')
    path('M-11 1H11M-13 3H13','none',gold,.84)
    add('</g>')


def sky():
    add('<g opacity=".46">')
    use('cloud',-15,60,.92)
    use('cloud',154,30,.76)
    path('M172 83H195C199 83 199 80 195 80H192C188 80 188 77 192 77H199'
         'C201 72 208 72 211 75C215 72 221 74 222 77H232M190 87H211',
         'none',gold,.68)
    add('</g><g opacity=".65">')
    for x,y,s in [(94,65,.98),(118,57,-.68),(102,47,.51),(134,65,-.43)]:
        use('bird',x,y,s,abs(s))
    add('</g>')


def high_peaks():
    range_of_hills([(-12,105),(9,112),(19,108),(24,102),(35,108),(57,84),
                    (64,94),(70,91),(79,108),(86,111),(110,90),(116,94),
                    (122,90),(141,112),(154,108),(183,90),(189,101),(195,99),
                    (211,119),(232,101)],'far',.39,21,155)
    fold([(57,89),(51,107),(30,120)],18,.19)
    fold([(114,96),(121,108),(124,117)],-17,.17)
    fold([(183,94),(175,107),(163,115)],14,.16)
    range_of_hills([(-12,107),(15,123),(25,119),(33,127),(39,126),(54,111),
                    (61,109),(68,99),(74,111),(79,110),(87,133),(96,130),
                    (108,144),(119,145),(142,127),(161,143),(174,132),(181,133),
                    (205,102),(209,114),(218,111),(238,91)],'mid',.57,26,185)
    fold([(67,105),(62,119),(64,122),(49,145)],16,.26)
    fold([(68,103),(72,118),(80,132),(83,149)],-14,.19)
    fold([(53,118),(43,132),(22,143)],17,.22)
    fold([(206,107),(198,132),(188,139),(179,153)],17,.26)
    path('M0 141Q46 137 103 144Q54 142 44 149L6 151ZM73 152Q106 149 173 152L88 155Z',
         '#659285',None,0,.21)
    path('M-5 142Q43 141 73 145M89 152Q108 151 128 152',
         'none',gold,.5,.31)


def lower_valley():
    range_of_hills([(-11,131),(12,136),(28,149),(38,146),(58,161),
                    (69,160),(79,165),(94,154),(106,163),(112,161),
                    (127,166),(171,155),(218,157),(231,154)],'low',.46,14,189)
    for x,y in [(46,160),(68,166),(26,148)]:
        fold([(x,y),(x+6,y+8),(x+16,y+14)],-11,.13,5)
    d = ''
    for i in range(79):
        x, y = u(25,198), u(177,224)
        w = u(3,33)
        d += f'M{dot(x,y)}l{dot(w,-.3)} {dot(-w*.65,.9)}Z'
    path(d,gold,None,0,.32)
    add('<g opacity=".78">')
    use('spire',149,159,.85)
    add('</g>')
    grove([(90,193),(102,181),(137,160),(157,164),(176,147),(203,144),(231,123)],.58,30)
    grove([(166,167),(197,146),(225,140)],.81,15)
    range_of_hills([(70,196),(84,193),(90,185),(103,182),(120,167),(128,171),
                    (137,158),(161,158),(169,153),(173,154),(181,145),(191,151),
                    (205,136),(210,143),(232,115)],'cliff',.78,29,249)
    fold([(147,161),(131,166),(131,176),(118,188),(109,190)],29,.35,11)
    fold([(157,162),(151,175),(143,181),(139,192)],12,.27)
    fold([(169,159),(165,179),(156,186),(157,192)],16,.3)
    fold([(181,150),(174,170),(175,176),(169,190)],14,.32)
    fold([(204,140),(191,157),(192,164),(185,176)],21,.21)
    path('M57 195Q127 191 161 196Q98 197 64 199Z','#629682',None,0,.3)
    path('M79 194H144M91 198H117','none',gold,.69,.5)


def near_bank():
    grove([(-13,155),(14,166),(27,179),(40,179),(74,211),(93,215)],.65,21)
    range_of_hills([(-14,146),(10,162),(24,161),(37,182),(48,181),(53,193),
                    (70,193),(75,204),(82,202),(98,214),(115,219),(125,228),
                    (162,223),(215,192),(232,198)],'bank',.65,23,286)
    fold([(21,165),(24,185),(19,200),(25,212)],-25,.35)
    fold([(26,170),(28,187),(41,197),(48,215)],-22,.27)
    fold([(47,184),(48,198),(61,203),(66,217)],-10,.29)
    fold([(67,196),(65,201),(80,214),(83,220)],-18,.3)
    grove([(97,236),(154,205),(167,206),(184,184),(219,168),(240,170)],.78,25)
    range_of_hills([(-10,235),(10,221),(19,209),(39,215),(57,232),(63,228),
                    (84,235),(91,228),(115,228),(128,217),(139,220),(159,203),
                    (170,205),(189,181),(206,180),(220,164),(244,169)],'front',.71,35,302)
    fold([(154,209),(151,218),(134,228),(131,237)],24,.26)
    fold([(184,191),(173,203),(176,212),(164,232)],18,.28)
    fold([(196,184),(186,197),(183,209),(181,225)],23,.33)
    fold([(219,172),(203,199),(208,220),(194,238)],23,.23)
    fold([(17,214),(22,227),(28,244)],-19,.18)


add('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
    'width="224" height="265" viewBox="0 0 224 265" stroke-linejoin="round" stroke-linecap="round"><defs>')
wash('far',[(0,'#437569',.82),(.85,'#173838',0)])
wash('mid',[(0,'#427e6e',1),(.73,'#325c55',.18),(.95,'#30524c',0)])
wash('low',[(0,'#2e6057',1),(.54,'#488075',.5),(1,'#254d48',0)])
wash('cliff',[(0,'#264f46',1),(.5,'#153738',1),(.63,'#294d49',1),(.84,'#2f6152',.55)])
wash('bank',[(0,'#153334',1),(.55,'#264c45',1),(.82,'#487966',1)])
wash('front',[(0,'#092426',1),(.5,'#18413a',1),(.9,'#305448',1)])
wash('fade',[(0,'white',0),(.22,'white',.92),(.73,'white',1),(.89,'white',.6),(1,'white',0)])
add('<mask id="m"><rect width="224" height="265" fill="url(#fade)"/></mask>')
symbols()
add('</defs><g mask="url(#m)">')
sky()
high_peaks()
lower_valley()
near_bank()
add('</g></svg>')
svg = Path(__file__).resolve().parents[1]/'Web'/'hills.svg'
svg.write_text(''.join(parts),encoding='utf8')
print(f'{svg.name} {svg.stat().st_size//1024} KiB')
