#include <flutter/runtime_effect.glsl>

// All dimensions are in the player's 520 x 360 view, before the neck tilt.
uniform vec4 uNeck; // horizontal origin, camera fret, sounding string y, glow
uniform vec3 uColor;
uniform vec2 uPalm;
uniform vec4 uF0; // pad xy, radius, pressure
uniform vec4 uF1;
uniform vec4 uF2;
uniform vec4 uF3;
uniform vec4 uJ0; // PIP xy, DIP xy
uniform vec4 uJ1;
uniform vec4 uJ2;
uniform vec4 uJ3;
out vec4 fragColor;

float sq(float a) { return a*a; }
float fillAt(float d) { return 1.0-smoothstep(-0.56,0.56,d); }
float softMin(float a,float b,float w) {
  return min(a,b)-0.25*w*sq(max(0.0,1.0-abs(a-b)/w));
}
float capsule(vec2 p,vec2 a,vec2 b,float ra,float rb) {
  vec2 ab=b-a;
  float k=clamp(dot(p-a,ab)/max(0.001,dot(ab,ab)),0.0,1.0);
  return length(p-a-k*ab)-mix(ra,rb,k);
}
// A rounded thenar mound sweeps into the heel of the hand. All the
// creases are measured in moving hand coordinates, away from the board.
float palmDist(vec2 q) {
  float wrist=capsule(q,vec2(57.0,265.0),vec2(389.91,804.0),49.0,88.79);
  vec2 v=q-vec2(10.0,218.0);
  float heel=length(vec2(v.x*.776,v.y-.065*v.x))-80.0;
  vec2 w=q-vec2(-38.0,257.0);
  float thenar=length(vec2(.653*w.x,w.y-.22*w.x))-38.5;
  return softMin(softMin(wrist,heel,33.0),thenar,23.0);
}
vec3 handBehind(vec3 bg,vec2 p) {
  vec2 q=p-vec2(uPalm.x,1.8*(uPalm.y-3.0));
  if(q.y<115.0) return bg;
  float d=palmDist(q);
  if(d>.6) return bg;
  vec2 g=vec2(palmDist(q+vec2(3.0,0.0))-palmDist(q-vec2(3.0,0.0)),
              palmDist(q+vec2(0.0,3.0))-palmDist(q-vec2(0.0,3.0)))/6.0;
  float edge=exp(min(0.0,d)*.060);
  float l=.415+.145*g.x*edge-.14*g.y*edge+.225*edge;
  // Reflected light below the neck, and a softly recessed central palm.
  l-=.125*exp(-sq((p.y-217.0)/20.0));
  l-=.075*exp(-sq((q.x-33.0)/33.0)-sq((q.y-239.0)/25.0));
  l+=.12*exp(-sq((q.x-67.0)/29.0)-sq((q.y-256.0)/42.0));
  float curve=q.x+1.0+.018*sq(q.y-265.0);
  float rise=exp(-sq((q.y-257.0)/35.0));
  l+=rise*(.155*exp(-sq((curve+23.0)/32.0))-.078*exp(-sq((curve-4.0)/6.7))
       +.045*exp(-sq((curve-11.0)/6.8)));
  float crease=q.y+.42*q.x+.003*sq(q.x-45.0)-308.0;
  float fade=exp(-sq((q.x-40.0)/53.0));
  l+=fade*(.085*exp(-sq((crease+5.0)/6.0))-.049*exp(-sq(crease/2.5))
       +.035*exp(-sq((crease-5.0)/2.9)));
  float fold=q.y-267.0+.135*q.x+.003*sq(q.x-20.0);
  l+=exp(-sq((q.x-14.0)/52.0))*(.035*exp(-sq((fold+4.0)/6.7))
       -.034*exp(-sq(fold/2.5))+.023*exp(-sq((fold-5.0)/3.2)));
  l+=.044*exp(-sq((q.x+5.0+.011*sq(q.y-274.0))/5.0)-sq((q.y-252.0)/23.0));
  float arm=q.x-.59*q.y+105.0;
  l+=smoothstep(281.0,341.0,q.y)*(.053*exp(-sq((arm-24.0)/18.0))
       -.034*exp(-sq((arm+5.0)/11.0)));
  vec3 skin=vec3(.95,.982,1.048)*l+vec3(.126)*exp(-abs(d)*.53);
  return mix(bg,skin,fillAt(d)*(1.0-smoothstep(359.0,530.0,q.y)));
}
vec3 root(vec3 bg, vec2 p,vec4 f,vec4 j) {
  vec2 a=j.xy, b=vec2(mix(f.x-19.0,uPalm.x,.035),156.0);
  float d=capsule(p,a,b,f.z*.975,f.z*1.16);
  float t=clamp((p.y-a.y)/max(1.0,b.y-a.y),0.0,1.0);
  float x=(p.x-mix(a.x,b.x,t))/f.z;
  float l=.441+.068*t-.078*x+.066*sq(x)-.129*exp(-abs(p.y-126.0)/11.0);
  l+=.085*exp(-sq((t-.58-.12*x)/.125)-sq((x+.25)/.66));
  vec3 c=vec3(.98,.98,1.05)*l+.08*exp(-abs(d)*.55);
  return mix(bg,c,fillAt(d));
}

