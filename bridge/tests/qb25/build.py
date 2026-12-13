# QuacksBlox intro, 2.5D: flat illustrated SVG layers spread in depth, camera drift for parallax.
import json, sys
N="#14213D"; B=[0.34,1.56,0.64,1]
def k(*pts):
    out=[]
    for p in pts:
        d={"t":p[0],"v":p[1]}
        if len(p)>2:
            if isinstance(p[2],list): d["ease"]="bezier"; d["bezier"]=p[2]
            else: d["ease"]=p[2]
        out.append(d)
    return out
def svg(w,h,body,scale=1.0,vw=None,vh=None):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {vw or w} {vh or h}">{body}</svg>'
# ---------- duck (drawn on 560x600, shown at 0.9) ----------
DG='''<defs><linearGradient id="yb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE766"/><stop offset="1" stop-color="#FFB41F"/></linearGradient>
<linearGradient id="yh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFEC80"/><stop offset="1" stop-color="#FFC22E"/></linearGradient>
<linearGradient id="ob" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFA142"/><stop offset="1" stop-color="#F26A0F"/></linearGradient>
<linearGradient id="hs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2E4C8F"/><stop offset="1" stop-color="#14213D"/></linearGradient></defs>'''
S=f'stroke="{N}" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"'
duck_body=f'''{DG}
<path d="M120 300 Q40 250 48 330 Q55 380 120 392 Z" fill="url(#yb)" {S}/>
<rect x="150" y="530" width="70" height="40" rx="18" fill="url(#ob)" {S}/>
<rect x="290" y="530" width="70" height="40" rx="18" fill="url(#ob)" {S}/>
<rect x="80" y="290" width="370" height="255" rx="78" fill="url(#yb)" {S}/>
<path d="M110 470 Q260 545 420 470 L420 490 Q400 535 330 538 L160 538 Q105 530 100 490 Z" fill="#F29A10" opacity="0.45"/>
<path d="M175 375 Q250 360 330 390 Q350 450 290 478 Q215 492 172 450 Q150 410 175 375 Z" fill="#FFE98A" {S}/>
<path d="M200 412 Q245 420 290 410" fill="none" stroke="#F2A516" stroke-width="7" stroke-linecap="round"/>
<rect x="215" y="60" width="260" height="255" rx="86" fill="url(#yh)" {S}/>
<path d="M250 105 Q262 82 300 78" fill="none" stroke="#FFFBE0" stroke-width="14" stroke-linecap="round" opacity="0.9"/>
<path d="M232 150 Q250 30 360 34 Q470 38 470 150" fill="none" stroke="url(#hs)" stroke-width="22" stroke-linecap="round"/>
<rect x="208" y="130" width="70" height="104" rx="30" fill="url(#hs)" {S}/>
<rect x="222" y="148" width="40" height="66" rx="18" fill="#FF8A1F"/>
<path d="M250 225 Q275 290 395 288" fill="none" stroke="{N}" stroke-width="9" stroke-linecap="round"/>
<rect x="388" y="276" width="34" height="24" rx="12" fill="#FF8A1F" stroke="{N}" stroke-width="7" stroke-linejoin="round"/>
<rect x="430" y="190" width="120" height="62" rx="28" fill="url(#ob)" {S}/>
<path d="M444 222 Q490 230 538 220" fill="none" stroke="{N}" stroke-width="7" stroke-linecap="round"/>
<ellipse cx="385" cy="165" rx="40" ry="48" fill="#FFFFFF" {S}/>
<ellipse cx="398" cy="172" rx="24" ry="30" fill="{N}"/>
<circle cx="408" cy="158" r="9" fill="#FFFFFF"/><circle cx="392" cy="186" r="4.5" fill="#FFFFFF"/>
<ellipse cx="365" cy="245" rx="28" ry="15" fill="#FF7FA0" opacity="0.55"/>'''
blink=f'''{DG}<ellipse cx="385" cy="165" rx="46" ry="54" fill="#FFDA4A"/>
<path d="M350 170 Q385 192 420 170" fill="none" stroke="{N}" stroke-width="10" stroke-linecap="round"/>'''
beak_open=f'''{DG}<rect x="424" y="186" width="130" height="80" rx="20" fill="#FFD43B"/>
<rect x="436" y="206" width="96" height="48" rx="20" fill="#7A1F2B" {S}/>
<ellipse cx="480" cy="244" rx="30" ry="10" fill="#FF7F95"/>
<rect x="430" y="168" width="128" height="50" rx="24" fill="url(#ob)" {S}/>
<rect x="436" y="240" width="104" height="38" rx="18" fill="url(#ob)" {S}/>'''
def duck_svg(b): return svg(504,540,f'<g transform="scale(0.9)">{b}</g>',vw=504,vh=540)
# ---------- island 820x470 shown at 0.9 ----------
isl=f'''<defs><linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8BE26A"/><stop offset="1" stop-color="#4DBE45"/></linearGradient>
<linearGradient id="dt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B77B4B"/><stop offset="1" stop-color="#7A4E2E"/></linearGradient></defs>
<path d="M150 330 L670 330 L640 390 L560 390 L540 440 L430 440 L410 400 L300 400 L280 430 L210 430 L190 380 Z" fill="#6B4327" {S}/>
<rect x="70" y="150" width="680" height="200" rx="26" fill="url(#dt)" {S}/>
<g fill="#C98E5A" opacity="0.75"><rect x="120" y="230" width="46" height="46" rx="8"/><rect x="300" y="270" width="46" height="46" rx="8"/><rect x="470" y="225" width="46" height="46" rx="8"/><rect x="640" y="275" width="46" height="46" rx="8"/></g>
<g fill="#5E3A22" opacity="0.55"><rect x="210" y="290" width="40" height="40" rx="8"/><rect x="390" y="225" width="40" height="40" rx="8"/><rect x="560" y="300" width="40" height="40" rx="8"/><rect x="680" y="210" width="34" height="34" rx="8"/></g>
<path d="M60 150 L135 62 L685 62 L760 150 Z" fill="url(#gt)" {S}/>
<path d="M60 150 L760 150 L760 190 Q735 212 712 190 Q690 228 660 192 Q630 214 600 190 Q560 225 525 192 Q490 214 455 190 Q420 230 385 192 Q350 214 320 190 Q285 222 250 192 Q215 214 185 190 Q150 228 120 192 Q95 212 60 190 Z" fill="#45B03E" {S}/>
<path d="M150 80 L670 80" stroke="#B5F290" stroke-width="10" stroke-linecap="round" opacity="0.8"/>
<g stroke="{N}" stroke-width="6"><circle cx="190" cy="118" r="13" fill="#FF6FA8"/><circle cx="600" cy="100" r="11" fill="#FFFFFF"/><circle cx="660" cy="132" r="9" fill="#FFD43B"/></g>
<g fill="#2F8E2C"><path d="M300 120 l8 -22 l8 22 z"/><path d="M470 110 l7 -20 l7 20 z"/><path d="M380 135 l7 -18 l7 18 z"/></g>'''
island_svg=svg(738,423,f'<g transform="scale(0.9)">{isl}</g>')
shadow_svg=svg(300,70,'<defs><radialGradient id="s"><stop offset="0" stop-color="#1D5E1E" stop-opacity="0.55"/><stop offset="1" stop-color="#1D5E1E" stop-opacity="0"/></radialGradient></defs><ellipse cx="150" cy="35" rx="150" ry="35" fill="url(#s)"/>')
def cloud_svg(w):
    h=int(w*0.5)
    b=f'''<defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#D3ECFF"/></linearGradient></defs>
<g transform="scale({w/400})"><path d="M60 170 Q10 170 18 128 Q26 92 72 98 Q78 46 132 44 Q170 10 218 34 Q262 8 300 52 Q360 50 366 104 Q398 118 386 150 Q378 172 340 170 Z" fill="url(#c)" stroke="#3B6FB6" stroke-opacity="0.35" stroke-width="8" stroke-linejoin="round"/>
<path d="M95 92 Q110 68 140 66" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="round"/></g>'''
    return svg(w,h,b)
