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

// String coordinates are defined at the nut (13.6 per course). Each
// straight line starts on the slanted nut and ends on the 24-unit saddle
// grid. Keep the 166 centre line fixed, including during camera tracking.
const float scaleLength=1425.38;
const float fan=24.0/13.6-1.0;
float nutPosition(float m) {
  return uNeck.x+scaleLength*(1.0-1.0/m);
}
float nutSlope(float nut) {return .00095*(nut-260.0)-.23;}
float runAt(float px,float z,float m) {
  float nut=nutPosition(m);
  float shear=nutSlope(nut);
  float start=nut+shear*(z-8.0);
  return clamp((px-start)*m/(scaleLength-shear*m*(z-8.0)),0.0,1.0);
}
// Invert y = z * (1 + fan * runAt(x,z,m)). The rationalized root
// avoids cancellation near the centre string pair. Retain the original
// edge and binding widths outside the two outer strings.
float nutRow(vec2 p,float m) {
  float nut=nutPosition(m);
  float a=nutSlope(nut)*m;
  float x=(p.x-nut)*m+8.0*a;
  float span=scaleLength+8.0*a;
  float y=p.y-166.0;
  float edge=y<0.0 ? -34.0 : 34.0;
  float shift=edge*fan*runAt(p.x,edge,m);
  if(abs(y)>=34.0+abs(shift)) return p.y-shift;
  if(x<=a*y) return p.y;
  if(x>=span) return 166.0+y/(1.0+fan);
  float b=span+fan*x+a*y;
  return 166.0+2.0*span*y/(b+sqrt(max(.0,b*b-4.0*a*(1.0+fan)*span*y)));
}

