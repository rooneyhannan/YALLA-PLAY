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
uniform float uExtraFrets;
uniform float uPixel; // player units covered by one logical pixel
uniform float uRear; // 1 for the palm behind the image, 0 for strings and fingertips
uniform float uDepth; // 0 at full overview, 1 in the player's close view
uniform vec3 uStringColor;
uniform vec4 uWave; // launch x, distance, crest width, intensity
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
vec4 handBehind(vec4 bg,vec2 p) {
  vec2 q=p-vec2(uPalm.x,1.8*(uPalm.y-3.0));
  if(q.y<115.0 || q.y>=530.0 || q.x< -125.0 || q.x>max(145.0,.62*q.y-5.0)) return bg;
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
  return mix(bg,vec4(skin,1.0),fillAt(d)*(1.0-smoothstep(359.0,530.0,q.y)));
}
vec4 root(vec4 bg, vec2 p,vec4 f,vec4 j) {
  vec2 a=j.xy, b=vec2(mix(f.x-19.0,uPalm.x,.035),156.0);
  if(abs(p.x-clamp(p.x,min(a.x,b.x),max(a.x,b.x)))>f.z*1.16+1.0) return bg;
  float d=capsule(p,a,b,f.z*.975,f.z*1.16);
  if(d>.6) return bg;
  float t=clamp((p.y-a.y)/max(1.0,b.y-a.y),0.0,1.0);
  float x=(p.x-mix(a.x,b.x,t))/f.z;
  float l=.441+.068*t-.078*x+.066*sq(x)-.129*exp(-abs(p.y-126.0)/11.0);
  l+=.085*exp(-sq((t-.58-.12*x)/.125)-sq((x+.25)/.66));
  vec3 c=vec3(.98,.98,1.05)*l+.08*exp(-abs(d)*.55);
  return mix(bg,vec4(c,1.0),fillAt(d));
}

// Orthographic player view of the supplied OBJ, rendered with its five
// material maps. Neither frets nor vibrating string spans are in the bake.
// The rig runs in its original 13.6-unit rows. Map those rows to the
// measured string centres on the model, as in StringLayout in Dart.
const float scaleLength=1425.3723;
float wireSlope(float x) {
  return mix(.1152,.00095*(x-260.0)-.23,uDepth);
}
float heightScale() { return 1.0-.20*uDepth; }
float centerY() { return 166.0+5.0*uDepth; }
const float nutRatio=14.94/13.6;
const float saddleRatio=24.0/13.6;
float nutPosition(float m) {
  return uNeck.x+scaleLength*(1.0-1.0/m);
}
float runAt(float px,float z,float m) {
  float start=wireSlope(nutPosition(m))*z;
  return clamp((px-nutPosition(m)-start)*m/(scaleLength-start*m),0.0,1.0);
}
float nutRow(vec2 p,float m) {
  float a=wireSlope(nutPosition(m))*m;
  float x=(p.x-nutPosition(m))*m;
  float y=(p.y-centerY())/heightScale();
  float edge=y<0.0 ? -34.0 : 34.0;
  float outer=edge*mix(nutRatio,saddleRatio,runAt(p.x,edge,m));
  if(abs(y)>=abs(outer)) return 166.0+edge+(y-outer)*heightScale();
  if(x<=a*y/nutRatio) return 166.0+y/nutRatio;
  if(x>=scaleLength) return 166.0+y/saddleRatio;
  float b=scaleLength*nutRatio+(saddleRatio-nutRatio)*x+a*y;
  return 166.0+2.0*scaleLength*y/(b+sqrt(max(.0,b*b-4.0*a*saddleRatio*scaleLength*y)));
}

// Integrate both edges together at overview scale. A thin string can
// occupy less than one pixel, even through the middle of its highlight.
float wireCoverage(float d,float radius) {
  float aa=max(.56,.74*uPixel);
  return smoothstep(-aa,aa,d+radius)-smoothstep(-aa,aa,d-radius);
}

