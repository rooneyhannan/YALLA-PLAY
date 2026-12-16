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
  float wrist=capsule(q,vec2(57.0,265.0),vec2(149.0,414.0),49.0,60.0);
  vec2 v=q-vec2(10.0,214.0);
  float heel=length(vec2(v.x*.776,v.y-.065*v.x))-80.0;
  vec2 w=q-vec2(-38.0,254.0);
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
  float arm=q.x-.59*q.y+105.0;
  l+=smoothstep(281.0,341.0,q.y)*(.053*exp(-sq((arm-24.0)/18.0))
       -.034*exp(-sq((arm+5.0)/11.0)));
  vec3 skin=vec3(.95,.982,1.048)*l+vec3(.126)*exp(-abs(d)*.53);
  return mix(bg,skin,fillAt(d));
}
vec3 root(vec3 bg, vec2 p,vec4 f,vec4 j) {
  vec2 a=j.xy, b=vec2(mix(f.x+8.0,uPalm.x,.11),163.0);
  float d=capsule(p,a,b,f.z*.97,f.z*1.29);
  float t=clamp((p.y-a.y)/max(1.0,b.y-a.y),0.0,1.0);
  float x=(p.x-mix(a.x,b.x,t))/f.z;
  float l=.445+.10*t+.06*x+.112*sq(x)-.10*exp(-abs(p.y-126.0)/11.0);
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
  float grain=.026*sin(1.25*w)+.015*sin(3.21*w+.027*along)
    +.014*cos(5.41*w+.018*along)+.012*sin(9.71*w-.023*along);
  vec3 wood=vec3(.302,.224,.193)+grain+.035*cos(.117*w)
    +.06*exp(-sq((x-255.0)/140.0))-.104*smoothstep(183.0,223.0,y);
  if(y>212.0) {
    float mark=abs(ceil(f)-5.0);
    wood=mix(vec3(.122,.091,.080),vec3(.55,.41,.29),smoothstep(216.0,218.0,y));
    wood+=.15*exp(-sq((y-217.0)/1.2))+.4*grain;
    if(mark<.5 || abs(ceil(f)-3.0)<.5 || abs(ceil(f)-7.0)<.5)
      wood=mix(wood,vec3(.76),fillAt(length(vec2((fract(f)-.5)*pitch,(y-215.0)*1.6))-1.9));
  } else {
    float dotF=mod(ceil(f),12.0);
    float dotX=abs(fract(f)-.5)*pitch;
    if(f>0.0 && (dotF==3.0 || dotF==5.0 || dotF==7.0 || dotF==9.0 || dotF==0.0)) {
      float my=dotF==0.0 ? abs(y-166.0)-22.5 : y-166.0;
      wood=mix(wood,vec3(.75,.74,.70),fillAt(length(vec2(dotX,my*1.26))-6.0));
    }
    if(n>=0.0) {
      wood*=1.0-.52*exp(-sq((dx+2.3)/2.9));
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

vec3 thumb(vec3 bg,vec2 p) {
  vec2 q=p-vec2(uPalm.x-92.0,230.0+1.6*(uPalm.y-3.0));
  vec2 t=vec2(q.x*.74+q.y*.673,-q.x*.673+q.y*.74);
  float d=capsule(t,vec2(-9.0,1.0),vec2(17.0,-3.0),17.7,23.0);
  d=softMin(d,capsule(q,vec2(15.0,16.0),vec2(53.0,26.0),23.5,26.5),17.0);
  float mask=fillAt(d)*(1.0-smoothstep(12.0,59.0,q.x));
  float bright=.49+.19*exp(-sq((t.y+11.0)/10.0))-.05*sin(.12*t.y);
  float nail=length((t-vec2(-10.0,11.8))/vec2(14.0,4.9))-1.0;
  bright+=.133*exp(-sq(nail/.28))+.081*(1.0-smoothstep(-.4,.05,nail));
  bright+=.025*sin(.29*t.x+.027*sq(t.y))*exp(-sq((t.x-15.0)/8.0));
  bright+=.17*exp(-abs(d)*.29)+.034*exp(-sq((t.x-11.0)/2.2));
  return mix(bg,vec3(.975,.983,1.055)*bright,mask);
}
float fingerDist(vec2 p,vec4 f,vec4 j) {
  // Blend tangents around the last joint without a knobby silhouette.
  vec2 mid=mix(j.zw,(j.xy+2.0*f.xy)/3.0,.29);
  float a=capsule(p,j.xy,mid,f.z,f.z*.894);
  float b=capsule(p,mid,f.xy,f.z*.895,f.z*.787);
  return softMin(a,b,f.z*.154);
}
float shade(vec2 p,vec4 f,vec4 j) {
  float d=fingerDist(p-vec2(-4.3,6.0),f,j);
  return 1.0-.52*exp(-max(0.0,d)*.131)-.20*f.w*exp(-max(0.0,d)*.54);
}
vec3 finger(vec3 bg,vec2 p,vec4 f,vec4 j) {
  float r=f.z;
  if(p.y<j.y-r-21.0 || p.y>f.y+r+19.0 || abs(p.x-f.x)>r+59.0) return bg;
  float d=fingerDist(p,f,j);
  if(d>.6) return bg+uColor*.18*f.w*exp(-.235*d);
  vec2 a=normalize(j.zw-j.xy), b=normalize(f.xy-j.zw);
  vec2 u=(p-j.zw)/r;
  float h=dot(u,normalize(a+b));
  float t=smoothstep(-.78,.78,h);
  vec2 ax=normalize(mix(a,b,t));
  float side=dot(u,vec2(ax.y,-ax.x));
  float localR=mix(1.0,.90,smoothstep(-2.2,-.25,h))
       -.12*smoothstep(0.0,1.15,h);
  float x=clamp(side/localR,-1.0,1.0);
  float front=sqrt(max(.0,1.0-x*x));
  float joint=dot(p-j.xy,a)/r;
  float crease=h+.13*x*x-.07*x;
  float folds=sin(crease*26.0)*exp(-10.0*crease*crease-3.0*x*x);
  folds+=.44*sin(36.0*joint+2.0*x*x)*exp(-7.0*joint*joint-3.0*x*x);
  float roll=smoothstep(-.4,.44,h);
  float l=.51+.216*front+.076*x-.113*roll;
  l+=.104*exp(-sq((joint+.56)/.42))-.129*exp(-sq((joint-.09)/.51));
  l+=.04*folds+.054*exp(-sq((h+.26)/.22)-x*x);
  l+=.045*exp(-sq((x-.14)/.39))-.09*exp(-sq((x+.74)/.28));
  l+=.183*exp(-abs(d)*.38);
  l+=.053*exp(-sq((joint-.99)/.83)-sq((x-.27)/.32));
  vec3 skin=vec3(.985,.988,1.037)*l;
  // Short, foreshortened nail plates turn with the distal link.
  vec2 z=(p-f.xy)/r;
  vec2 q=vec2(dot(z,vec2(b.y,-b.x)),dot(z,b)+.16);
  q.x+=.035*q.y;
  vec2 edge=abs(q)-vec2(.495,.505)+vec2(.445);
  edge.x+=.074*max(0.0,-q.y);
  float nail=length(max(edge,0.0))+min(max(edge.x,edge.y),.0)-.445;
  skin*=1.0-.11*exp(-sq((nail-.035)/.071));
  float spec=.077*exp(-sq((q.x-.19)/.23));
  vec3 plate=vec3(.997,.99,1.026)*(.695+spec-.16*q.x*q.x+.062*q.y);
  plate+=.068*exp(-sq((q.y+.30*q.x*q.x-.366)/.055));
  skin=mix(skin,plate,1.0-smoothstep(-.109,.065,nail));
  float fade=f.w*(.14+.62*smoothstep(-2.4,.25,h));
  skin=mix(skin,skin*.58+uColor*.61,fade);
  skin+=uColor*.31*exp(-abs(d)*.57)*f.w;
  return mix(bg,skin,fillAt(d));
}
void main() {
  vec2 pos=FlutterFragCoord().xy;
  vec2 p=vec2(pos.x,pos.y-.091*(pos.x-260.0));
  vec2 uv=(pos-vec2(233.0,148.0))/vec2(309.0,252.0);
  vec3 col=mix(vec3(.092,.119,.155),vec3(.192,.245,.292),exp(-dot(uv,uv)*1.48));
  col=handBehind(col,p);
  if(p.y<127.0){
    // The metacarpals join the four proximal links behind the neck.
    float bridge=capsule(p,vec2(uF0.x+10.0,136.0),vec2(uF3.x-8.0,134.0),31.0,32.0);
    float rear=.42+.05*cos((p.x-uPalm.x)*.12)-.08*smoothstep(104.0,126.0,p.y);
    col=mix(col,vec3(.98,.995,1.08)*(rear+.19*exp(-abs(bridge)*.67)),fillAt(bridge));
    col=root(col,p,uF3,uJ3);
    col=root(col,p,uF2,uJ2);
    col=root(col,p,uF1,uJ1);
    col=root(col,p,uF0,uJ0);
  }
  if(p.y>125.0 && p.y<224.0) {
    col=board(col,p);
    col*=shade(p,uF0,uJ0)*shade(p,uF1,uJ1)*shade(p,uF2,uJ2)*shade(p,uF3,uJ3);
  }
  if(p.y>190.0) col=thumb(col,p);
  col=finger(col,p,uF3,uJ3);
  col=finger(col,p,uF2,uJ2);
  col=finger(col,p,uF1,uJ1);
  col=finger(col,p,uF0,uJ0);
  fragColor=vec4(clamp(col,0.0,1.0),1.0);
}
