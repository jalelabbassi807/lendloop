import json, sys
B=[0.34,1.56,0.64,1]
def k(*pts): return [dict(t=p[0],v=p[1],**({"ease":p[2]} if len(p)>2 and isinstance(p[2],str) else {}),**({"ease":"bezier","bezier":p[2]} if len(p)>2 and isinstance(p[2],list) else {})) for p in pts]
def blk(id,name,x,y,z,w,h,d,fill,r=30,bev=12,rough=30,parent=None,**extra):
    L={"id":id,"kind":"shape","shape":"rect","name":name,"props":{"x":x,"y":y,"z":z,"width":w,"height":h,"cornerRadius":r,"fill":fill,"threeD":True,"acceptsLights":True,"acceptsShadows":True,"extrusionDepth":d,"bevelDepth":bev,"bevelStyle":"convex","shading":"pbr","roughness":rough}}
    if parent: L["parent"]=parent
    for kk,v in extra.items():
        if kk=="keys": L["keys"]=v
        else: L["props"][kk]=v
    return L
DY=470  # duck rig base y
L=[]
L.append({"id":"bg","kind":"gradient","name":"Sky","role":"background","gradient":{"kind":"radial","stops":["#D2F1FF","#4FB3FF","#1A66CF"],"centerX":50,"centerY":40,"radius":85},"props":{"x":960,"y":540}})
L.append({"id":"rays","kind":"solid","name":"Sun rays","role":"ambient","props":{"x":960,"y":540,"width":1920,"height":1080,"fill":"#0A0A0C","blendMode":"screen"},
  "effects":[{"type":"light-rays","params":{"centerX":960,"centerY":330,"rayCount":18,"rayLength":1800,"spread":45,"color":"#FAFAF7","opacity":13,"falloff":70,"composite":0},"keys":{"rotation":k((0,0,"linear"),(7,25))}}]})
L.append({"id":"cam","kind":"camera","name":"Camera","props":{"poiX":960,"poiY":540,"poiZ":0},
  "keys":{"orbitYaw":k((0,-22,"easeInOut"),(7,-8)),"orbitPitch":k((0,-3,"easeInOut"),(7,-9))}})
L.append({"id":"env","kind":"light","name":"Environment","light":{"type":"environment","environment":"sky","intensity":55,"environmentVisible":False}})
L.append({"id":"key","kind":"light","name":"Key sun","props":{"x":400,"y":-300,"z":-1100},"light":{"type":"spot","color":"#FFF1D0","intensity":125,"coneAngle":110,"coneFeather":70,"castsShadows":True,"shadowDarkness":40,"shadowDiffusion":45,"pointOfInterest":{"x":960,"y":520,"z":0}}})
L.append({"id":"rim","kind":"light","name":"Rim","props":{"x":1700,"y":100,"z":700},"light":{"type":"point","color":"#A8E4FF","intensity":70}})
L.append({"id":"fill","kind":"light","name":"Fill","light":{"type":"ambient","color":"#D6EEFF","intensity":30}})
# drifting cubes
for i,(x,y0,y1,z,s,c,rx,ry) in enumerate([(240,300,220,900,140,"#FAFAF7",60,90),(1700,200,270,1100,180,"#FFE58A",60,-90),(1600,860,790,700,120,"#9EDCFF",90,60),(330,780,840,1000,160,"#FAFAF7",-70,60),(560,110,80,1300,110,"#FFB36B",50,80),(1240,980,940,1200,100,"#B6F0A8",-60,70)]):
    L.append(blk(f"cube{i}",f"Drift cube {i+1}",x,y0,z,s,s,s,c,r=s//6,bev=10,rough=40,
      keys={"rotationX":k((0,i*15,"linear"),(7,i*15+rx)),"rotationY":k((0,i*20,"linear"),(7,i*20+ry)),"y":k((0,y0,"easeInOut"),(7,y1)),
            "opacity":k((0.1*i,0,"easeOut"),(0.1*i+0.6,90))}))