hills=f'''<path d="M0 260 L0 140 L160 140 L160 90 L330 90 L330 150 L520 150 L520 60 L700 60 L700 130 L900 130 L900 80 L1080 80 L1080 150 L1300 150 L1300 70 L1480 70 L1480 120 L1700 120 L1700 50 L1880 50 L1880 140 L2080 140 L2080 90 L2240 90 L2240 150 L2400 150 L2400 260 Z" fill="#6CC3F2"/>
<path d="M0 260 L0 200 L240 200 L240 160 L430 160 L430 210 L640 210 L640 150 L820 150 L820 205 L1040 205 L1040 170 L1250 170 L1250 215 L1440 215 L1440 160 L1640 160 L1640 210 L1860 210 L1860 175 L2060 175 L2060 215 L2400 215 L2400 260 Z" fill="#45A8E6"/>'''
hills_svg=svg(2400,260,hills)
def cube_svg(top,left,right,s=120):
    b=f'''<g transform="scale({s/120})" stroke="{N}" stroke-width="7" stroke-linejoin="round"><path d="M60 8 L112 36 L60 64 L8 36 Z" fill="{top}"/><path d="M8 36 L60 64 L60 124 L8 96 Z" fill="{left}"/><path d="M112 36 L60 64 L60 124 L112 96 Z" fill="{right}"/></g>
<path d="M{20*s/120} {40*s/120} L{55*s/120} {58*s/120}" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="{6*s/120}" stroke-linecap="round"/>'''
    return svg(s,int(s*132/120),b)