// Inverse perspective of PlayerView.surface. Grain, frets and markers all
// stay on the same piece of wood when the camera travels.
vec3 board(vec3 bg,vec2 p) {
  float v=p.y-174.0;
  float x=260.0+(p.x-260.0+.23*v)/(1.0+.00095*v)-uNeck.x;
  float y=p.y;
  float f=uNeck.y-1.0-12.0*log2(max(.01,1.0-x*.0007015711));
  float n=floor(f+.5);
  float pitch=80.0*exp2((uNeck.y-n)/12.0);
  float dx=(f-n)*pitch*.972;
  float along=x+80.0*(uNeck.y-1.0);
  float w=y+.73*sin(.021*along+.044*y)+.23*sin(.055*along+.22*y);
  float grain=.017*sin(1.25*w)+.011*sin(3.21*w+.027*along)
    +.009*cos(5.41*w+.018*along)+.006*sin(9.71*w-.023*along);
  vec3 wood=vec3(.327,.250,.218)+grain+.035*cos(.117*w)
    +.06*exp(-sq((x-255.0)/140.0))-.074*smoothstep(183.0,223.0,y);
  if(y>212.0) {
    float mark=abs(ceil(f)-5.0);
    wood=mix(vec3(.122,.091,.080),vec3(.55,.41,.29),smoothstep(216.0,218.0,y));
    wood+=.15*exp(-sq((y-217.0)/1.2))+.4*grain;
    if(mark<.5 || abs(ceil(f)-3.0)<.5 || abs(ceil(f)-7.0)<.5)
      wood=mix(wood,vec3(.76),fillAt(length(vec2((fract(f)-.5)*pitch,(y-215.0)*1.6))-1.9));
  } else {
    float dotF=mod(ceil(f),12.0);
    float dotX=abs(fract(f)-.5)*pitch;
    if(f>0.0 && f<=24.0 && (dotF==3.0 || dotF==5.0 || dotF==7.0 || dotF==9.0 || dotF==0.0)) {
      float my=dotF==0.0 ? abs(y-166.0)-22.5 : y-166.0;
      wood=mix(wood,vec3(.75,.74,.70),fillAt(length(vec2(dotX,my*1.26))-6.0));
    }
    if(n>=0.0 && n<=24.0) {
      wood*=1.0-.43*exp(-sq((dx+2.3)/2.9));
      float chrome=.44+.44*exp(-sq((dx-.32)/.91))-.081*dx+.05*sin(.21*y);
      vec3 metal=vec3(.99,1.0,.99)*chrome;
      if(n==0.0) metal=vec3(.92,.865,.74)*(.91+.08*cos(dx*.63));
      wood=mix(wood,metal,fillAt(abs(dx)-(n==0.0?3.5:1.88)));
    }
  }
  float k=clamp(floor((y-132.0)/13.6+.5),0.0,5.0);
  float dy=y-(132.0+13.6*k);
  float gauge=.36+.12*k+.36*smoothstep(2.0,5.0,k);
  wood*=1.0-.57*exp(-sq((dy-2.0)/(1.1+gauge)));
  float silver=.48+.39*exp(-sq((dy+.35*gauge)/(.66*gauge)))-.15*dy/gauge;
  silver+=.08*sin(4.05*x+.91*dy)*smoothstep(2.0,4.0,k);
  float lit=(.67+.33*uNeck.w)*exp(-sq((y-uNeck.z)/3.3));
  wood+=uColor*.31*lit;
  wood=mix(wood,mix(vec3(1.0,.99,.96)*silver,uColor*1.17,.84*lit),
    fillAt(abs(dy)-gauge));
  return mix(bg,wood,fillAt(max(126.0-y,y-223.0)));
}