// Inverse perspective of PlayerView.surface. Grain, frets and markers all
// stay on the same piece of wood when the camera travels.
vec3 board(vec3 bg,vec2 p,float m) {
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
  float dy=(y-(132.0+13.6*k))*(1.0+fan*runAt(p.x,13.6*k-34.0,m));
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

// Fixed scale coordinates, measured from the nut. No screen-space textures:
// grain, hardware and reflections travel with the instrument.
float boxRound(vec2 p,vec2 size,float r){
  vec2 q=abs(p)-size+r;
  return length(max(q,0.0))+min(0.0,max(q.x,q.y))-r;
}
float fleck(vec2 tile) {
  vec3 v=fract(tile.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float figure(vec2 uv) {
  vec2 cell=floor(uv);
  vec2 r=fract(uv);
  r=r*r*(3.0-2.0*r);
  return mix(mix(fleck(cell),fleck(cell+vec2(1.0,0.0)),r.x),
             mix(fleck(cell+vec2(0.0,1.0)),fleck(cell+vec2(1.0)),r.x),r.y)-.5;
}
float glint(float x,float width) {return exp(-sq(x/width));}
vec3 shell(vec2 p) {
  float cloud=figure(p*.17)+.46*figure(p*.43);
  return vec3(.83,.82,.75)+vec3(.13,.25,.24)*cloud+.073*cos(.34*p.x+.19*p.y+7.0*cloud);
}
// Polished nickel picks up a bright softbox, a dark horizon and warm bounce.
vec3 nickel(float n) {
  float s=.32+.32*smoothstep(-.86,-.14,n)-.46*smoothstep(-.12,.02,n)
    +.50*smoothstep(.22,.80,n)+.56*glint(n+.52,.23)
    +.48*glint(n-.65,.10)+.46*glint(n+.91,.056);
  return vec3(.957,.985,1.04)*s+vec3(.108,.065,.022)*smoothstep(.0,.5,n);
}
// At the bass side the fretboard face ends at 212 and the lower
// binding at 223. Both contours leave the nut on the neck tangent,
// then ease into the wider shoulder behind the first tuning key.
float bassEdge(float x) {
  float run=max(0.0,-x);
  float heel=46.0-.018*min(run,16.0);
  return mix(heel,82.0,smoothstep(16.0,89.0,run));
}
float crest(vec2 h) {
  float y=abs(h.y);
  float w=h.y>0.0 ? bassEdge(h.x) : 43.0+28.0*smoothstep(0.0,74.0,-h.x);
  float tip=307.0-10.0*smoothstep(0.0,49.0,y)+5.0*smoothstep(49.0,71.0,y);
  vec2 v=vec2(-h.x-tip,y-w)+8.0;
  return max(h.x-3.0,length(max(v,0.0))+min(0.0,max(v.x,v.y))-8.0);
}
vec3 machine(vec3 c,vec2 key) {
  float x=key.x, y=key.y;
  float shaft=boxRound(key-vec2(0.0,78.0),vec2(5.1,26.0),2.0);
  c=mix(c,nickel(x*.195)*(.71+.26*smoothstep(66.0,91.0,y)),fillAt(shaft));
  float collar=boxRound(key-vec2(0.0,75.0),vec2(8.7,7.0),1.8);
  c=mix(c,nickel(x*.115)*(.84+.23*glint(y-80.0,1.1)),fillAt(collar));
  float bush=boxRound(key-vec2(0.0,92.0),vec2(7.7,3.8),.9);
  c=mix(c,nickel(x*.13)*(.53+.43*glint(y-93.0,1.35)),fillAt(bush));
  // Scalloped paddles. The beveled rim and the flat face reflect separately.
  vec2 v=key-vec2(0.0,109.0);
  float width=19.8+3.1*smoothstep(-12.0,8.0,v.y);
  float wing=boxRound(vec2(v.x,v.y+.007*v.x*v.x),vec2(width,14.4),6.2);
  float lower=boxRound(vec2(v.x,v.y-5.0+.007*v.x*v.x),vec2(width,14.4),6.2);
  c=mix(c,nickel(v.x*.044)*.76,fillAt(lower));
  vec3 face=nickel(-.32+.027*v.x+.016*v.y)*.71+vec3(.31,.30,.286);
  vec3 bevel=nickel(.032*v.x-.054*v.y+.2*sin(wing));
  c=mix(c,mix(bevel,face,fillAt(wing+3.2))+.21*glint(wing+2.6,.59),fillAt(wing));
  return c;
}
vec3 headstock(vec3 c,vec2 h) {
  float ax=abs(h.y);
  float side=h.y<0.0 ? -1.0 : 1.0;
  float peg=clamp(floor((-h.x-70.0)/74.0+.5),0.0,2.0);
  float along=h.x+70.0+74.0*peg;
  float shoulder=smoothstep(0.0,95.0,-h.x);
  float depth=crest(h-vec2(3.0*shoulder,11.0+2.0*shoulder));
  float edge=crest(h);
  if(abs(along)<26.0 && ax>44.0) {
    float stemOffset=h.y>0.0 ? 11.0 : 0.0;
    c=machine(c,vec2(along-2.0,abs(h.y-8.5)-peg*1.6-stemOffset));
  }
  vec3 sides=vec3(.166,.072,.044)+.018*sin(depth*1.63)+.072*glint(depth+2.4,1.5);
  sides*=.67+.40*glint(h.x+90.0,45.0);
  if(h.y>0.0){
    // Carry the fretboard's dark lip and maple binding around the
    // shoulder. Fade to the darker headstock wood along the grain.
    float lip=h.y-bassEdge(h.x);
    vec3 maple=mix(vec3(.122,.091,.080),vec3(.55,.41,.29),smoothstep(4.0,6.0,lip));
    maple+=.15*glint(lip-5.0,1.2);
    sides=mix(maple,sides,smoothstep(8.0,92.0,-h.x));
  }
  c=mix(c,sides,fillAt(depth));
  if(edge>1.0) return c;
  float grain=figure(h*vec2(.020,.53))+.55*figure(h*vec2(.016,.095));
  float light=glint(h.x+1.24*h.y+173.0,91.0);
  vec3 veneer=vec3(.060,.039,.037)+vec3(.055,.032,.024)*grain;
  veneer+=vec3(.058,.071,.091)*light+.042*glint(h.x+.6*h.y+42.0,22.0);
  veneer+=.12*glint(edge+1.15,.84)+.061*glint(h.y+56.0,8.0);
  veneer=mix(veneer,vec3(.89,.71,.46)*(.64+.37*light),fillAt(abs(edge+4.0)-.83)*(h.y>0.0 ? smoothstep(7.0,37.0,-h.x) : 1.0));
  // Mother-of-pearl marquetry on the crown.
  vec2 v=h+vec2(263.0,0.0);
  vec2 leaf=vec2(v.x+.46*ax,ax-.34*v.x);
  float motif=min(abs(leaf.x)*.71+abs(leaf.y-15.0)*.62-4.9,
                  abs(v.x)*.51+ax-6.4);
  motif=min(motif,abs(v.x+18.0)*.84+ax-3.1);
  veneer=mix(veneer,shell(h),fillAt(motif));
  // The washer, hex nut and capstan are at different heights.
  vec2 st=vec2(along,h.y-side*(46.0-peg*1.1+step(h.y,0.0)*2.0));
  if(abs(st.x)<26.0 && abs(st.y)<32.0) {
    float washer=length(st);
    float castRadius=length((st-vec2(5.0,6.0))*vec2(.96,.91));
    veneer*=1.0-.84*fillAt((castRadius-14.0)*.17);
    float az=(st.x*.8+st.y*.6)/max(.01,washer);
    veneer=mix(veneer,nickel(az)*(.62+.43*glint(washer-13.0,.95)),fillAt(washer-14.6));
    vec2 z=st+vec2(.6,1.85);
    vec2 a=abs(z);
    float hex=max(a.y,.8660254*a.x+.5*a.y);
    float facet=a.y>.8660254*a.x+.5*a.y ? .38*sign(z.y) : .59*sign(z.x)+.20*sign(z.y);
    vec3 nut=nickel(facet)*(.72+.38*glint(hex-10.2,.7));
    nut=mix(nut,vec3(.81,.825,.85)-.18*az,fillAt(hex-8.9));
    veneer=mix(veneer,nut,fillAt(hex-11.2));
    veneer=mix(veneer,vec3(.081,.069,.059),fillAt(length(z)-7.7));
    float stem=boxRound(st+vec2(1.7,7.7),vec2(5.9,8.5),4.4);
    vec3 post=nickel((st.x+1.7)/6.0);
    veneer=mix(veneer,post,fillAt(stem));
    float wind=boxRound(st+vec2(1.65,7.2),vec2(7.1,4.0),2.2);
    vec3 wire=mix(vec3(.99,.78,.49),vec3(.95,.956,.97),step(h.y,0.0));
    float coil=.67+.31*cos(3.25*st.y+.33*st.x);
    veneer=mix(veneer,wire*coil*(.55+.65*post),fillAt(wind));
  }
  for(int i=0;i<3;i++){
    float k=float(i);
    vec2 start=vec2(0.0,side*(34.0-13.6*k));
    vec2 end=vec2(-71.6-74.0*k,side*(40.0-1.1*k+step(h.y,0.0)*2.0)-8.0);
    float radius=h.y>0.0 ? 1.28-.18*k : .55+.11*k;
    float shadow=capsule(h-vec2(1.0,3.4),start,end,1.35,1.75);
    veneer*=1.0-.68*fillAt(shadow*.55);
    float line=capsule(h,start,end,radius,radius);
    vec3 wire=h.y>0.0 ? vec3(.94,.849,.695) : vec3(.932,.947,.972);
    veneer=mix(veneer,wire*(.83+.24*glint(line+.8,.51)),fillAt(line));
  }
  vec2 cap=(st+vec2(2.1,14.1))*vec2(1.0,1.19);
  float r=length(cap);
  vec3 crown=nickel(.12*cap.x+.069*cap.y);
  crown=mix(crown,vec3(.85,.854,.86)-.037*cap.y,fillAt(r-4.1));
  crown+=.25*glint(r-4.6,.55);
  veneer=mix(veneer,crown,fillAt(r-5.94));
  return mix(c,veneer,fillAt(edge));
}

// Two elliptical bouts connected by a radiused waist. Distances are
// measured on the top plate, before the tilt towards the player.
float outline(vec2 q){
  float upper=length((q-vec2(1053.0,0.0))*vec2(1.10,.938))-285.0;
  float lower=length((q-vec2(1550.0,0.0))*vec2(1.075,.96))-399.0;
  float rim=softMin(upper,lower,135.0);
  // A rounded cutaway on the treble shoulder leaves the upper frets clear.
  float scoop=length((q-vec2(795.0,-117.0))*vec2(.69,1.0))-78.0;
  return -softMin(-rim,scoop,27.0);
}
// Project a single set of ribs between the top and the back. The
// depth axis has a longitudinal component towards the neck as well
// as one towards the player. A vertical translation alone collapses
// the two bindings into a wedge at the neck joint.
const vec2 bodyDepth=vec2(-62.0,76.0);
float ribSilhouette(vec2 q,float front,float back) {
  // Closest point along the extrusion through each elliptical bout.
  bool upper=q.x<1220.0;
  vec2 centre=upper ? vec2(1053.0,0.0) : vec2(1550.0,0.0);
  vec2 axes=upper ? vec2(1.10,.938) : vec2(1.075,.96);
  vec2 ray=bodyDepth*axes;
  float u=clamp(dot((q-centre)*axes,ray)/dot(ray,ray),0.0,1.0);
  float sides=min(min(front,back),outline(q-u*bodyDepth));
  if(q.x<985.0 && q.y<0.0){
    // Include the tip of the cutaway as it sweeps across the depth.
    float v=clamp(dot(q-vec2(865.0,-203.0),bodyDepth)/dot(bodyDepth,bodyDepth),0.0,1.0);
    sides=min(sides,outline(q-v*bodyDepth));
  }
  return sides;
}
vec3 rosewood(vec2 q,float edge,float rear) {
  float t=clamp(edge/max(1.0,edge-rear),0.0,1.0);
  float x=q.x-.11*q.y;
  float curl=sin(.018*x+4.0*t);
  float g=figure(vec2(x*.011,t*38.0+curl))+.43*figure(vec2(x*.027,t*105.0));
  float l=.52+.27*sin(x*.016)+.14*sin(x*.041)+.29*t+.30*g;
  vec3 wall=vec3(.30,.073,.040)*l+vec3(.023,.011,.014);
  wall+=vec3(.16,.135,.117)*(.21+.79*t)*glint(x+18.0*t-1484.0,39.0);
  wall+=.082*glint(x-982.0,64.0)+.038*glint(x-1670.0,51.0);
  wall*=.64+.36*smoothstep(0.0,.22,t);
  wall=mix(wall,vec3(.61,.49,.32),fillAt(abs(rear+3.0)-1.4));
  return wall+.058*glint(edge-1.6,.9);
}
vec3 spruceTop(vec2 p,float d){
  // Quarter-sawn, bookmatched halves. Pores, latewood lines and wider
  // color changes all follow the same slightly wandering grain.
  float y=abs(p.y);
  float w=y+.52*sin(.012*p.x+.063*y)+.55*figure(p*vec2(.007,.026));
  float drift=figure(vec2(.003*p.x,w*.047));
  float lines=figure(vec2(.012*p.x,.42*w+drift));
  float fiber=figure(vec2(.035*p.x,w*1.4));
  float grain=.052*drift+.056*lines+.042*fiber-.043*smoothstep(.22,.53,lines);
  vec3 wood=vec3(.902,.658,.337)+vec3(.68,1.0,1.02)*grain;
  wood+=vec3(.028,.044,.061)*sin(.006*p.x-.003*p.y+.7);
  wood+=.006*sign(p.y)-.055*glint(y,.5);
  wood-=vec3(.080,.136,.112)*exp(min(d,0.0)*.023);
  wood+=vec3(.036,.054,.072)*glint(p.x+.62*p.y-1110.0,262.0);
  return wood;
}
vec3 soundhole(vec3 wood,vec2 v,float r) {
  vec3 line=vec3(.183,.082,.048);
  float bands=min(abs(r-106.0),abs(r-133.0));
  wood=mix(wood,line,fillAt(abs(bands-1.65)-.86));
  wood=mix(wood,line,fillAt(abs(r-119.5)-7.35));
  wood=mix(wood,vec3(.975,.875,.693),fillAt(abs(r-119.5)-5.73));
  wood=mix(wood,line,fillAt(abs(r-119.5)-4.25));
  if(abs(r-119.5)<3.7) {
    vec3 inlay=shell(v)+vec3(-.092,.014,.032)*sin(.18*v.x+.4*v.y);
    wood=mix(wood,inlay,fillAt(abs(r-119.5)-2.94));
  }
  wood=mix(wood,vec3(.34,.18,.073),fillAt(r-99.0));
  if(r<99.0) {
    vec2 back=v-vec2(-7.0,73.0);
    float inner=length(back);
    float light=.18+.82*glint(inner,91.0);
    vec3 inside=vec3(.28,.124,.063)*light+.018*figure(back*vec2(.023,.32));
    float seam=abs(back.y);
    inside=mix(inside,vec3(.61,.375,.182)*light,fillAt(seam-8.0));
    float brace=abs(back.x+54.0);
    inside*=1.0-.72*glint(brace-9.0,6.0);
    inside=mix(inside,vec3(.74,.482,.244)*(.35+.60*smoothstep(-60.0,-57.0,back.x))*light,fillAt(brace-7.5));
    float nearEdge=length(v-vec2(-1.0,9.0));
    inside*=.35+.65*smoothstep(0.0,38.0,98.0-nearEdge);
    vec3 cut=vec3(.43,.227,.089)*(.62+.28*glint(r-95.5,1.5));
    inside=mix(inside,cut,smoothstep(97.0,98.0,nearEdge));
    wood=mix(wood,inside,fillAt(r-97.0));
  }
  return wood+.19*glint(r-99.5,.84);
}
float bridgeEdge(vec2 b){
  float y=abs(b.y);
  float front=-b.x-29.0+6.0*smoothstep(48.0,141.0,y);
  float belly=b.x-49.0+34.0*smoothstep(24.0,113.0,y);
  return -softMin(-max(front,belly),142.0-y,13.0);
}
vec3 bridgeWood(vec3 top,vec2 b,float dy){
  float edge=bridgeEdge(b);
  float shadow=bridgeEdge(b-vec2(3.0,11.0));
  top*=1.0-.48*fillAt(shadow*.13)-.28*glint(max(0.0,edge),4.0);
  if(edge>1.0) return top;
  float grain=figure(b*vec2(.72,.023))+.54*figure(b*vec2(.121,.013));
  float wing=smoothstep(66.0,136.0,abs(b.y));
  vec3 ebony=vec3(.136,.082,.059)+.046*grain;
  ebony+=.10*glint(abs(b.y)-102.0,24.0)+.036*glint(b.x+17.0,10.0);
  ebony+=.15*glint(edge+2.1,1.19)*(.65-.34*sign(b.x))-.048*glint(edge,.85);
  ebony+=.032*wing;
  float bone=boxRound(vec2(b.x+10.0-.057*b.y,b.y),vec2(4.5,70.0),3.7);
  ebony*=1.0-.76*fillAt((bone-2.0)*.39);
  ebony=mix(ebony,vec3(.96,.887,.718)*(.94+.064*glint(b.x+11.5-.057*b.y,1.7)),fillAt(bone));
  vec2 stud=vec2(b.x-14.0+.0017*b.y*b.y,dy);
  float pin=length(stud);
  ebony*=1.0-.85*fillAt((length(stud-vec2(1.7,2.4))-8.2)*.48);
  vec3 dome=vec3(.971,.872,.691)*(.60+.39*glint(pin,6.6)-.039*stud.y);
  dome=mix(dome,vec3(.086,.045,.026),fillAt(pin-3.63));
  dome=mix(dome,vec3(.734,.678,.582),fillAt(pin-1.9));
  dome+=.34*glint(length(stud+vec2(2.4,3.8)),1.44);
  ebony=mix(ebony,dome,fillAt(pin-7.28));
  return mix(top,ebony,fillAt(edge));
}
vec3 soundboard(vec3 bg,vec2 q,float a,vec2 p,float m,float rowY){
  float d=outline(q);
  float back=outline(q-bodyDepth);
  vec3 c=bg;
  if(d> -1.0 && d<111.0){
    float rim=ribSilhouette(q,d,back);
    if(rim<1.0){
      vec3 side=rosewood(q,d,back);
      // The fretboard overhang casts a short shadow on the ribs too.
      float gap=max(0.0,abs(rowY-174.0)-49.0);
      float shade=(1.0-smoothstep(865.0,975.0,q.x))*glint(gap,15.0);
      c=mix(c,side*(1.0-.44*shade),fillAt(rim));
    }
  }
  if(d>1.0) return c;
  vec3 top=spruceTop(q,d);
  float x=q.x;
  vec2 v=q-vec2(1201.0,0.0);
  float r=length(v);
  // Translucent tortoiseshell pickguard laid just outside the rosette.
  if(v.y< -62.0 && abs(v.x)<212.0) {
    vec2 u=v-vec2(19.0,-153.0);
    float blank=length(vec2(u.x*.56,u.y+.0015*u.x*u.x))-(91.0-.12*u.x);
    float guard=-softMin(-blank,r-139.0,23.0);
    if(guard<2.0) {
      float amber=figure(v*.031)+.58*figure(v*.092)+.23*figure(v*.27);
      vec3 tortoise=mix(vec3(.091,.030,.023),vec3(.46,.104,.032),smoothstep(.0,.68,amber));
      tortoise+=.068*glint(guard+1.1,.71)+.048*glint(u.x-55.0,38.0);
      top=mix(top,tortoise,fillAt(guard));
    }
  }
  if(r<139.0) top=soundhole(top,v,r);
  // Glossy finish and multi-ply binding. Keep the hole free of reflections.
  float stripe=q.x+.54*q.y+.00062*sq(q.y)-1096.0;
  float sheen=.048*glint(stripe,132.0)+.086*glint(stripe-54.0,36.0);
  sheen+=.051*glint(q.x+.34*q.y-1742.0,76.0)*smoothstep(80.0,318.0,q.y);
  top+=vec3(.79,.90,1.0)*sheen*smoothstep(99.0,103.0,r);
  top=mix(top,vec3(.177,.084,.049),fillAt(-d-11.2));
  top=mix(top,vec3(.96,.816,.602),fillAt(abs(d+8.0)-.89));
  top=mix(top,vec3(.949,.864,.689)*(.92-.00028*q.y),fillAt(-d-5.0));
  top+=.16*glint(d+2.15,1.16)-.13*glint(d,.72);
  // Contact shadow cast by the fretboard extension.
  float y=q.y/1.09;
  float dist=length(vec2(max(0.0,a-1087.0),max(0.0,abs(rowY-181.0)-51.0)));
  top*=1.0-.47*glint(dist,11.0)-.23*glint(dist,2.8);
  if(x>980.0 && x<1522.0 && abs(y)<162.0){
    // Each pin stays fixed in the bridge. The six string centres are
    // collinear with the corresponding nut slots and fret contacts.
    float row=clamp(floor((rowY-166.0)/13.6+3.0),0.0,5.0);
    float z=(row-2.5)*13.6;
    float dy=y-z*(1.0+fan*runAt(p.x,z,m));
    vec2 b=vec2(x-1435.0,y);
    float pinY=(row-2.5)*24.0;
    if(x>1380.0) top=bridgeWood(top,b,y-pinY);
    if(x<1442.7-.0017*pinY*pinY){
      float gauge=.50+.135*row+.24*smoothstep(2.0,5.0,row);
      float height=1.0-smoothstep(1398.0,1427.0,x);
      float below=y-1.8-7.2*height;
      float spread=13.6*(1.0+fan*runAt(p.x,0.0,m));
      float nearest=clamp(floor(below/spread+3.0),0.0,5.0);
      float shadowZ=(nearest-2.5)*13.6;
      float shadeY=shadowZ*(1.0+fan*runAt(p.x,shadowZ,m));
      top*=1.0-.33*glint(below-shadeY,1.2+1.24*height)*smoothstep(98.0,110.0,r);
      vec3 steel=mix(vec3(.99,.995,1.0),vec3(1.0,.839,.594),smoothstep(1.0,4.0,row));
      float winding=.075*cos(4.04*x+.87*dy)*smoothstep(1.0,4.0,row);
      float l=.49+.55*glint(dy+.34*gauge,.69*gauge)-.16*dy/gauge+winding;
      top=mix(top,steel*l,fillAt(abs(dy)-gauge));
    }
  }
  return mix(c,top,fillAt(d));
}
vec3 guitar(vec3 bg,vec2 p) {
  float m=exp2((1.0-uNeck.y)/12.0);
  float rowY=nutRow(p,m);
  float t=clamp(rowY-174.0,-48.0,49.0);
  float x=260.0+(p.x-260.0+.23*t)/(1.0+.00095*t)-uNeck.x;
  float a=1425.38+(x-1425.38)*m;
  float y=p.y-166.0;
  float face=1425.38+(p.x-uNeck.x-1425.38)*m+.06*y;
  vec2 q=vec2(face,y*1.09);
  vec3 c=bg;
  // Use one longitudinal axis for the neck and headstock. The nut's
  // cross-axis is also the axis of each opposed pair of tuning machines.
  float nut=nutPosition(m);
  float dx=(p.x-nut-nutSlope(nut)*(y-8.0))*m;
  if(dx<4.0 && dx> -315.0 && abs(y)<162.0) {
    c=headstock(c,vec2(dx,y));
  }
  if(face>630.0 && face<1975.0 && y> -420.0 && y<520.0) {
    c=soundboard(c,q,a,p,m,rowY);
  }
  if(rowY>125.0 && rowY<224.0 && a> -5.0 && a<1089.0){
    // At the nut composite each antialiased boundary only once. Using
    // the already blended head as backdrop would double the lower edge.
    vec3 under=c;
    if(a<5.0 && rowY>221.0) under=bg;
    c=mix(c,board(under,vec2(p.x,rowY),m),fillAt(max(-a-3.6,a-1084.0)/m));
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
  float rowY=nutRow(p,exp2((1.0-uNeck.y)/12.0));
  if(rowY>125.0 && rowY<224.0) {
    col*=shade(p,uF0,uJ0)*shade(p,uF1,uJ1)*shade(p,uF2,uJ2)*shade(p,uF3,uJ3);
  }
  if(rowY>190.0) col=thumb(col,vec2(p.x,rowY));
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