coin=f'''<defs><radialGradient id="g" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#FFF2A8"/><stop offset="0.5" stop-color="#FFC824"/><stop offset="1" stop-color="#E08A00"/></radialGradient></defs>
<circle cx="60" cy="60" r="52" fill="url(#g)" stroke="{N}" stroke-width="7"/><circle cx="60" cy="60" r="36" fill="none" stroke="#E59400" stroke-width="6"/>
<path d="M60 36 L67 52 L84 53 L71 64 L75 81 L60 72 L45 81 L49 64 L36 53 L53 52 Z" fill="#FFE36B" stroke="#C97A00" stroke-width="4" stroke-linejoin="round"/>
<path d="M30 46 Q36 30 52 24" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" opacity="0.8"/>'''
def coin_svg(s): return svg(s,s,f'<g transform="scale({s/120})">{coin}</g>')
spark=svg(70,70,'<path d="M35 2 Q39 31 68 35 Q39 39 35 68 Q31 39 2 35 Q31 31 35 2 Z" fill="#FFFFFF"/>')
bubble=svg(300,180,f'<path d="M40 20 Q150 -6 262 20 Q296 30 292 78 Q288 128 240 136 L140 140 L96 172 L104 138 L50 134 Q8 126 10 78 Q12 30 40 20 Z" fill="#FFFFFF" stroke="{N}" stroke-width="9" stroke-linejoin="round"/>')
pill=svg(440,96,f'<rect x="6" y="6" width="428" height="84" rx="42" fill="{N}" stroke="#FF8A1F" stroke-width="8"/><rect x="34" y="18" width="200" height="10" rx="5" fill="#FFFFFF" opacity="0.18"/>')
# ---------- layers ----------
def sv(id,name,markup,x,y,z,role="ambient",parent=None,keys=None,**props):
    L={"id":id,"kind":"svg","name":name,"role":role,"svg":{"markup":markup},"props":{"x":x,"y":y,**({"z":z,"threeD":True} if z is not None else {}),**props}}
    if parent: L["parent"]=parent
    if keys: L["keys"]=keys
    return L
L=[]
L.append({"id":"bg","kind":"gradient","name":"Sky","role":"background","gradient":{"kind":"radial","stops":["#D9F4FF","#5BBDFF","#1C6BD6"],"centerX":40,"centerY":35,"radius":90},"props":{"x":960,"y":540}})
L.append({"id":"cam","kind":"camera","name":"Camera","props":{"poiX":960,"poiY":540,"poiZ":0},"keys":{"orbitYaw":k((0,-7,"easeInOut"),(7,5)),"orbitPitch":k((0,3,"easeInOut"),(7,-2))}})
L.append(sv("hills","Far hills",hills_svg,960,1110,900,scale=1.35))
for i,(x,y,z,w,dx) in enumerate([(260,170,650,380,60),(1480,120,750,460,-50),(1880,420,600,300,-40),(80,520,700,280,50)]):
    L.append(sv(f"cloud{i}",f"Cloud {i+1}",cloud_svg(w),x,y,z,keys={"x":k((0,x,"easeInOut"),(7,x+dx))}))
for i,(x,y,z,c,s,t0) in enumerate([(470,150,450,("#FFC46B","#FF9A2E","#E07612"),100,0.3),(1630,300,500,("#9EE3FF","#4FB3F5","#2A86D6"),110,0.4),(1820,700,350,("#B9F59B","#6ACB4E","#3F9C34"),90,0.5),(80,880,420,("#FFB3D1","#FF6FA8","#D94A86"),100,0.6),(1130,90,550,("#FFF3A6","#FFD43B","#E9A90F"),80,0.7)]):
    L.append(sv(f"cube{i}",f"Block {i+1}",cube_svg(*c,s=s),x,y,z,keys={"y":k((0,y+15,"easeInOut"),(3.5,y-15,"easeInOut"),(7,y+15)),"rotation":k((0,-8+4*i,"easeInOut"),(7,8-3*i)),"scale":k((t0,0,B),(t0+0.5,1)),"opacity":k((t0,0,"easeOut"),(t0+0.25,100))}))
