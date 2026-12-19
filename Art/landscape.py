"""Regenerate the hand-composed, deterministic landscape in Web/landscape.svg."""
from pathlib import Path
from random import Random
from math import hypot

rng = Random(164)
rand = rng.uniform
out = []
emit = out.append
paper = "#f7f5ee"
ink = "#1e4340"
gold = "#e9c48a"
red = "#ab4a35"


def n(v):
    if isinstance(v, str):
        return v
    return str(round(v, 1)).removesuffix('.0').replace('-0.', '-.')


def pt(x, y):
    return f'{n(x)} {n(y)}'


def points(p):
    return ' '.join(pt(*xy) for xy in p)


def attrs(fill=None, stroke=None, width=None, opacity=1):
    return ((f' fill="{fill}"' if fill else '') +
            (f' stroke="{stroke}"' if stroke else '') +
            (f' stroke-width="{width}"' if width else '') +
            (f' opacity="{opacity:g}"' if opacity != 1 else ''))


def path(d, *args):
    emit(f'<path d="{d}"{attrs(*args)}/>')


def rect(x, y, w, h, *args):
    emit(f'<rect x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}"{attrs(*args)}/>')


def circle(x, y, r, *args):
    emit(f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(r)}"{attrs(*args)}/>')


def use(id, x, y, sx=1, sy=None, color=None, opacity=1):
    sy = sy if sy is not None else sx
    xf = f'translate({pt(x,y)})'
    if sx != 1 or sy != 1:
        xf += f' scale({sx:g} {sy:g})'
    emit(f'<use xlink:href="#{id}" transform="{xf}"{attrs(color,None,None,opacity)}/>')


def gradient(id, stops, xy='x2="0" y2="100%"'):
    emit(f'<linearGradient id="{id}" {xy}>')
    for offset, color, opacity in stops:
        emit(f'<stop offset="{offset}" stop-color="{color}" stop-opacity="{opacity}"/>')
    emit('</linearGradient>')


def mirrored(callback):
    callback()
    emit('<g transform="scale(-1 1)">')
    callback()
    emit('</g>')


def rough(p, jitter=0.19, cutoff=3):
    """Chisel the ridges down to progressively smaller, irregular rock edges."""
    def segment(x, y, u, v, spread):
        dx, dy = u-x, v-y
        if hypot(dx, dy) < cutoff:
            return [(x, y)]
        t = rand(.4, .6)
        offset = rand(-spread, spread)
        a, b = x + dx*t + dy*offset, y + dy*t - dx*offset
        return segment(x, y, a, b, spread*.89) + segment(a, b, u, v, spread*.89)
    q = []
    for a, b in zip(p, p[1:]):
        q += segment(*a, *b, jitter)
    return q + [p[-1]]


def ridge(p, wash, color, shadow=0, trees=0):
    xs = rough(p, .17, 3)
    top = 'M' + points(xs)
    path(top + f'V179H{p[0][0]}Z', f'url(#{wash})')
    path(top, 'none', color, .52, .69)
    shadow_d, needles = '', ''
    for (x, y), (u, v) in zip(xs, xs[1:]):
        if x < 100:
            continue
        if shadow and rng.random() < .48:
            dx, dy = rand(-8, 5), rand(.3, 1)*shadow
            shadow_d += f'M{pt(x,y)}l{pt(u-x,v-y)} {pt(dx,dy)}Z'
        if trees and rng.random() < .42:
            h = rand(.25,1)*trees
            needles += f'M{pt(x-1,y+.6)}l{pt(1,-h)} 1 {n(h)}Z'
    if shadow_d:
        path(shadow_d, color, None, None, .15)
    if needles:
        path(needles, color, None, None, .62)


def mountain_face(x, y, direction, height, color, opacity):
    # Tapering bundles of broken ink strokes, following folds in the rock.
    strands = ''
    for i in range(8):
        x0 = x + direction * rand(-.06, .15)
        y0 = y + rand(0, .16)*height
        strand = [(x0,y0),(x0+direction*.28, y0+height*.45),
                  (x0+direction*.55, y0+height*.54),
                  (x0+direction*rand(.75,1.25), y0+height*rand(.7,1.17))]
        strands += 'M' + points(rough(strand, .14, 4))
    path(strands, 'none', color, .42, opacity*.8)


