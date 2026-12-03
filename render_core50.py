from pathlib import Path
from html import escape

OUT = Path('/home/user/Doubao/chats/38454969724372226')
W, H = 1640, 1150
svg = []
def add(x): svg.append(x)
def text(x,y,s,size=22,fill='#dbe7f7',weight=400,anchor='start'):
    add(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}">{escape(s)}</text>')
def line(x1,y1,x2,y2,stroke='#4b6a8f',width=1.4,dash='',op=1):
    add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{width}" opacity="{op}" {dash}/>')
def curve(x1,y1,x2,y2,cx,cy,stroke,width,op=1):
    add(f'<path d="M {x1} {y1} Q {cx} {cy} {x2} {y2}" fill="none" stroke="{stroke}" stroke-width="{width}" opacity="{op}"/>')
def circle(x,y,r,fill,stroke='#cfe0f7',sw=1.1):
    add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')
def rect(x,y,w,h,fill,stroke='none',rx=16,dash=''):
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" {dash}/>')

GOLD='#f2b94b'; TEAL='#3fd0b6'; BLUE='#6fa3ea'; DEEP='#41679c'; ORANGE='#e8875c'

add(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">')
add(f'<rect width="{W}" height="{H}" fill="#080f1c"/>')
add('<style>text{font-family:"Noto Sans CJK SC","Microsoft YaHei",sans-serif}</style>')
text(44,56,'50 人在线 · 核心层取前两层',37,'#f4f8fd',700)
text(44,96,'fanout 3 · 核心 12 人（第 1 层 3 + 第 2 层 9）· 影子示例在第 1 层',20,'#8ea4bf')
rect(36,120,1124,950,'#0d1726','#223652',20)
rect(1180,120,420,950,'#0d1726','#223652',20)
text(64,164,'连接拓扑',24,'#eaf2ff',650)
text(1208,164,'连接数',24,'#eaf2ff',650)

host=(540,254); shadow=(650,254)
l1x=[330,594,858]; l1y=402
l2y=550
l2x=[212+i*88 for i in range(9)]
l3y=714; l4y=866

rect(104,180,824,432,'#10253d','#6b8fc4',18,'stroke-width="1.6" stroke-dasharray="9 7"')
text(126,208,'核心层 · 第 1 层 + 第 2 层，共 12 人',18,'#a7c8f2',650)

for x in l1x: line(host[0],host[1]+26,x,l1y-21,'#5b7fa8',1.6,'',0.9)
for i,x in enumerate(l2x):
    p=l1x[i//3]; line(p,l1y+21,x,l2y-15,'#5b7fa8',1.4,'',0.9)

l3=[]
for i,x in enumerate(l2x):
    for dx in (-20,0,20): l3.append((x+dx,l3y,i))
for x,y,pi in l3:
    line(l2x[pi],l2y+15,x,y-9,'#5b7fa8',1.05,'',0.75)

l4=[(l3[i][0],l4y) for i in range(10)]
for i,(x,y) in enumerate(l4):
    px,py,_=l3[i]; line(px,py+9,x,y-12,ORANGE,1.5,'',0.95)

core=[(x,l1y) for x in l1x]+[(x,l2y) for x in l2x]
for i,(x,y) in enumerate(core):
    curve(host[0]-6,host[1]+24,x-2,y-11,host[0]-64-i*3,(host[1]+y)/2,GOLD,1.1,0.5)
    curve(shadow[0]+6,shadow[1]+24,x+2,y-11,shadow[0]+64+i*3,(shadow[1]+y)/2,TEAL,1.1,0.42)
line(host[0]+26,host[1],shadow[0]-24,shadow[1],'#ffffff',1.8,'stroke-dasharray="7 6"',0.85)

circle(*host,26,GOLD,'#ffe9b8',2); text(host[0],host[1]+7,'房',21,'#1b2130',700,'middle')
circle(*shadow,24,TEAL,'#b8fff2',2); text(shadow[0],shadow[1]+7,'影',20,'#0f2620',700,'middle')
for i,x in enumerate(l1x):
    circle(x,l1y,21,BLUE,'#cfe0f7',1.6); text(x,l1y+6,str(i+1),15,'#0e1b2c',700,'middle')
for i,x in enumerate(l2x):
    circle(x,l2y,16,BLUE,'#bcd2f2',1.4); text(x,l2y+5,str(i+1),12,'#0e1b2c',700,'middle')
for x,y,_ in l3: circle(x,y,9.5,DEEP,'#9fbde6',1)
for x,y in l4: circle(x,y,12,ORANGE,'#ffd4bf',1.5)

text(946,407,'第 1 层 · 3 人',17,'#8ea4bf',500)
text(946,555,'第 2 层 · 9 人',17,'#8ea4bf',500)
text(150,690,'第 3 层 · 27 人（核心外）',18,'#9fb8d8',550)
text(500,846,'第 4 层 · 10 人（叶子）',18,ORANGE,550)

text(594,918,'金色 / 青色细线 = 房主与影子各自到 12 个核心成员的一条备用边',18,'#c8b585',500,'middle')
text(594,954,'两者平行绘制；与树边重合时复用同一条物理连接，不额外建连',18,'#8ea4bf',500,'middle')
text(594,990,'橙色只挂在树上：核心外成员没有直达双中心的路径',18,'#d8a184',500,'middle')
text(594,1026,'第 3、4 层共 37 人，按 fanout 3 逐级转发；核心成员之间不两两互连',17,'#7e94ae',400,'middle')

text(1208,206,'总人数',19,'#8ea4bf'); text(1568,206,'50',24,'#f4f8fd',700,'end')
text(1208,252,'核心层',19,'#8ea4bf'); text(1568,252,'12',24,GOLD,700,'end')
text(1208,298,'核心外',19,'#8ea4bf'); text(1568,298,'37',24,ORANGE,700,'end')
line(1208,326,1572,326,'#26384f',1.2)
text(1208,366,'树形边',19,'#a9bad0'); text(1568,366,'49',23,'#eaf2ff',650,'end')
text(1208,408,'房主物理连接',19,'#a9bad0'); text(1568,408,'13',27,GOLD,700,'end')
text(1208,450,'影子物理连接',19,'#a9bad0'); text(1568,450,'13',27,TEAL,700,'end')
text(1208,492,'核心成员',19,'#a9bad0'); text(1568,492,'4–6',22,'#eaf2ff',650,'end')
text(1208,534,'第 3 层成员',19,'#a9bad0'); text(1568,534,'1–4',22,'#eaf2ff',650,'end')
text(1208,576,'第 4 层成员',19,'#a9bad0'); text(1568,576,'1',22,ORANGE,650,'end')
line(1208,604,1572,604,'#26384f',1.2)
text(1208,644,'全房物理连接',19,'#a9bad0'); text(1568,644,'约 61',25,'#f4f8fd',700,'end')
text(1208,674,'（树 49 + 影子备用约 12）',15,'#7e94ae')

rect(1204,700,372,140,'#132a26','#2f6b5e',12)
text(1224,734,'核心降档的收益',19,TEAL,700)
text(1224,768,'房主从 39 条直连降到 13 条，',17,'#a9d8ce')
text(1224,796,'影子同样；50 人时双中心',17,'#a9d8ce')
text(1224,824,'不必各扛近 40 条连接。',17,'#a9d8ce')

rect(1204,858,372,124,'#251d20','#6d443d',12)
text(1224,892,'代价',19,'#ffc2a6',700)
text(1224,925,'第 3 层起没有直达双中心',17,'#e7c2b6')
text(1224,953,'的路径，多 1–2 跳。',17,'#e7c2b6')

text(1208,1012,'核心满 12 人后有人离开不补位：',16,'#7e94ae')
text(1208,1038,'补位要两条新边，抖动不值得。',16,'#7e94ae')

text(44,1108,'注：当前房间上限仍是 15 人，这是 50 人拓扑推演；核心深度已改为固定两层。',20,'#93a7bf',500)
add('</svg>')
(OUT/'五十人连接拓扑.svg').write_text('\n'.join(svg),encoding='utf-8')
print('svg ok')