// Fixed scale coordinates, measured from the nut. The moving camera rescales
// fret spacing. Keep the soundboard, saddle and tuners in the same space.
float boxRound(vec2 p,vec2 size,float r){
  vec2 q=abs(p)-size+r;
  return length(max(q,0.0))+min(0.0,max(q.x,q.y))-r;
}
float bodyEdge(vec2 p){
  float top=length((p-vec2(1140.0,0.0))*vec2(.975,1.0))-239.0;
  float bottom=length((p-vec2(1567.0,0.0))*vec2(1.02,.91))-304.0;
  return softMin(top,bottom,122.0);
}
vec3 guitar(vec3 bg,vec2 p) {
  float v=p.y-174.0;
  // Continue the neck's perspective at the joint, then ease into a
  // near-orthographic projection to keep the two bouts rounded.
  float t=clamp(v,-48.0,49.0);
  float x=260.0+(p.x-260.0+.23*t)/(1.0+.00095*t)-uNeck.x;
  float m=exp2((1.0-uNeck.y)/12.0);
  float a=1425.38+(x-1425.38)*m;
  float y=p.y-166.0;
  float face=1425.38+(p.x-uNeck.x-1425.38)*m-.13*y;
  vec2 q=vec2(face,y);
  vec3 c=bg;
  // Project the head from the nut, with the same cross-neck direction
  // as the frets. Its tip recedes by about five degrees, away from us.
  float nutX=uNeck.x+1425.38*(1.0-1.0/m);
  float shear=.00095*(nutX-260.0)-.23;
  float dx=(p.x-nutX+8.0*shear-shear*y)*m;
  if(dx<4.0 && dx> -315.0 && abs(y)<162.0) {
    float u=dx/(.965-.085*shear*m);
    vec2 h=vec2(u,y-.085*u)/(1.0+.00021*u);
    float ax=abs(h.y);
    float nearSide=smoothstep(-1.0,1.0,h.y);
    float width=44.0+25.0*smoothstep(0.0,76.0,-h.x)
                +4.0*smoothstep(185.0,285.0,-h.x);
    float edge=boxRound(h+vec2(151.0,0.0),vec2(153.0,width),17.0);
    float side=boxRound(h+vec2(148.0,-11.0),vec2(151.0,width),17.0);
    // Behind the plate, three tuning machines on each side.
    float peg=clamp(floor((-h.x-70.0)/74.0+.5),0.0,2.0);
    float along=h.x+70.0+74.0*peg;
    float keyY=abs(h.y-7.5);
    float shaft=boxRound(vec2(along,keyY-78.0),vec2(5.1,24.0),3.0);
    vec3 alloy=vec3(1.0,.875,.655);
    float gleam=.49+.47*exp(-sq((along+1.6)/1.9))+.16*cos(.73*along);
    c=mix(c,alloy*gleam,fillAt(shaft));
    vec2 key=vec2(along,keyY-103.0)/( .92+.12*nearSide );
    float button=boxRound(key,vec2(19.0,10.5),8.0);
    float light=.67+.16*cos(.13*key.x)+.16*cos(.27*key.y)
                -.012*(h.y<0.0 ? -key.y : key.y);
    c=mix(c,alloy*(light+.13*exp(-abs(button+2.0))),fillAt(button));
    c=mix(c,vec3(.17,.088,.058)+.06*exp(-abs(side+2.0)),fillAt(side));
    float grain=.014*sin(.068*h.x+.84*h.y+.72*sin(.027*h.x))+.024*cos(.157*h.y);
    vec3 wood=vec3(.247,.129,.087)+grain+.09*exp(-sq((h.y+48.0)/57.0));
    wood=mix(wood,vec3(.79,.565,.307),.81*fillAt(abs(edge+4.0)-1.4));
    c=mix(c,wood,fillAt(edge));
    float emblem=abs(h.x+263.0)*.62+ax;
    c=mix(c,vec3(.94,.81,.56),fillAt(abs(emblem-13.0)-2.5));
    float post=length(vec2(along,ax-40.0));
    c=mix(c,alloy*(.73+.21*sin(.72*post)-.011*along),fillAt(post-11.2));
    c=mix(c,vec3(.226,.167,.125),fillAt(post-6.8));
    for(int i=0;i<3;i++){
      float k=float(i);
      float line=capsule(vec2(h.x,ax),vec2(0.0,34.0-13.6*k),
                         vec2(-70.0-74.0*k,37.0),.7+.35*nearSide,1.18);
      c=mix(c,vec3(.94,.9,.81),fillAt(line));
    }
    c=mix(c,alloy*(.82-.048*along),fillAt(post-4.1));
  }
  if(face>869.0 && face<1920.0 && abs(y)<405.0) {
    float d=bodyEdge(q);
    float back=bodyEdge(q-vec2(6.0,44.0));
    vec3 rim=vec3(.28,.136,.083)+.062*cos(.021*a)+.022*sin(.72*back);
    rim+=.09*exp(-abs(back+5.0)*.43);
    c=mix(c,rim,fillAt(back));
    if(d<1.0){
      float g=y+2.7*sin(.014*a+.049*y)+.73*sin(.054*a+.2*y);
      float grain=.016*cos(.82*g)+.011*cos(2.4*g)+.022*sin(.29*g)+.013*sin(.071*g);
      vec3 spruce=mix(vec3(.92,.674,.361),vec3(.58,.278,.102),exp(d*.014));
      spruce+=grain+.048*cos(.008*a-.006*y)-.00018*y;
      spruce=mix(spruce,vec3(.224,.105,.065),fillAt(abs(d+10.0)-3.2));
      spruce=mix(spruce,vec3(.993,.87,.65),fillAt(abs(d+4.0)-3.5));
      float hole=length(q-vec2(1208.0,0.0));
      vec3 dark=vec3(.16,.086,.055);
      if(hole<125.0){
        spruce=mix(spruce,dark,fillAt(abs(hole-109.0)-8.0));
        spruce=mix(spruce,vec3(.95,.765,.481),fillAt(abs(hole-109.0)-2.4));
        spruce=mix(spruce,dark,fillAt(abs(hole-94.0)-2.1));
        spruce=mix(spruce,vec3(.071,.044,.035)+.067*smoothstep(26.0,89.0,hole),
                   fillAt(hole-87.0));
      }
      vec2 b=q-vec2(1435.0,0.0);
      float bridge=boxRound(b,vec2(35.0-10.0*smoothstep(46.0,106.0,abs(y)),131.0),10.0);
      spruce=mix(spruce,dark+.035*cos(.36*y)+.07*exp(-abs(bridge)*.27),fillAt(bridge));
      spruce=mix(spruce,vec3(.96,.904,.765),fillAt(boxRound(b+vec2(10.0,0.0),vec2(4.0,52.0),3.0)));
      float row=clamp(floor(y/13.6+3.0),0.0,5.0);
      float dy=y-(row-2.5)*13.6;
      float pin=length(vec2(face-1448.0,dy));
      spruce=mix(spruce,vec3(.93,.85,.66),fillAt(pin-4.9));
      if(face<=1448.0) {
        spruce*=1.0-.33*exp(-sq((dy-3.5)/2.0));
        spruce=mix(spruce,vec3(.88,.856,.82),fillAt(abs(dy)-(1.14+.108*row)));
      }
      c=mix(c,spruce,fillAt(d));
    }
  }
  if(p.y>125.0 && p.y<224.0 && a> -5.0 && a<1089.0){
    c=mix(c,board(c,p),fillAt(max(-a-3.6,a-1084.0)/m));
  }
  return c;
}