// Keep the playable rosewood face and fret markers. The sides, heel and
// shoulder behind it come from the same render as the head and the body.
vec4 board(vec4 bg,vec2 p,float m,float a,float rowY) {
  float y=rowY;
  float x=a/m;
  float f=-12.0*log2(max(.01,1.0-a/scaleLength));
  float n=floor(f+.5);
  float pitch=80.0*exp2((uNeck.y-n)/12.0);
  float dx=(f-n)*pitch*.972;
  float along=a;
  float w=y+.73*sin(.021*along+.044*y)+.23*sin(.055*along+.22*y);
  float grain=.017*sin(1.25*w)+.011*sin(3.21*w+.027*along)
    +.009*cos(5.41*w+.018*along)+.006*sin(9.71*w-.023*along);
  vec3 wood=vec3(.327,.250,.218)+grain+.035*cos(.117*w)
    +.06*exp(-sq((x-255.0)/140.0))-.074*smoothstep(183.0,223.0,y);
  float dotF=mod(ceil(f),12.0);
  float dotX=abs(fract(f)-.5)*pitch;
  bool dotted=f>0.0 && f<=20.0+4.0*uExtraFrets && (dotF==3.0 || dotF==5.0 || dotF==7.0 || dotF==9.0 || dotF==0.0);
  if(dotted) {
    float my=dotF==0.0 ? abs(y-166.0)-22.5 : y-166.0;
    wood=mix(wood,vec3(.75,.74,.70),fillAt(length(vec2(dotX,my*1.26))-6.0));
  }
  if(n>=0.0 && n<=20.0+4.0*uExtraFrets) {
    wood*=1.0-.43*exp(-sq((dx+2.3)/2.9));
    float chrome=.44+.44*exp(-sq((dx-.32)/.91))-.081*dx+.05*sin(.21*y);
    vec3 metal=vec3(.99,1.0,.99)*chrome;
    if(n==0.0) metal=vec3(.83,.756,.64)*(.91+.08*cos(dx*.63));
    float farView=smoothstep(1.0,3.2,uPixel);
    if(n>0.0) metal=mix(metal,vec3(.69,.7,.69),farView);
    wood=mix(wood,metal,wireCoverage(dx,n==0.0?3.5:1.88));
  }
  float axis=(p.x-nutPosition(m))*m;
  float v=p.y-centerY();
  float halfWidth=(49.6+.0181*axis)*heightScale();
  float side=v-(1.45+.00205*axis)*heightScale();
  float edge=abs(side)-halfWidth;
  // Hide the baked fingerboard tip under its projected end at the soundhole.
  float tip=985.0+55.0*abs(m*wireSlope(nutPosition(m)+985.0/m)-.1152);
  float boardEnd=mix(tip-.001*sq(v),1084.0,uExtraFrets);
  float face=fillAt(max(edge,max(-a-3.6,a-boardEnd)/m));
  if(side>0.0 && edge> -1.0 && a<boardEnd) {
    float depth=mix(4.0,2.0+8.5*smoothstep(0.0,55.0,a),uDepth)
        *(1.0-smoothstep(710.0,810.0,a));
    vec3 rim=mix(vec3(.122,.091,.080),vec3(.55,.41,.29),smoothstep(4.0,6.0,edge));
    rim+=.15*exp(-sq((edge-5.0)/1.2))+.4*grain;
    if(dotted) {
      float d=dotF==0.0 ? abs(dotX-4.0) : dotX;
      rim=mix(rim,vec3(.8),fillAt(length(vec2(d,(edge-2.7)*1.6))-1.9));
    }
    bg=mix(bg,vec4(rim,1.0),fillAt(max(-a-3.6,edge-depth)));
  }
  return mix(bg,vec4(wood,1.0),face);
}
// Premultiplied black over a translucent layer darkens the canvas below.
vec4 darkenLayer(vec4 color,float amount) {
  return mix(vec4(0.0,0.0,0.0,1.0),color,clamp(amount,0.0,1.0));
}
vec4 guitar(vec4 bg,vec2 p) {
  if(abs(p.y-166.0)>84.0) return bg;
  float m=exp2((1.0-uNeck.y)/12.0);
  float rowY=nutRow(p,m);
  float axis=(p.x-nutPosition(m))*m;
  // Invert PlayerView.screenX before looking up the physical fret.
  float zRow=rowY-166.0;
  float a=(axis-wireSlope(nutPosition(m))*zRow*m)/(1.0+.00095*uDepth*zRow);
  vec4 c=bg;
  if(a< -5.0 || axis>1436.0) return c;
  if(a<1086.0) c=board(c,p,m,a,rowY);
  float k=clamp(floor((rowY-132.0)/13.6+.5),0.0,5.0);
  float z=13.6*k-34.0;
  float dy=p.y-centerY()-z*heightScale()*mix(nutRatio,saddleRatio,runAt(p.x,z,m));
  float gauge=.36+.12*k+.36*smoothstep(2.0,5.0,k);
  float height=2.0+4.0*smoothstep(980.0,1040.0,a)*(1.0-smoothstep(1380.0,1425.0,axis));
  vec4 base=c;
  c=darkenLayer(c,1.0-.46*exp(-sq((dy-height)/(1.1+gauge))));
  float silver=.48+.39*exp(-sq((dy+.35*gauge)/(.66*gauge)))-.15*dy/gauge;
  silver+=.08*sin(4.05*a+.91*dy)*smoothstep(2.0,4.0,k);
  vec3 alloy=mix(vec3(1.0,.99,.96),vec3(1.0,.88,.71),smoothstep(2.0,5.0,k));
  float wide=smoothstep(.95,2.7,uPixel);
  silver=mix(silver,.85,wide);
  float mask=wireCoverage(dy,max(gauge,.225*uPixel));
  c=mix(c,vec4(alloy*silver,1.0),mask);
  // Light follows the exact vibrating span, even across the soundhole.
  // Limit the bloom to the selected string and handle subpixel wires.
  if(uWave.w>0.0 && abs(132.0+13.6*k-uNeck.z)<1.0) {
    float delta=abs(p.x-uWave.x)-uWave.y;
    float crest=uWave.w*exp(-sq(delta/max(1.0,uWave.z)));
    float wake=uWave.w*(1.0-smoothstep(-uWave.z,uWave.z,delta));
    // Both the halo and the wire fade. No tint ahead of the front.
    float energy=min(uWave.w,.78*wake+.76*crest);
    float spread=min(6.6,max(3.9,1.5*uPixel)+1.2*crest);
    float halo=exp(-sq(dy/spread))*.51*energy;
    float core=wireCoverage(dy,max(gauge+.32,.72*uPixel));
    vec3 shine=mix(uStringColor,vec3(1.0),.12+.78*crest);
    c=mix(c,vec4(uStringColor,1.0),halo);
    c=mix(c,vec4(shine,1.0),core*.97*energy);
  }
  return mix(base,c,fillAt(max(-a-3.7,axis-1427.9-.16*z)));
}