def plant_symbols():
    # Pine boughs are repeatedly stamped at different angles like carved blocks.
    emit('<g id="bough">')
    crown = [(-17,0),(-14,-3),(-9,-3.8),(-8,-6),(-3,-7),(-1,-6),
             (1,-8),(7,-7),(10,-4),(14,-4),(17,-1),(13,0),(12,2),
             (8,1),(6,2),(0,1),(-5,2.5),(-6,1),(-17,0)]
    path('M' + points(rough(crown,.32,.95)) + 'Z')
    path('M-14-2l5-1 3 1-2 1ZM-8-4l5-2 4 1-3 1ZM1-7l4 1 3 2-6-1ZM5-3l9 1-5 1Z',
         '#e7dfaf',None,None,.3)
    emit('</g><g id="pine">')
    path('M-5 0L-3-13 -4-22 0-28 1-39 4-50 3-36 2-26 -1-21 1-13 4 0Z'
         'M-1-14L-11-17 -17-24 -8-18 -3-18ZM-3-22L11-27 21-34 13-26 0-20Z'
         'M0-28L-10-31 -17-35 -8-32 1-31ZM1-40L-10-44 3-42Z')
    for x,y,s in [(-17,-24,.51),(16,-29,.45),(-14,-34,.55),(11,-37,.55),
                  (2,-31,.45),(-6,-43,.62),(4,-49,.45),(-7,-20,.4)]:
        use('bough', x, y, s)
    emit('</g>')


def grove(p, color, size, count):
    for i in range(count):
        t = (i + rng.random()) / count * (len(p)-1)
        (x,y), (u,v) = p[int(t):int(t)+2]
        s = size * rand(.35, 1)
        use('pine', x+(u-x)*(t%1), y+(v-y)*(t%1)+2,
            round(s*rng.choice([-1,1]),2), round(s,2), color)


def sky():
    circle(496, 44, 27, 'url(#sun)')
    # Slender gilded cloud ribbons, open to the surrounding sky.
    path('M422 52h40c4 0 4-3 0-3h-10c-5 0-5-4 0-4h7c5-10 24-10 28 0h19'
         'M442 56h34c4 0 4-3 0-3h-6c-3 0-3-3 0-3h17M519 61h42c5 0 5-4 0-4h-12'
         'M274 65h34c3 0 4-3 0-3h-8c-4 0-4-3 0-3h8c4-9 17-7 20-2h23'
         'M723 27h33c5 0 4-4 0-4h-7c-4 0-4-4 0-4h11c5-9 20-9 26-2h23'
         'M741 31h26c4 0 4-3 0-3h-3c-3 0-3-3 0-3h25',
         'none','#c89754',.73,.66)
    path('M450 58h46c5 0 5-4 0-4h-10c-3 0-3-3 0-3h18M490 64h30M472 43h25',
         'none',paper,.9,.72)
    emit('<defs><g id="bird">')
    path('M-11-6Q-5-6 0-.8Q4-3 10-2Q3-1 1 1L0 2-1 1Q-3-3-11-6Z')
    emit('</g></defs>')
    for x,y,s in [(345,32,.68),(379,42,-.83),(397,25,-.5),(321,40,.37),(411,35,-.38)]:
        use('bird',x,y,s,abs(s),ink,.9)


def peaks():
    ridge([(20,124),(132,103),(170,86),(183,90),(204,77),(215,84),(245,68),
           (268,80),(292,76),(318,85),(345,78),(367,88),(407,61),(418,64),
           (436,47),(453,64),(465,61),(484,81),(542,66),(563,44),(575,56),
           (600,46),(618,69),(702,86),(744,68),(790,44),(819,32),(864,66)],
          'far','#869f95')
    path('M436 48L434 58L427 70L394 82L417 67ZM563 45L546 68L541 67Z',
         '#6c9486',None,None,.15)
    ridge([(32,123),(98,107),(129,101),(151,90),(193,101),(231,82),(258,71),
           (268,60),(286,71),(300,70),(328,95),(338,92),(371,101),(424,78),
           (452,75),(479,89),(516,77),(547,61),(558,73),(586,57),(620,91),
           (699,80),(735,54),(762,62),(773,49),(786,69),(835,42),(870,36)],
          'mid','#688883',11,2)
    mountain_face(266,64,-22,28,'#51726c',.23)
    mountain_face(548,67,-22,24,'#51726c',.23)
    path('M268 61L262 77L246 92L251 80ZM542 68L539 82L511 90L531 75Z',
         '#497468',None,None,.22)
    # Horizontal bands of mist clinging to the valleys.
    path('M132 101Q269 95 389 102Q218 101 215 107ZM449 87Q530 84 590 81L522 89Z',
         paper,None,None,.7)
    ridge([(3,126),(145,115),(169,109),(193,110),(211,96),(241,112),(264,102),
           (275,98),(304,99),(317,91),(331,94),(343,82),(355,79),(369,63),
           (380,81),(391,89),(415,98),(429,103),(444,100),(457,109),(475,110),
           (496,97),(524,92),(541,86),(562,88),(575,70),(620,101),
           (738,91),(759,71),(774,79),(796,57),(808,73),(821,52),(833,51),(870,23)],
          'near','#48756e',19,3.6)
    path('M369 63L368 78L366 83L369 92L336 107L356 89L361 83Z'
         'M350 82L346 91L333 101L323 102ZM377 82L379 95L411 101L388 94Z',
         '#2f6259',None,None,.26)
    for x,y,w,h in [(369,68,-12,30),(355,82,-18,21),(379,85,17,12),
                    (363,80,-15,23),(525,94,-20,14),(798,60,-17,21)]:
        mountain_face(x,y,w,h,'#315a57',.35)


