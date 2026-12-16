#include <flutter/runtime_effect.glsl>

// Coordinates in neck space. Each finger supplies its projected pad center relative
// to the palm, its highlight and radius. Each joint pair contains the
// projected PIP and DIP centers, in the same palm-local space.
uniform vec2 uBase;
uniform vec3 uColor;
uniform vec4 uF0;
uniform vec4 uF1;
uniform vec4 uF2;
uniform vec4 uF3;
uniform vec4 uJ0;
uniform vec4 uJ1;
uniform vec4 uJ2;
uniform vec4 uJ3;
// The same knuckle centers drive the joints and fallback path in Dart.
uniform vec4 uRoots01;
uniform vec4 uRoots23;
// Signed roll of each distal phalanx relative to the camera.
uniform vec4 uPitch;
uniform float uVertical;
out vec4 fragColor;

// Match the vector outline. Narrow the pad across the finger only,
// preserving its depth and projected reach at string contact.
const float kDip = 0.79;
const float kPad = 0.66;

// Surface sample: signed silhouette distance, projected normal and tint.
// Taper each phalanx independently, with rounded ends at both joints.
vec4 bone(vec2 p, vec2 a, vec2 b, float ra, float rb, float tint) {
  vec2 axis = b-a;
  float t = clamp(dot(p-a,axis)/max(dot(axis,axis),0.01),0.0,1.0);
  vec2 q = p-mix(a,b,t);
  float r = mix(ra,rb,t);
  return vec4(length(q)-r, q/r, tint);
}

vec4 mergeSkin(vec4 a, vec4 b, float width) {
  float h = clamp(0.5+0.5*(b.x-a.x)/width,0.0,1.0);
  vec4 v = mix(b,a,h);
  v.x -= width*h*(1.0-h);
  return v;
}

// The last phalanx rolls away from the viewer into the string plane.
// Round the pad around its projected center so the string crosses the flesh.
vec4 digit(vec2 p, vec4 f, vec4 joints, vec2 root, float pitch) {
  float r = f.w;
  vec2 pip = joints.xy;
  vec2 dip = joints.zw;
  vec2 pad = f.xy;
  vec4 lower = bone(p,root,pip,1.05*r,0.94*r,f.z);
  vec4 middle = bone(p,pip,dip,0.94*r,kDip*r,f.z);
  vec2 q = p;
  q.y -= (1.0-uVertical*kPad/0.79)*min(0.0,p.y-pad.y);
  vec4 endPad = bone(q,dip,pad,kDip*r,kPad*r,f.z);
  vec4 finger = mergeSkin(mergeSkin(lower,middle,r*0.185),endPad,r*0.045);
  // Pixels beyond this finger's blend radius only need its distance.
  if (finger.x > 18.0) return finger;
  // Soft change in reflected light over the middle knuckle and the
  // receding end joint. Keep the shading continuous at both joins.
  float arch = smoothstep(pip.y-r,pip.y+r,p.y);
  finger.z = finger.z * 0.57 + mix(0.18,1.0,smoothstep(0.12,0.87,pitch))*(0.39*arch-0.15);
  // Slight waists on both sides of the larger middle joint. Recessed
  // folds curve around the top of the joint, fading before the outline.
  float lowerSpan = max(18.0, root.y-pip.y);
  float middleSpan = max(14.0, pip.y-dip.y);
  float lowerT = clamp((p.y-pip.y)/lowerSpan,0.0,1.0);
  float middleT = clamp((p.y-dip.y)/middleSpan,0.0,1.0);
  float waist = 4.0*(lowerT*(1.0-lowerT) + middleT*middleT*(1.0-middleT));
  finger.x += r*0.025*waist;
  finger.y *= 1.0+0.028*waist;
  // Creases follow the local tangent, becoming faint towards the sides.
  vec2 axis = normalize(pip-dip);
  vec2 tangent = normalize(axis + normalize(root-pip));
  float side = dot(p-pip, vec2(tangent.y,-tangent.x))/r;
  float along = dot(p-pip,tangent)/r - 0.13*side*side + 0.04*side;
  float folds = sin(along*29.0)*exp(-along*along*8.0-2.9*side*side);
  finger.z += 0.57*along*exp(-2.2*along*along) + 0.13*folds;
  return finger;
}