# island
IY=700
L.append({"id":"island","kind":"null","name":"Island rig","props":{"x":960,"y":IY,"threeD":True},"keys":{"y":k((0.2,1500,B),(1.0,610,"easeInOut"),(7,600))}})
L.append(blk("dirt","Dirt block",960,715,-230,560,150,460,"#9A6A42",r=22,bev=14,rough=75,parent="island"))
L.append(blk("grass","Grass top",960,640,-240,580,56,480,"#58C84A",r=22,bev=14,rough=55,parent="island"))
L.append(blk("flower","Flower",770,600,-160,26,26,26,"#FF6FA8",r=8,bev=4,parent="island"))
L.append(blk("flower2","Flower 2",1150,600,40,22,22,22,"#FAFAF7",r=7,bev=4,parent="island"))
# duck
L.append({"id":"duck","kind":"null","name":"Duck rig","props":{"x":960,"y":DY,"threeD":True},
  "keys":{"y":k((0.9,-500,"easeIn"),(1.35,380,"easeOut"),(1.55,340,"easeIn"),(1.72,380,"easeInOut"),(7,370)),
          "scaleY":k((1.3,1.08,"easeOut"),(1.38,0.8,B),(1.62,1.0)),
          "scaleX":k((1.3,0.94,"easeOut"),(1.38,1.18,B),(1.62,1.0)),
          "rotation":k((2.0,0,"easeOut"),(2.15,-6,"easeInOut"),(2.35,3,"easeInOut"),(2.6,0))}})
P="duck"
L.append(blk("body","Body",960,500,-130,320,230,260,"#FFCF2E",r=44,bev=20,parent=P))
L.append(blk("tail","Tail",785,420,-60,100,90,120,"#FFCF2E",r=24,bev=12,parent=P,rotation=-18))
L.append(blk("wing","Wing",925,505,-145,180,120,26,"#FFE58A",r=34,bev=9,parent=P,anchorX=70,
   keys={"rotation":k((1.9,0,"easeOut"),(2.05,-28,"easeInOut"),(2.2,0,"easeInOut"),(2.35,-28,"easeInOut"),(2.55,0))}))
L.append(blk("head","Head",1045,300,-105,220,220,210,"#FFCF2E",r=42,bev=18,parent=P))
L.append(blk("beakTop","Beak top",1195,322,-70,150,50,140,"#FF7A1A",r=20,bev=10,rough=25,parent=P))
by=360-DY
L.append(blk("beakBot","Beak bottom",1180,360,-60,120,34,120,"#E8590C",r=14,bev=8,parent=P,
   keys={"y":k((1.9,by,"easeOut"),(2.0,by+26,"easeIn"),(2.1,by,"easeOut"),(2.2,by+26,"easeIn"),(2.32,by))}))
L.append(blk("eyeW","Eye white",1095,268,-112,70,82,6,"#FAFAF7",r=22,bev=0,rough=20,parent=P))
L.append(blk("eye","Pupil",1108,272,-117,38,52,6,"#14213D",r=14,bev=0,rough=8,parent=P,
   keys={"scaleY":k((4.3,1,"easeIn"),(4.38,0.1,"easeOut"),(4.48,1,"hold"),(6.2,1,"easeIn"),(6.28,0.1,"easeOut"),(6.38,1))}))
L.append({"id":"glint","parent":P,"kind":"shape","shape":"ellipse","name":"Eye glint","props":{"x":1118,"y":258,"z":-121,"width":13,"height":13,"fill":"#FAFAF7","threeD":True}})
L.append({"id":"cheek","parent":P,"kind":"shape","shape":"ellipse","name":"Cheek","props":{"x":1090,"y":345,"z":-111,"width":46,"height":26,"fill":"#FF9C7A","opacity":70,"threeD":True}})
# coins
for i,(x,y,z,r,t0,ph,d) in enumerate([(470,360,-50,46,1.5,0,900),(1450,250,150,40,1.62,60,-840),(1500,600,250,30,1.74,30,1100)]):
    L.append({"id":f"coin{i}","kind":"primitive","name":f"Coin {i+1}","role":"support","props":{"primitive":"cylinder","x":x,"y":y,"z":z,"radius":r,"height":r*0.28,"fill":"#FFC226","shading":"pbr","metal":100,"roughness":22,"rotationX":90,"motionBlur":True},
      "keys":{"rotationY":k((0,ph,"linear"),(7,ph+d)),"y":k((0,y+20,"easeInOut"),(3.5,y-20,"easeInOut"),(7,y+20)),"opacity":k((t0,0,"easeOut"),(t0+0.3,100)),"scale":k((t0,0.2,B),(t0+0.45,1))}})