def water():
    d = ''
    for _ in range(97):
        x, y = rand(90, 572), rand(111, 157)
        w = rand(5,48)
        d += f'M{pt(x,y)}l{pt(w,-.3)} {pt(-w*.6,.8)}Z'
    path(d,'#688f84',None,None,.36)
    # River skiff with a reed awning and one boatman.
    emit('<defs><g id="boat">')
    path('M-18-2Q-7 .2 17-2L13 .7H-14ZM-6-2Q-5-7-2-7H4Q7-7 8-2Z'
         'M-10-2L-9-7 -11-8 -7-8 -9-7 -8-2Z',ink)
    path('M-16 0L-9-6M-2-7Q0-6 0-2M3-7Q5-6 5-2','none',ink,.58)
    path('M-2-7Q0-6 0-2M3-7Q5-6 5-2','none',paper,.45)
    path('M-19 2h40l-31 1M0 4h16l-10 1',ink,None,None,.45)
    emit('</g></defs>')
    use('boat', 331, 133, .84)
    use('boat', 405, 120, -.47, .47, None, .73)


def components():
    # Top and lower roof share the same mouldings and swept, gilded corners.
    emit('<g id="hip">'
         '<path d="M0 20H42Q54 37 88 42L76 55H0Z" fill="url(#tile)"/>')
    path('M0 55H66Q77 54 87 44L86 41H0Z', '#1e3934')
    path('M0 19H42Q54 37 88 42Q68 51 0 49Z','url(#tile)')
    d, light = '', ''
    for i in range(38):
        t = (i+.22)/38
        x0, x1 = 42*t, 87*t
        y1 = 49-7*t**6
        d += f'M{pt(x0,20)}Q{pt(x0+(x1-x0)*.26,39-4*t)} {pt(x1,y1)}'
        if i % 2 == 0:
            light += f'M{pt(x0,20)}Q{pt(x0+(x1-x0)*.26+1,39-4*t)} {pt(x1+1,y1)}'
    path(d,'none','#102f31',.6,.9)
    path(light,'none','#b7cbb3',.56,.56)
    path('M0 19H42Q56 37 88 42M0 49Q65 50 88 42M0 52Q68 53 88 43',
         'none',ink,1.7)
    path('M0 18H42Q56 37 88 42M0 49Q65 50 88 42M0 52Q68 53 88 43',
         'none',gold,.84)
    path('M0 20H41Q52 39 84 43M0 47Q60 48 84 42',
         'none','#ae8854',.73)
    path('M42 19Q53 31 61 34Q80 40 90 37L88 42Q55 36 42 19Z',ink)
    path('M48 24Q67 39 89 38L92 34Q92 39 88 42Q55 35 48 24Z',
         gold,ink,.6)
    # Ridge-end ornaments and procession of tiny roof beasts.
    path('M0 17H38L42 15Q47 16 47 12Q50 16 45 19L47 21L41 19H0Z',
         gold,ink,.75)
    path('M43 17L47 10Q49 14 46 17ZM89 40L94 34L90 36L89 30Q91 37 84 36Z',
         ink)
    path('M50 26l1-4 1 2 2 1-1 3M56 31l1-4 2 1 1 4M63 34l1-4 2 2 1 3'
         'M70 36l1-4 2 1 1 4M78 37l1-4 2 1 1 4',ink)
    path('M42 17L47 13M88 38L91 36M51 25L52 26M58 30L58 29M65 33L65 32M72 36L72 34M80 37L80 35',
         'none',gold,.7)
    # Brackets and shadow below the eaves.
    d = ''
    for i in range(20):
        x = i*3.87
        y = 53.4-3.9*(x/77)**5
        d += f'M{pt(x,y)}l2-.1-.7 1.3h-1Z'
    path(d,'#e1ad72')
    emit('</g><g id="roof">')
    mirrored(lambda: use('hip',0,0))
    path('M-2 17L0 12L2 17Z', gold,ink,.6)
    emit('</g><g id="bay">')
    rect(-8,0,16,26,'#602f26')
    rect(-7,0,14,24,'#953e2e')
    rect(-6,8,12,11,'#50382a')
    rect(-5.4,9,10.8,9,'#6e342a',gold,.35)
    path('M-4 9v9M-2 9v9M0 9v9M2 9v9M4 9v9M-5 11h10M-5 13h10M-5 15h10',
         'none',gold,.36,.88)
    path('M0 8v16M-7 20h14','none',gold,.56)
    rect(-9,3,2.5,22,'#bd5236',ink,.45)
    rect(-8.6,4,.6,20,'#ed9a68')
    rect(-9.2,23,3,2,'#382f27')
    rect(-9.2,0,16,5.5,'#264335')
    path('M-9 4.8H7M-9 1H7','none',gold,.62)
    path('M-5 2.8L0 1.5L5 2.8L0 4Z','#7c9c87')
    path('M-11 0H-4L-7 5H-9Z',gold,ink,.45)
    emit('</g><g id="hall">')
    rect(-70,48,140,61,'#61281f')
    for x in range(-64,65,16):
        use('bay',x,52,.92,.82)
        use('bay',x,82)
    rect(71,86,2,21,red,ink,.46)
    rect(-74,59,148,3,ink)
    use('roof',0,48,1.1,.63)
    use('roof',0,0)
    rect(-6,83,12,8,'#183332',gold,.8)
    path('M-3 85v3M0 85v3M3 85v3','none',gold,1)
    rect(-73,107,146,3,'#3d3930')
    path('M-72 108H72','none',gold,.86)
    emit('</g><g id="rail">')
    rect(0,0,10,2,'#75867a')
    path('M0 0V-5H10V0M3-1V-4M7-1V-4','none','#657369',1.7)
    path('M0 0V-5H10V0M3-1V-4M7-1V-4','none','#f3efce',.84)
    rect(-.8,-7,1.6,8,'#f1ebd0','#526057',.4)
    circle(0,-7.5,1.3,'#f9efce','#677970',.46)
    emit('</g>')