# island + duck
L.append({"id":"island","kind":"null","name":"Island rig","props":{"x":570,"y":760,"z":0,"threeD":True},"keys":{"y":k((0.15,1450,[0.3,1.3,0.6,1]),(0.95,760,"easeInOut"),(4,745,"easeInOut"),(7,760)),"rotation":k((0.15,-6,"easeOut"),(1.0,0))}})
L.append(sv("isl","Island",island_svg,570,760,0,role="support",parent="island"))
L.append(sv("shadow","Duck shadow",shadow_svg,590,660,-2,parent="island",keys={"scaleX":k((0.9,0.2,"easeIn"),(1.35,1.15,B),(1.62,1)),"opacity":k((0.9,0,"easeIn"),(1.35,100))}))
L.append({"id":"duck","kind":"null","name":"Duck rig (feet)","props":{"x":590,"y":660,"z":-10,"threeD":True},
  "keys":{"y":k((0.9,-120,"easeIn"),(1.35,660,"easeOut"),(1.52,615,"easeIn"),(1.7,660,"easeInOut"),(4.4,650,"easeInOut"),(7,660)),
          "scaleY":k((1.3,1.1,"easeOut"),(1.37,0.78,B),(1.62,1.0),(1.88,1.0,"easeOut"),(1.95,1.08,"easeInOut"),(2.3,1.0)),
          "scaleX":k((1.3,0.92,"easeOut"),(1.37,1.2,B),(1.62,1.0),(1.88,1.0,"easeOut"),(1.95,0.95,"easeInOut"),(2.3,1.0)),
          "rotation":k((1.88,0,"easeOut"),(2.0,-5,"easeInOut"),(2.2,4,"easeInOut"),(2.45,0))}})
L.append(sv("duckArt","Duck",duck_svg(duck_body),590,413,-10,role="hero",parent="duck"))
L.append(sv("beakOpen","Beak open",duck_svg(beak_open),590,413,-11,parent="duck",keys={"opacity":k((0,0,"hold"),(1.9,100,"hold"),(2.02,0,"hold"),(2.12,100,"hold"),(2.26,0,"hold"),(7,0))}))
L.append(sv("blink","Blink",duck_svg(blink),590,413,-12,parent="duck",keys={"opacity":k((0,0,"hold"),(4.3,100,"hold"),(4.43,0,"hold"),(6.1,100,"hold"),(6.23,0,"hold"),(7,0))}))
L.append(sv("bubble","Quack bubble",bubble,870,180,-40,role="support",keys={"scale":k((1.88,0.2,B),(2.12,1,"easeOut"),(2.75,1.04,"easeIn"),(2.95,0.6)),"opacity":k((1.88,0,"easeOut"),(1.98,100,"hold"),(2.75,100,"easeIn"),(2.95,0)),"rotation":k((1.88,-12,"easeOut"),(2.2,-4))}))
L.append({"id":"quack","kind":"text","name":"QUACK!","role":"support","text":"QUACK!","props":{"x":868,"y":168,"z":-41,"threeD":True,"fontFamily":"Montserrat","fontWeight":900,"fontSize":64,"fill":"#FF7A1A","letterSpacing":-1},
  "keys":{"scale":k((1.9,0.2,B),(2.14,1,"easeOut"),(2.75,1.04,"easeIn"),(2.95,0.6)),"opacity":k((1.9,0,"easeOut"),(2.0,100,"hold"),(2.75,100,"easeIn"),(2.95,0)),"rotation":k((1.9,-12,"easeOut"),(2.22,-4))}})
# coins (flip by scaleX)
for i,(x,y,z,s,t0) in enumerate([(250,300,-120,110,1.45),(150,640,-80,80,1.6),(1780,900,-150,100,1.75)]):
    L.append(sv(f"coin{i}",f"Coin {i+1}",coin_svg(s),x,y,z,role="support",
      keys={"scaleX":k((t0,0.1,"easeOut"),(t0+0.35,1,"easeInOut"),(t0+0.75,0.12,"easeInOut"),(t0+1.15,1,"easeInOut"),(t0+1.55,0.12,"easeInOut"),(t0+1.95,1,"easeInOut"),(t0+2.35,0.12,"easeInOut"),(t0+2.75,1,"easeInOut"),(t0+3.15,0.12,"easeInOut"),(t0+3.55,1,"easeInOut"),(t0+3.95,0.12,"easeInOut"),(t0+4.35,1,"easeInOut"),(min(t0+4.75,7),0.12)),
            "scaleY":k((t0,0.1,B),(t0+0.35,1)),"opacity":k((t0,0,"easeOut"),(t0+0.2,100)),"y":k((t0,y+20,"easeInOut"),(t0+2.6,y-20,"easeInOut"),(7,y+10))}))