// A single convex surface from knuckles to forearm. The radial edge
// narrows more than the little-finger side as the wrist turns away.
vec4 dorsum(vec2 p) {
  float y = p.y + 0.16*p.x;
  float t = clamp(y/105.0,0.0,1.0);
  float sweep = t*t*(2.0-t);
  float center = -57.0*sweep - 0.82*max(0.0,y-105.0);
  float halfWidth = 99.0 - 24.0*smoothstep(1.0,90.0,y)
      + 1.8*exp(-0.002*(y-29.0)*(y-29.0));
  float u = (p.x-center)/halfWidth;
  vec2 q = vec2(abs(p.x-center)-halfWidth+31.0, -y+8.0);
  float dist = length(max(q,0.0)) + min(max(q.x,q.y),0.0) - 31.0;
  // Broad transverse arch and a gradual roll over the metacarpals.
  vec2 slope = vec2(u*(0.46+0.46*u*u),
      0.43*smoothstep(-3.0,50.0,y)-0.16 - 0.26*smoothstep(58.0,109.0,y)
      + 0.16*u*smoothstep(0.0,65.0,y));
  return vec4(dist,slope,0.0);
}

// Derivatives of a rounded knuckle and its extensor tendon. Each tendon
// travels towards the wrist instead of running across the back of the hand.
vec2 relief(vec2 p, vec2 root) {
  vec2 k = (p-root)/vec2(16.0,18.0);
  vec2 bump = 0.49*k*exp(-dot(k,k)*0.75);
  float y = p.y-root.y;
  float slope = -(root.x*0.52+22.0)/107.0;
  float x = (p.x-root.x-y*slope)/8.0;
  float cord = x*exp(-x*x*0.65)*smoothstep(-2.0,24.0,y)*
      (1.0-smoothstep(47.0,116.0,y));
  return bump + 0.23*cord*vec2(1.0,-slope);
}

// Diffused light across the dorsal surface. The two outer links turn
// into shade when curled. Only the playing finger catches the coloured rim.
vec3 porcelain(float x, float y, float rim, float press, float level) {
  float facing = sqrt(max(0.001,1.0-x*x));
  float key = clamp(0.57*facing+0.32*x-0.42*y,0.0,1.0);
  float reflection = exp(-6.0*(x-0.32)*(x-0.32)-2.5*y*y);
  vec3 grey = mix(vec3(0.245,0.295,0.360),vec3(0.845,0.885,0.915),key);
  grey += vec3(0.055,0.058,0.064)*reflection;
  vec3 tint = mix(uColor,vec3(1.0),0.17);
  vec3 skin = mix(grey, grey*0.55 + tint*(0.39+0.22*key),press);
  vec3 edge = mix(vec3(0.66,0.76,0.88),uColor*1.14,press);
  return skin*level + edge*(0.20*rim+0.06*pow(abs(x),4.0)+0.21*press*rim);
}

// Project the rounded end onto its own axis. A soft plane of light turns
// away from the viewer along the tip, with no outlined nail or badge.
vec3 curledTip(vec2 p, vec4 f, vec2 dip, float pitch, float press, float rim) {
  vec2 scale = vec2(1.0,uVertical)/f.w;
  vec2 axis = (dip-f.xy)*scale;
  vec2 along = normalize(axis);
  vec2 across = vec2(along.y,-along.x);
  vec2 q = (p-dip)*scale;
  float x = dot(q,across);
  float span = length(axis);
  float t = -dot(q,along) + 0.10*x*x;
  float radius = mix(kDip,kPad,clamp(t/span,0.0,1.0));
  float side = clamp(x/radius,-1.0,1.0);
  float turn = smoothstep(-0.2,0.75,t);
  float cap = smoothstep(-0.12,0.84,t-span);
  float slope = 0.10-0.24*turn+0.43*cap-0.06*side;
  float seam = t - 0.04 + 0.06*x;
  float fold = sin(33.0*seam)*exp(-13.0*seam*seam-2.6*side*side);
  float light = 1.0-(0.04+0.18*pitch)*turn;
  vec3 col = porcelain(side,slope+0.15*fold,rim,press,light);
  float gleam = exp(-3.2*side*side-7.5*(t-span-0.18)*(t-span-0.18));
  return col + vec3(0.11,0.12,0.13)*gleam;
}