# QUACK burst
L.append({"id":"burst","kind":"text","name":"QUACK!","role":"support","text":"QUACK!","typeStyle":"tag","props":{"x":1330,"y":180,"fontSize":64,"fill":"#FFCF2E","stroke":"#14213D","strokeWidth":10,"rotation":-10},
   "keys":{"opacity":k((1.9,0,"easeOut"),(2.0,100,"hold"),(2.7,100,"easeIn"),(2.95,0)),"scale":k((1.9,0.3,B),(2.15,1,"easeOut"),(2.95,1.1))}})
# title
L.append({"id":"title","kind":"text","name":"Title","role":"hero","text":"QUACKSBLOX","typeStyle":"title","props":{"x":960,"y":880,"z":0,"fill":"#FFCF2E","stroke":"#14213D","strokeWidth":14,"threeD":True,"acceptsLights":True,"extrusionDepth":60,"bevelDepth":9,"bevelStyle":"convex","shading":"pbr","roughness":28,"motionBlur":True},
  "textAnimators":[{"basedOn":"characters","shape":"square","opacity":0,"y":-260,"rotation":-25,"sweep":{"from":2.1,"to":2.8,"fromOffset":0,"toOffset":100,"ease":"easeOut"}}],
  "keys":{"scale":k((2.1,0.85,B),(3.0,1,"easeInOut"),(7,1.04))},
  "effects":[{"type":"light-sweep","params":{"position":-100,"sweepWidth":260,"angle":25,"color":"#FAFAF7","intensity":70,"softness":60,"composite":0},"keys":{"position":k((3.4,-60,"easeInOut"),(4.3,160))}}]})
L.append({"id":"pill","kind":"shape","shape":"rect","name":"Tag pill","role":"support","props":{"x":960,"y":1005,"width":380,"height":72,"cornerRadius":36,"fill":"#14213D"},
  "keys":{"opacity":k((2.95,0,"easeOut"),(3.25,100)),"scaleX":k((2.95,0.2,B),(3.4,1)),"y":k((2.95,1035,"easeOut"),(3.35,1005))}})
L.append({"id":"tag","kind":"text","name":"Tagline","role":"support","text":"LET'S PLAY!","typeStyle":"tag","props":{"x":960,"y":1005,"fill":"#FFCF2E"},
  "keys":{"opacity":k((3.1,0,"easeOut"),(3.4,100)),"letterSpacing":k((3.1,26,"easeOut"),(3.9,8))}})
L.append({"id":"grade","kind":"adjustment","name":"Grade","role":"ambient","props":{"x":960,"y":540,"width":1920,"height":1080},
  "effects":[{"type":"vignette","params":{"amount":28,"size":110,"feather":80,"roundness":60}},{"type":"vibrance","params":{"vibrance":25,"saturation":5}}]})
S={"title":"QUACKSBLOX","intent":"Daylight toy world (light frame, 3D-led, orbiting camera): a glossy blocky 3D duck mascot drops onto a floating grass block, quacks, gold coins pop and spin, and the chunky extruded title lands letter by letter.","durationSec":7,"background":"#4FB3FF",
 "type":{"title":{"family":"Montserrat","weight":900,"size":190,"tracking":-6,"leading":1},"tag":{"family":"Montserrat","weight":800,"size":44,"tracking":8,"leading":1}},
 "beats":[{"name":"Intro","purpose":"Duck lands, quacks, title bounces in, hold.","startSec":0,"endSec":7,"layers":L}]}
json.dump([{"tool":"author_scene","args":{"script":S}},{"tool":"render_filmstrip","args":{"startSec":0.3,"endSec":3.6,"cells":12}},{"tool":"render_frame","args":{"time":6.5,"maxSize":1024}}],open(sys.argv[1],"w"))
