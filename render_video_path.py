from pathlib import Path
from html import escape

OUT = Path('/home/user/Doubao/chats/38454969724372226')
W, H = 1520, 1060
s = []
def add(x): s.append(x)
def T(x,y,t,size=20,fill='#dbe7f7',w=400,anchor='start'):
    add(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" font-weight="{w}" text-anchor="{anchor}">{escape(t)}</text>')
def L(x1,y1,x2,y2,c='#4b6a8f',wd=1.4,op=1,dash=''):
    add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{c}" stroke-width="{wd}" opacity="{op}" {dash}/>')
def C(x,y,r,fill,stroke='#cfe0f7',sw=1.2):
    add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>')
def R(x,y,w,h,fill,stroke='none',rx=16,dash=''):
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" {dash}/>')

GOLD='#f2b94b'; TEAL='#3fd0b6'; BLUE='#6fa3ea'; DEEP='#41679c'; OR='#ff8f52'

add(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">')
add(f'<rect width="{W}" height="{H}" fill="#080f1c"/>')
add('<style>text{font-family:"Noto Sans CJK SC","Microsoft YaHei",sans-serif}</style>')
T(44,58,'叶子 A 发视频 → 叶子 B 看完整视频：一条 V 形路径',35,'#f4f8fd',700)
T(44,96,'50 人 · fanout 3 · A 在第 4 层、B 在另一支路第 4 层 · 中间隔着 6 跳',19,'#8ea4bf')
R(36,120,1000,890,'#0d1726','#223652',20)
R(1056,120,428,890,'#0d1726','#223652',20)
T(64,164,'实际路径（每块 12KB 都走这一条）',23,'#eaf2ff',650)
T(1080,164,'帧序列与账',23,'#eaf2ff',650)

host=(520,205); shadow=(620,205)
l1=[(300,330),(520,330),(740,330)]
l2y=455
l2=[[220,300,380],[440,520,600],[660,740,820]]
l3y=580; l4y=700

# 树边（完整画两条支路，其余用淡带表示）
for x in (300,520,740): L(host[0],host[1]+26,x,330,'#4a6a92',1.5,0.85)
for gi,g in enumerate(l2):
    px=l1[gi][0]
    for x in g: L(px,345,x,l2y-18,'#4a6a92',1.35,0.7)

# A 支路：l2[0][0]=220
for x in (150,220,290): L(220,l2y+18,x,l3y-14,'#4a6a92',1.2,0.6)
L(220,l3y+12,220,l4y-16,'#4a6a92',1.2,0.6)
# B 支路：l2[2][2]=820
for x in (750,820,890): L(820,l2y+18,x,l3y-14,'#4a6a92',1.2,0.6)
L(820,l3y+12,820,l4y-16,'#4a6a92',1.2,0.6)

# 其余节点的淡带
R(330,556,400,50,'#111d2c','#24374f',10)
T(530,588,'第 3 层其余 21 人 · 只转发不落块',15,'#5f7896',500,'middle')
R(400,676,240,48,'#111d2c','#24374f',10)
T(520,706,'第 4 层其余 8 人',15,'#5f7896',500,'middle')

# V 形路径
path=[(150,700),(150,580),(220,455),(300,330),(520,205),(740,330),(820,455),(820,580),(820,700)]
for i in range(len(path)-1):
    x1,y1=path[i]; x2,y2=path[i+1]
    L(x1,y1,x2,y2,'#ff8f52',4.2,0.95)

# 跳号
for i in range(len(path)-1):
    x1,y1=path[i]; x2,y2=path[i+1]
    mx,my=(x1+x2)/2,(y1+y2)/2
    C(mx,my,13,'#2a1408','#ff8f52',1.6)
    T(mx,my+5,str(i+1),13,'#ffc79f',700,'middle')

# 节点
C(*host,25,GOLD,'#ffe9b8',2); T(host[0],host[1]+7,'房',20,'#1b2130',700,'middle')
C(*shadow,21,TEAL,'#b8fff2',2); T(shadow[0],shadow[1]+6,'影',17,'#0f2620',700,'middle')
L(host[0]+25,host[1],shadow[0]-21,shadow[1],'#ffffff',1.4,0.5,'stroke-dasharray="6 5"')
for i,(x,y) in enumerate(l1):
    C(x,y,18,BLUE,'#cfe0f7',1.5); T(x,y+5,str(i+1),13,'#0e1b2c',700,'middle')
for g in l2:
    for x in g: C(x,l2y,13,BLUE,'#bcd2f2',1.3)
# A 支路 l3
for x in (150,220,290): C(x,l3y,10,DEEP,'#9fbde6',1)
# B 支路 l3
for x in (750,820,890): C(x,l3y,10,DEEP,'#9fbde6',1)
C(150,l4y,15,OR,'#ffd4bf',2); T(150,l4y+5,'A',15,'#3a1206',700,'middle')
C(820,l4y,15,OR,'#ffd4bf',2); T(820,l4y+5,'B',15,'#3a1206',700,'middle')

T(150,748,'发视频',15,'#ffb68c',600,'middle')
T(820,748,'看视频',15,'#ffb68c',600,'middle')
T(56,336,'第 1 层',14,'#6f88a6',500)
T(56,461,'第 2 层',14,'#6f88a6',500)
T(56,586,'第 3 层',14,'#6f88a6',500)
T(56,706,'第 4 层',14,'#6f88a6',500)

# 图注
T(64,790,'上行 4 跳：A → 父 → 祖父 → 曾祖 → 房主',17,'#d8a184',500)
T(64,822,'下行 4 跳：房主 → 曾祖 → 祖父 → 父 → B',17,'#d8a184',500)
T(64,866,'每块都完整走一遍这 8 跳；沿途节点只转发、不缓存，',17,'#8ea4bf')
T(64,896,'所以中间 6 个人手里没有副本，下一个要看的人还得再走一遍。',17,'#8ea4bf')
T(64,940,'A 与 B 之间没有直连，也从不尝试直连——房主是唯一的汇合点。',17,'#ff9f6e',600)

# 右栏
rows=[('视频大小','20 MB','#f4f8fd'),('分块','12 KB × 1707','#eaf2ff'),
      ('每块跳数','8','#ffb68c'),('线上总流量','约 160 MB','#ff8f52'),
      ('房主上下行','各 20 MB','#f2b94b'),('中间节点缓存','0','#8ea4bf')]
y=210
for k,v,c in rows:
    T(1084,y,k,18,'#93a7bf')
    T(1452,y,v,22,c,700,'end')
    y+=46
L(1084,478,1452,478,'#26384f',1.2)

T(1084,516,'为什么是 V 形',19,'#eaf2ff',650)
T(1084,550,'A 发往 B 时 nextHop 算不出路：',16,'#a9bad0')
T(1084,578,'B 在另一支路，只能往上交给父节点，',16,'#a9bad0')
T(1084,606,'一路爬到房主；房主再从 pmap 找到',16,'#a9bad0')
T(1084,634,'B 那条支路的入口，往下扇。',16,'#a9bad0')

R(1080,660,380,150,'#251d20','#6d443d',12)
T(1100,694,'代价',18,'#ffc2a6',700)
T(1100,726,'20MB 视频在线上跑掉 160MB，',16,'#e7c2b6')
T(1100,754,'8 倍放大；房主是必经点，',16,'#e7c2b6')
T(1100,782,'它的上下行就是端到端速度上限。',16,'#e7c2b6')

R(1080,828,380,140,'#132a26','#2f6b5e',12)
T(1100,862,'10 个人同时点开',18,TEAL,700)
T(1100,894,'房主上下行各 200MB，',16,'#a9d8ce')
T(1100,922,'且 10 次拉取请求各泛洪一遍全房。',16,'#a9d8ce')

T(44,1046,'注：`file-pull` 不带 to，逐跳泛洪全树；首个 `file-begin(pull:1)` 到达 B 后立刻 `pull-stop`，其余源退出，所以多源实际退化成单源。',17,'#93a7bf')
add('</svg>')
(OUT/'叶子视频链路.svg').write_text('\n'.join(s),encoding='utf-8')
print('ok')