# title: depth layer + face layer per word
def word(idp,text,x,y,size,face,t0,t1):
    anim=lambda: [{"basedOn":"characters","shape":"square","opacity":0,"y":-220,"rotation":-20,"scale":0,"sweep":{"from":t0,"to":t1,"fromOffset":0,"toOffset":100,"ease":"easeOut"}}]
    base={"fontFamily":"Montserrat","fontWeight":900,"fontSize":size,"letterSpacing":-4}
    return [
     {"id":idp+"D","kind":"text","name":text+" depth","role":"hero","text":text,"props":{**base,"x":x,"y":y+16,"z":-58,"fill":"#0B1A3A","stroke":"#0B1A3A","strokeWidth":30},"textAnimators":anim()},
     {"id":idp,"kind":"text","name":text,"role":"hero","text":text,"props":{**base,"x":x,"y":y,"z":-60,"fill":face,"stroke":N,"strokeWidth":16},"textAnimators":anim(),
      "effects":[{"type":"light-sweep","params":{"position":-100,"sweepWidth":200,"angle":25,"color":"#FFFFFF","intensity":75,"softness":55,"composite":0},"keys":{"position":k((3.7,-60,"easeInOut"),(4.5,170))}}]}]
L+=word("t1","QUACKS",1375,390,215,"#FFD43B",2.2,2.85)
L+=word("t2","BLOX",1375,605,215,"#FF8A1F",2.5,3.05)
L.append(sv("pill","Tag pill",pill,1375,790,None,role="support",keys={"scaleX":k((3.15,0.2,B),(3.55,1)),"opacity":k((3.15,0,"easeOut"),(3.35,100)),"y":k((3.15,820,"easeOut"),(3.5,790))}))
L.append({"id":"tag","kind":"text","name":"LET'S PLAY!","role":"support","text":"LET'S PLAY!","props":{"x":1375,"y":790,"fontFamily":"Montserrat","fontWeight":900,"fontSize":48,"letterSpacing":8,"fill":"#FFD43B"},
  "keys":{"opacity":k((3.3,0,"easeOut"),(3.55,100)),"letterSpacing":k((3.3,26,"easeOut"),(4.0,8)),"y":k((3.3,812,"easeOut"),(3.6,790))}})
for i,(x,y,t0,s) in enumerate([(820,250,3.0,1.0),(1850,300,3.25,0.8),(1790,560,3.5,0.7),(870,640,3.75,0.9),(1600,150,4.6,0.6)]):
    L.append(sv(f"spark{i}",f"Sparkle {i+1}",spark,x,y,None,keys={"scale":k((t0,0,"easeOut"),(t0+0.22,s,"easeIn"),(t0+0.6,0)),"rotation":k((t0,0,"easeOut"),(t0+0.6,90))}))
L.append(sv("cloudFg","Foreground cloud",cloud_svg(520),1750,1040,-320,keys={"x":k((0,1850,"easeInOut"),(7,1650))},opacity=95))
L.append({"id":"grade","kind":"adjustment","name":"Grade","role":"ambient","props":{"x":960,"y":540,"width":1920,"height":1080},
  "effects":[{"type":"vignette","params":{"amount":22,"size":115,"feather":90,"roundness":60}},{"type":"vibrance","params":{"vibrance":18,"saturation":4}}]})
S={"title":"QUACKSBLOX","intent":"2.5D storybook-game intro: flat illustrated vector artwork (a headset-wearing blocky duck mascot, floating grass block, clouds, stepped hills, isometric blocks, coins) spread in depth under a slow camera drift for parallax; the duck drops in and quacks, then the two-tone sticker title stacks in letter by letter.",
 "durationSec":7,"background":"#5BBDFF","beats":[{"name":"Intro","purpose":"Island rises, duck lands and quacks, title stacks in, hold.","startSec":0,"endSec":7,"layers":L}]}
steps=[{"tool":"author_scene","args":{"script":S}}]
for t in sys.argv[2:]: steps.append({"tool":"render_frame","args":{"time":float(t),"maxSize":1024}})
json.dump(steps,open(sys.argv[1],"w"))