vec4 thumb(vec4 bg,vec2 p) {
  vec2 q=p-vec2(uPalm.x-92.0,230.0+1.6*(uPalm.y-3.0));
  if(q.x< -42.0 || q.x>57.0 || q.y< -38.0 || q.y>56.0) return bg;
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
  return mix(bg,vec4(vec3(.975,.983,1.055)*bright,1.0),mask);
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
  // Beyond the joint envelope the exponential shadow is below one
  // 8-bit color step. Avoid four full finger profiles across each fret.
  if(p.x < min(j.x,f.x)-f.z-78.0 || p.x > max(j.x,f.x)+f.z+78.0 ||
      p.y > f.y+f.z+78.0) return 1.0;
  float d=profile(p-vec2(-3.3,5.3),f,j).x;
  float nearPad=length((p-f.xy-vec2(-1.0,6.0))/vec2(f.z,.8*f.z));
  return 1.0-.44*exp(-max(0.0,d)*.11)-.39*f.w*exp(-sq(nearPad*.98));
}
vec4 finger(vec4 bg,vec2 p,vec4 f,vec4 j) {
  float r=f.z;
  if(p.y<j.y-r-19.0 || p.y>f.y+r+16.0 || abs(p.x-f.x)>r+62.0) return bg;
  vec3 form=profile(p,f,j);
  float d=form.x;
  if(d>.6) return mix(bg,vec4(uColor,1.0),.165*f.w*exp(-.225*d));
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
  return mix(bg,vec4(skin,1.0),fillAt(d));
}
// Only the little finger rolls its proximal link over the far edge.
// Track its own PIP, including while held on a previous bass note.
vec2 pinkyBase() {
  // Match PlayerView.pinkyBase from the first hint on D to full reach on E.
  float extra=.25*max(0.0,149.0-uJ3.y);
  return uJ3.xy - vec2(.42,1.36)*max(0.0,uJ3.y-123.0+extra);
}
vec4 pinkyReach(vec4 bg,vec2 p) {
  vec2 a=pinkyBase(), b=uJ3.xy;
  if (b.y<=a.y || p.y>b.y+1.0 || abs(p.x-b.x)>96.0) return bg;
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
  return mix(darkenLayer(bg,shadow),vec4(skin,1.0),fillAt(d));
}
void main() {
  vec2 pos=FlutterFragCoord().xy;
  vec2 p=vec2(pos.x,pos.y-.091*(pos.x-260.0));
  // Flutter draws the instrument between these two transparent passes.
  vec4 col=vec4(0.0);
  if(uRear>.5) {
    col=handBehind(col,p);
    if(p.y<127.0+8.0*uDepth){
      // The metacarpals join the four proximal links behind the neck.
      float bridge=capsule(p,vec2(uF0.x-9.0,145.0),vec2(uF3.x-12.0,149.0),31.0,32.0);
      float rear=.42+.05*cos((p.x-uPalm.x)*.12)-.08*smoothstep(104.0,126.0,p.y);
      col=mix(col,vec4(vec3(.98,.995,1.08)*(rear+.19*exp(-abs(bridge)*.67)),1.0),fillAt(bridge));
      col=root(col,p,uF3,vec4(pinkyBase(),uJ3.zw));
      col=root(col,p,uF2,uJ2);
      col=root(col,p,uF1,uJ1);
      col=root(col,p,uF0,uJ0);
    }
    fragColor=col*.85;
    return;
  }
  vec4 clean=guitar(col,p);
  col=clean;
  if(uPalm.y<0.0 || abs(p.x-uPalm.x)>310.0 || p.y< -130.0 || p.y>294.0) {
    fragColor=vec4(clamp(clean.rgb,vec3(0.0),vec3(clean.a)),clean.a);
    return;
  }
  float rowY=nutRow(p,exp2((1.0-uNeck.y)/12.0));
  if(rowY>125.0 && rowY<224.0) {
    col=darkenLayer(col,shade(p,uF0,uJ0)*shade(p,uF1,uJ1)*shade(p,uF2,uJ2)*shade(p,uF3,uJ3));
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
  fragColor=vec4(clamp(col.rgb,vec3(0.0),vec3(col.a)),col.a);
}