vec3 thumb(vec3 bg,vec2 p) {
  vec2 q=p-vec2(uPalm.x-92.0,230.0+1.6*(uPalm.y-3.0));
  // Shallow slope at the pad, steeper at the joint. The narrow end
  // projects beyond the thenar mound without changing the palm outline.
  vec2 t=vec2(dot(q,vec2(.848,.53)),dot(q,vec2(-.53,.848)));
  float tip=capsule(t,vec2(-19.0,.8),vec2(3.0,-1.7),12.0,17.1);
  float joint=capsule(q,vec2(3.4,1.3),vec2(14.0,19.5),16.2,17.1);
  float d=softMin(tip,joint,9.0);
  d=softMin(d,capsule(q,vec2(16.0,20.0),vec2(52.0,27.0),17.0,24.5),12.5);
  float mask=fillAt(d)*(1.0-smoothstep(12.0,57.0,q.x));
  float side=t.y-.26*max(0.0,t.x-5.0);
  float bright=.468+.17*exp(-sq((side+8.8)/7.6))-.046*sin(.18*side);
  bright+=.103*exp(-sq((t.x+17.0)/10.0)-sq((side+5.0)/7.2));
  float nail=length((t-vec2(-16.5,9.4))/vec2(12.3,4.1))-1.0;
  bright+=.12*exp(-sq(nail/.27))+.079*(1.0-smoothstep(-.4,.05,nail));
  float crease=t.x+.018*sq(t.y-3.0)-9.0;
  bright+=.035*sin(.73*crease)*exp(-sq(crease/5.2)-sq((t.y-6.0)/9.0));
  bright+=.158*exp(-abs(d)*.31)+.063*exp(-sq((t.x-25.0)/6.7));
  return mix(bg,vec3(.975,.983,1.055)*bright,mask);
}
// Tangent frame of a curved finger. The bend is distributed over a soft
// arc around the distal joint. Profile and lighting use the same local
// coordinates so the skin follows the joints through each change of pose.
vec3 profile(vec2 p,vec4 f,vec4 j) {
  vec2 a=normalize(j.zw-j.xy), b=normalize(f.xy-j.zw);
  vec2 axis=normalize(a+b);
  vec2 normal=vec2(axis.y,-axis.x);
  float k=dot(a,normal)/dot(a,axis);
  vec2 v=(p-j.zw)/f.z;
  float t=dot(v,axis);
  float lo=dot(j.xy-j.zw,axis)/f.z;
  float hi=dot(f.xy-j.zw,axis)/f.z;
  float h=clamp(t,lo,hi);
  float turn=sqrt(h*h+.154);
  float mid=(h-lo)/(hi-lo);
  float offset=-k*(turn-.047)+.077*sin(3.14*mid);
  float side=dot(v,normal)-offset;
  float r=.906+.112*exp(-sq((h-lo-.045)/.73))
          -.021*exp(-sq((h+.96)/.56))
          +.008*exp(-sq((h+.23)/.43))
          -.141*smoothstep(-.30,hi+.17,h);
  r+=.027*side*exp(-sq((h-lo-.45)/.55));
  float d=length(vec2(side,(t-h)*(t<lo?.99:1.13)))-r;
  return vec3(d*f.z,side/r,t);
}
float shade(vec2 p,vec4 f,vec4 j) {
  float d=profile(p-vec2(-3.3,5.3),f,j).x;
  float nearPad=length((p-f.xy-vec2(-1.0,6.0))/vec2(f.z,.8*f.z));
  return 1.0-.44*exp(-max(0.0,d)*.11)-.39*f.w*exp(-sq(nearPad*.98));
}
vec3 finger(vec3 bg,vec2 p,vec4 f,vec4 j) {
  float r=f.z;
  if(p.y<j.y-r-19.0 || p.y>f.y+r+16.0 || abs(p.x-f.x)>r+62.0) return bg;
  vec3 form=profile(p,f,j);
  float d=form.x;
  if(d>.6) return bg+uColor*.165*f.w*exp(-.225*d);
  float x=clamp(form.y,-1.0,1.0), h=form.z;
  vec2 a=normalize(j.zw-j.xy), b=normalize(f.xy-j.zw);
  float joint=dot(p-j.xy,normalize(a+b))/r;
  float end=dot(p-f.xy,normalize(a+b))/r;
  // A soft key light across the knuckle, a shadow beneath the bend and
  // a narrow reflection along the tendon. The pad turns away from the key.
  float z=sqrt(max(0.0,1.0-x*x-sq(min(0.0,joint)) - sq(max(0.0,end)*1.4)));
  float ridge=h+.14*x*x-.067*x;
  float cap=joint+.21*x-.19*x*x;
  float light=.499+.215*z+.055*x;
  light+=.098*exp(-sq((cap+.56)/.46))-.103*exp(-sq((cap-.04)/.48)-sq((x+.38)/.62));
  light+=.033*exp(-sq((joint-.68)/.44)-sq((x-.22)/.46));
  light+=.050*exp(-sq((x-.36+.095*sin(h*2.7))/.32));
  light-=.062*exp(-sq((x+.63)/.32)-sq((h+.13)/1.44));
  light-=.118*smoothstep(-.77,.25,ridge);
  light+=.059*exp(-sq((ridge+.34)/.32)-1.4*x*x);
  // Fine, broken folds rather than a periodic band across the whole joint.
  float c=ridge+.035*sin(5.3*x+.5);
  light+=exp(-3.7*sq(x-.11))*(.046*exp(-sq((c+.13)/.076))
    -.049*exp(-sq((c+.042)/.048))+.024*exp(-sq((c-.06)/.055))
    -.031*exp(-sq((c-.132+.06*x)/.043)));
  light+=.025*sin(23.0*cap)*exp(-9.0*sq(cap)-4.5*sq(x+.2));
  light+=.169*exp(-abs(d)*.37)+.044*exp(-abs(d)*.12);
  light-=.063*exp(-sq((end-.47)/.21));
  vec3 skin=mix(vec3(.958,.982,1.045),vec3(1.0,.993,1.025),
                smoothstep(.47,.81,light))*light;
  // Curved cuticle, asymmetric sidewalls and a short free nail edge.
  vec2 v=(p-f.xy)/r;
  vec2 q=vec2(dot(v,vec2(b.y,-b.x)),dot(v,b)+.16);
  q.x+=.057*q.y-.021;
  q.y+=.15*q.x*q.x;
  float rounding=mix(.485,.365,smoothstep(-.32,.37,q.y));
  vec2 edge=abs(q)-vec2(.543,.559)+rounding;
  edge.x+=.035*q.y+.062*q.y*q.y;
  float nail=length(max(edge,0.0))+min(max(edge.x,edge.y),.0)-rounding;
  skin*=1.0-.089*exp(-sq((nail-.023)/.056));
  skin+=.037*exp(-sq((nail-.106)/.058));
  float sheen=.070*exp(-sq((q.x-.20+.09*q.y)/.26));
  vec3 plate=vec3(1.0,.991,1.025)*(.667+sheen-.25*sq(q.x)+.055*q.y);
  plate+=.053*smoothstep(.417,.50,q.y+.12*q.x*q.x);
  plate+=.032*exp(-sq((q.y+.54-.53*q.x*q.x)/.13));
  skin=mix(skin,plate,1.0-smoothstep(-.046,.039,nail));
  float fade=f.w*(.031+.865*smoothstep(-2.11,.20,h));
  skin=mix(skin,skin*.595+uColor*.598,fade);
  skin+=uColor*.30*exp(-abs(d)*.57)*f.w;
  return mix(bg,skin,fillAt(d));
}
// Only the little finger rolls its proximal link over the far edge.
// Track its own PIP, including while held on a previous bass note.
vec2 pinkyBase() {
  // Match PlayerView.pinkyBase from the first hint on D to full reach on E.
  float extra=.25*max(0.0,149.0-uJ3.y);
  return uJ3.xy - vec2(.42,1.36)*max(0.0,uJ3.y-123.0+extra);
}
vec3 pinkyReach(vec3 bg,vec2 p) {
  vec2 a=pinkyBase(), b=uJ3.xy;
  if (b.y<=a.y || p.y>b.y+1.0) return bg;
  float r=uF3.z;
  float d=capsule(p,a,b,r*.98,r);
  float t=clamp((p.y-a.y)/(b.y-a.y),0.0,1.0);
  float x=clamp((p.x-mix(a.x,b.x,t))/r,-1.0,1.0);
  float l=.458+.20*sqrt(max(0.0,1.0-x*x))+.056*x;
  l+=.122*exp(-abs(d)*.39)+.078*exp(-sq((p.y-a.y+6.0)/7.0));
  l-=.089*exp(-sq((p.y-b.y+12.0)/7.0));
  vec3 skin=vec3(.964,.983,1.04)*l;
  float shadow=1.0-.33*exp(-max(0.0,d)*.13)*smoothstep(125.0,132.0,p.y)
                    *smoothstep(0.0,8.0,b.y-p.y);
  return mix(bg*shadow,skin,fillAt(d));
}
void main() {
  vec2 pos=FlutterFragCoord().xy;
  vec2 p=vec2(pos.x,pos.y-.091*(pos.x-260.0));
  vec2 uv=(pos-vec2(233.0,148.0))/vec2(309.0,252.0);
  vec3 col=mix(vec3(.092,.119,.155),vec3(.192,.245,.292),exp(-dot(uv,uv)*1.48));
  vec3 emptyScene=col;
  col=handBehind(col,p);
  if(p.y<127.0){
    // The metacarpals join the four proximal links behind the neck.
    float bridge=capsule(p,vec2(uF0.x-9.0,145.0),vec2(uF3.x-12.0,149.0),31.0,32.0);
    float rear=.42+.05*cos((p.x-uPalm.x)*.12)-.08*smoothstep(104.0,126.0,p.y);
    col=mix(col,vec3(.98,.995,1.08)*(rear+.19*exp(-abs(bridge)*.67)),fillAt(bridge));
    col=root(col,p,uF3,vec4(pinkyBase(),uJ3.zw));
    col=root(col,p,uF2,uJ2);
    col=root(col,p,uF1,uJ1);
    col=root(col,p,uF0,uJ0);
  }
  vec3 clean=guitar(emptyScene,p);
  // Behind the neck the palm is occluded. In front, blend the completed
  // skin once, so overlapping fingers do not accumulate opacity.
  vec3 rear=col;
  col=clean;
  if (distance(clean,emptyScene)<.00001) col=rear;
  if(p.y>125.0 && p.y<224.0) {
    col*=shade(p,uF0,uJ0)*shade(p,uF1,uJ1)*shade(p,uF2,uJ2)*shade(p,uF3,uJ3);
  }
  if(p.y>190.0) col=thumb(col,p);
  col=pinkyReach(col,p);
  // Blend the upper rim into the exposed link as the knuckle opens.
  float join=smoothstep(114.34,126.0,uJ3.y)
      *(1.0-smoothstep(-17.0,-6.0,p.y-uJ3.y))
      *(1.0-smoothstep(10.0,17.0,abs(p.x-uJ3.x+3.0)));
  col=mix(finger(col,p,uF3,uJ3),col,join);
  col=finger(col,p,uF2,uJ2);
  col=finger(col,p,uF1,uJ1);
  col=finger(col,p,uF0,uJ0);
  col=mix(col,clean,.15);
  fragColor=vec4(clamp(col,0.0,1.0),1.0);
}