def terrace(y,w):
    rect(-w+2,y,2*w-4,12,'#8e8c77',ink,.6)
    rect(-w+1,y+1,2*w-2,2,'#696859')
    rect(-w,y-1,2*w,2,'#ebe4c7','#46574f',.5)
    for i in range(-w,w,10):
        use('rail',i,y-2)


def palace():
    emit('<g transform="translate(653 1)">')
    # Low side wings, receding into mist.
    for x in [-113,112]:
        use('hall',x,73,.4,.37)
    use('hall',0,0)
    terrace(111,80)
    terrace(121,90)
    terrace(131,100)
    path('M-20 109H20L35 146H-35Z','#e3d6b7',ink,.6)
    d = ''
    for i in range(17):
        w = 19+i*.84
        d += f'M{pt(-w,110.5+i*2)}h{n(w*2)}'
    path(d,'none','#807969',.92)
    path('M-3 109H3L6 146H-6ZM16 109H20L35 146H30ZM-16 109H-20L-35 146H-30Z',
         '#ede2c2','#91806d',.75)
    emit('</g>')


def foreground():
    grove([(405,150),(485,123),(528,110),(548,114),(583,125),(607,144)],
          '#41635b',.49,32)
    grove([(708,138),(747,110),(775,105),(830,87),(880,100)],
          '#41635b',.6,27)
    ridge([(310,157),(396,149),(424,135),(442,136),(452,131),(483,127),
           (499,113),(514,119),(524,111),(555,117),(564,123),(590,126),
           (610,139),(642,145),(653,149),(674,145),(684,135),(704,136),
           (746,115),(775,113),(808,93),(837,99),(862,75)],
          'hill','#27544d',20,4)
    for x,y,w,h in [(492,124,-16,15),(526,117,-16,23),(507,123,-12,17),
                    (758,116,-21,19),(808,97,-20,24),(856,85,-26,36)]:
        mountain_face(x,y,w,h,'#1b443f',.5)
    grove([(192,166),(231,139),(264,149),(306,152),(323,160)],'#4f776d',.47,16)
    ridge([(6,162),(138,152),(205,137),(218,145),(242,134),(257,141),(285,145),
           (294,152),(330,156),(397,165)],'hill','#355d56',14,3)
    grove([(472,154),(512,145),(543,134),(593,149),(607,159)],'#1c453d',.5,16)
    grove([(706,148),(767,124),(797,135),(841,115),(866,99)],'#1c453d',.64,19)
    use('pine',550,136,.91,.93,'#244e43')
    use('pine',495,137,-.68,.68,'#244e43')
    use('pine',780,126,.97,1.07,'#244e43')
    # A wind-swept old pine frames the right edge.
    path('M869 126L853 112L836 101L829 83L818 74L814 60L815 50L810 40L801 34'
         'L814 38L822 53L821 63L828 72L836 77L840 87L845 92L858 95L869 99Z'
         'M832 82L814 80L788 69L795 69L815 76L828 76Z'
         'M834 84L851 79L856 68L868 64L868 70L861 73L855 83L838 91Z'
         'M818 60L835 50L840 41L852 37L842 43L837 54L819 65Z'
         'M819 61L806 61L785 47L797 51L805 57L818 56Z','#193b32')
    path('M841 97L834 81L824 73L817 62L818 54M842 95L853 103L860 105M834 85L836 93',
         'none','#a29068',.93,.78)
    for x,y,s in [(813,33,1.22),(789,41,.85),(831,42,1.23),(838,50,.62),
                  (801,49,.93),(854,33,.84),(785,64,.65),(800,70,.98),
                  (812,62,.65),(864,67,1.07),(845,76,.73),(828,72,.92),
                  (812,81,.5),(785,55,.54),(822,96,.84),(855,88,.77)]:
        use('bough',x,y,s,round(s*1.15,2),'#1d473e')
    ridge([(348,179),(435,156),(446,157),(493,146),(520,136),(543,144),
           (572,136),(609,153),(636,149),(677,158),(692,150),(735,137),
           (767,139),(809,117),(825,121),(850,107),(888,120)],
          'bank','#153d36',20,5)
    path('M744 139L735 151L707 158ZM815 122L808 137L782 145Z'
         'M850 111L842 124L828 127ZM522 139L508 154L493 153Z',
         '#86a898',None,None,.24)
    for x,y,w,h in [(815,122,-24,21),(850,111,-18,16),(522,139,-20,12),
                    (743,139,-16,8)]:
        mountain_face(x,y,w,h,'#88a296',.32)