void main() {
  vec2 p = FlutterFragCoord().xy-uBase;
  vec2 indexBase = uRoots01.xy;
  vec2 middleBase = uRoots01.zw;
  vec2 ringBase = uRoots23.xy;
  vec2 littleBase = uRoots23.zw;
  vec4 a = digit(p,uF0,uJ0,indexBase,uPitch.x);
  vec4 b = digit(p,uF1,uJ1,middleBase,uPitch.y);
  vec4 c = digit(p,uF2,uJ2,ringBase,uPitch.z);
  vec4 d = digit(p,uF3,uJ3,littleBase,uPitch.w);
  float y = p.y + p.x*0.10;
  float web = mix(0.75,16.0,smoothstep(-33.0,-1.0,y));
  vec4 fingers = mergeSkin(mergeSkin(a,b,web),mergeSkin(c,d,web),web);
  vec4 palm = dorsum(p);
  vec4 skin = mergeSkin(palm,fingers,10.0);
  float coverage = 1.0-smoothstep(-0.9,0.9,skin.x);
  if (coverage <= 0.0) {
    // Coloured bounce immediately beyond the active finger.
    float falloff = max(skin.x,0.0);
    float halo = skin.w*0.23*exp(-0.115*falloff);
    fragColor = vec4(uColor*halo,halo);
    return;
  }
  float blend = smoothstep(-31.0,2.0,y);
  vec2 slope = mix(fingers.yz,palm.yz,blend);
  if (y > -38.0) {
    slope += (relief(p,indexBase) + relief(p,middleBase) +
              relief(p,ringBase) + relief(p,littleBase))*smoothstep(-38.0,-18.0,y);
  }
  float rim = 1.0-smoothstep(0.0,4.0,-skin.x);
  float contact = mix(fingers.w,skin.w,0.18)*(1.0-smoothstep(-54.0,-2.0,y));
  float wrist = smoothstep(-56.0,32.0,y);
  float side = clamp(slope.x,-1.0,1.0);
  float key = mix(1.0,0.76,wrist) + 0.08*smoothstep(32.0,110.0,y);
  vec3 col = porcelain(side,slope.y,rim,contact,key);
  // Shade the finger at the front only, even when fingers overlap.
  float tip = 0.0;
  if (y < 0.0) {
    vec4 f = uF0;
    vec4 joints = uJ0;
    float pitch = uPitch.x;
    if (b.x < a.x) {
      f = uF1;
      joints = uJ1;
      pitch = uPitch.y;
    }
    if (c.x < min(a.x,b.x)) {
      f = uF2;
      joints = uJ2;
      pitch = uPitch.z;
    }
    if (d.x < min(min(a.x,b.x),c.x)) {
      f = uF3;
      joints = uJ3;
      pitch = uPitch.w;
    }
    vec2 dip = joints.zw;
    vec2 pip = joints.xy;
    float curl = smoothstep(0.1,0.91,pitch);
    float mid = smoothstep(dip.y-0.18*f.w,dip.y+0.65*f.w,p.y)
        * (1.0-smoothstep(pip.y-0.68*f.w,pip.y+0.68*f.w,p.y));
    float exposure = mix(0.94,0.78,curl) + mid*(0.11+0.21*curl);
    col *= mix(exposure,1.0,smoothstep(-28.0,-1.0,y));
    tip = 1.0 - smoothstep(0.25,1.04,(p.y-dip.y)/f.w);
    if (tip > 0.0) {
      vec3 endColor = curledTip(p,f,dip,pitch,contact,rim);
      col = mix(col,endColor,tip);
    }
  }
  float opacity = coverage * mix(0.945 + 0.03*contact,0.99,tip);
  fragColor = vec4(min(col,vec3(1.0))*opacity,opacity);
}