emit('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
     'width="860" height="164" viewBox="0 0 860 164" stroke-linejoin="round" stroke-linecap="round"><defs>')
gradient('mist', [(0,'white',0),(.2,'white',.35),(.4,'white',1)], 'x2="100%" y2="0"')
gradient('fade', [(0,'white',1),(.74,'white',1),(.87,'white',.8),(1,'white',0)])
for name in ['mist','fade']:
    emit(f'<mask id="m{name}"><rect width="860" height="164" fill="url(#{name})"/></mask>')
gradient('sun', [(0,'#bf4b34',.89),(.68,'#df7e56',.85),(1,'#e9ab79',.4)])
gradient('far', [(0,'#95afa4',.64),(.55,'#cbd3c1',.25),(1,paper,.1)])
gradient('mid', [(0,'#61867f',.82),(.52,'#b9c7af',.49),(.7,paper,0)])
gradient('near', [(0,'#3d6e6c',.97),(.34,'#71958a',.84),(.59,'#d3d8c6',.38),(.7,paper,0)])
gradient('hill', [(0,'#2c5952',1),(.72,'#719086',1),(1,paper,.2)])
gradient('bank', [(0,'#143c34',1),(.82,'#356459',1),(1,paper,.3)])
gradient('tile', [(0,'#194036',1),(.73,'#34756d',1),(1,'#18443e',1)])
plant_symbols()
components()
emit('</defs><g mask="url(#mmist)"><g mask="url(#mfade)">')
sky()
peaks()
water()
palace()
foreground()
emit('</g></g></svg>')
target = Path(__file__).resolve().parents[1] / 'Web' / 'landscape.svg'
target.write_text(''.join(out), encoding='utf8')
print(f'{target.name} {target.stat().st_size // 1024} KiB')
