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
out vec4 fragColor;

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
vec4 digit(vec2 p, vec4 f, vec4 joints, vec2 root) {
  float r = f.w;
  vec2 pip = joints.xy;
  vec2 dip = joints.zw;
  vec2 pad = f.xy;
  vec4 lower = bone(p,root,pip,1.04*r,0.98*r,f.z);
  vec4 middle = bone(p,pip,dip,0.98*r,0.89*r,f.z);
  vec2 q = p;
  q.y -= 0.18*min(0.0,p.y-pad.y);
  vec4 endPad = bone(q,dip,pad,0.88*r,0.84*r,f.z);
  vec4 finger = mergeSkin(mergeSkin(lower,middle,r*0.31),endPad,r*0.2);
  // Pixels beyond this finger's blend radius only need its distance.
  if (finger.x > 18.0) return finger;
  // Soft change in reflected light over the middle knuckle and the
  // receding end joint. Keep the shading continuous at both joins.
  float arch = smoothstep(pip.y-r,pip.y+r,p.y);
  float fold = smoothstep(dip.y-r,dip.y+r,p.y);
  finger.z = finger.z * 0.57 + 0.15*arch - 0.11*(1.0-arch) - 0.19*(1.0-fold);
  // Slight waists on both sides of the larger middle joint. Recessed
  // folds curve around the top of the joint, fading before the outline.
  float upperSpan = max(10.0, dip.y-pad.y);
  float lowerSpan = max(18.0, root.y-pip.y);
  float middleSpan = max(14.0, pip.y-dip.y);
  float lowerT = clamp((p.y-pip.y)/lowerSpan,0.0,1.0);
  float middleT = clamp((p.y-dip.y)/middleSpan,0.0,1.0);
  float waist = 4.0*(lowerT*(1.0-lowerT) + middleT*(1.0-middleT));
  finger.x += r*0.058*waist;
  finger.y *= 1.0+0.065*waist;
  float side = clamp((p.x-pip.x)/r,-1.0,1.0);
  float along = (p.y-pip.y)/r + 0.13*side*side - 0.07*side;
  float folds = sin(along*29.0)*exp(-along*along*15.0)*(1.0-side*side);
  float crown = (p.y-dip.y)/upperSpan;
  finger.z += 0.35*along*exp(-3.2*along*along) + 0.095*folds
              + 0.46*crown*exp(-2.2*crown*crown);
  return finger;
}

// A single convex surface from knuckles to forearm. The radial edge
// narrows more than the little-finger side as the wrist turns away.
vec4 dorsum(vec2 p) {
  float y = p.y + 0.10*p.x;
  float t = clamp(y/105.0,0.0,1.0);
  float sweep = t*t*(2.0-t);
  float center = -49.0*sweep - 0.47*max(0.0,y-105.0);
  float halfWidth = 98.5 - 29.5*smoothstep(1.0,90.0,y)
      + 1.8*exp(-0.002*(y-29.0)*(y-29.0));
  float u = (p.x-center)/halfWidth;
  vec2 q = vec2(abs(p.x-center)-halfWidth+31.0, -y-2.0);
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
  vec2 k = (p-root)/vec2(18.0,17.5);
  vec2 bump = 0.74*k*exp(-dot(k,k)*0.75);
  float y = p.y-root.y;
  float slope = -(root.x*0.52+22.0)/107.0;
  float x = (p.x-root.x-y*slope)/8.0;
  float cord = x*exp(-x*x*0.65)*smoothstep(-2.0,24.0,y)*
      (1.0-smoothstep(47.0,116.0,y));
  return bump + 0.30*cord*vec2(1.0,-slope);
}

// The nail plate follows the axis between the pad and distal joint.
// Its width is anatomical, its length foreshortens with the last bone.
vec3 nailSurface(vec3 skin, vec2 p, vec4 f, vec2 dip) {
  vec2 axis = dip - f.xy;
  float span = max(1.0, length(axis));
  vec2 dir = axis/span;
  vec2 q = p-f.xy;
  float x = dot(q,vec2(dir.y,-dir.x))/f.w;
  float y = dot(q,dir)/span;
  if (y < -1.2 || y > 2.0 || abs(x) > 1.1) return skin;
  // A pair of shallow receding folds marks the hinge above the nail bed.
  float seam = (y-0.99) + 0.14*x*x + 0.04*x;
  float grooves = exp(-seam*seam*190.0)
      + 0.53*exp(-190.0*(seam-0.15)*(seam-0.15));
  float knuckle = exp(-13.0*(seam-0.18)*(seam-0.18));
  float across = 1.0-smoothstep(0.35,0.82,abs(x));
  skin = skin*(1.0-0.19*grooves*across) + 0.058*knuckle*across;
  if (y > 0.85) return skin;

  // Light falls off across the curled end as it turns towards the string.
  skin *= 1.0 - 0.19*(1.0-smoothstep(-0.54,0.85,y))*across;

  // Rounded free edge, broader cuticle, shaded lateral nail folds.
  float v = (y-0.12)/0.43;
  float u = (x+0.026)/(0.495-0.022*v);
  v += 0.10*u*u;
  vec2 a = abs(vec2(u,v));
  float d = a.x*a.x*a.x+pow(a.y,2.6);
  float mask = 1.0-smoothstep(0.81,1.13,d);
  float recess = 1.0-smoothstep(0.99,2.1,d);
  skin *= 1.0-0.23*recess;
  float shine = exp(-9.0*(u+0.32)*(u+0.32));
  vec3 nail = mix(skin,vec3(0.86,0.89,0.96),0.43);
  nail *= 1.0-0.16*u*u-0.09*v;
  nail += 0.075*shine*(1.0-0.5*v*v);
  nail += 0.14*(1.0-smoothstep(-0.91,-0.71,v));
  return mix(skin,nail,mask);
}

void main() {
  vec2 p = FlutterFragCoord().xy-uBase;
  vec2 indexBase = uRoots01.xy;
  vec2 middleBase = uRoots01.zw;
  vec2 ringBase = uRoots23.xy;
  vec2 littleBase = uRoots23.zw;
  vec4 a = digit(p,uF0,uJ0,indexBase);
  vec4 b = digit(p,uF1,uJ1,middleBase);
  vec4 c = digit(p,uF2,uJ2,ringBase);
  vec4 d = digit(p,uF3,uJ3,littleBase);
  float y = p.y + p.x*0.10;
  float web = mix(0.9,14.0,smoothstep(-53.0,-3.0,y));
  vec4 fingers = mergeSkin(mergeSkin(a,b,web),mergeSkin(c,d,web),web);
  vec4 palm = dorsum(p);
  vec4 skin = mergeSkin(palm,fingers,10.0);
  float coverage = 1.0-smoothstep(-0.9,0.9,skin.x);
  if (coverage <= 0.0) {
    fragColor = vec4(0.0);
    return;
  }
  float blend = smoothstep(-44.0,1.0,y);
  vec2 slope = mix(fingers.yz,palm.yz,blend);
  if (y > -38.0) {
    slope += (relief(p,indexBase) + relief(p,middleBase) +
              relief(p,ringBase) + relief(p,littleBase))*smoothstep(-38.0,-18.0,y);
  }
  // Round the transition at grazing angles, including the raised
  // knuckles near the outer contour.
  float z2 = 1.0-dot(slope,slope);
  float facing = sqrt(0.5*(z2+sqrt(z2*z2+0.026)));
  vec3 n = normalize(vec3(slope,facing));
  float light = max(0.0,dot(n,vec3(-0.60,-0.46,0.65)));
  float back = max(0.0,dot(n,vec3(0.77,0.57,0.26)));
  float rim = 1.0-smoothstep(0.0,4.0,-skin.x);
  float contact = mix(fingers.w,skin.w,0.18)*(1.0-smoothstep(-39.0,5.0,y));
  vec3 albedo = vec3(0.305,0.352,0.407);
  vec3 col = mix(albedo,0.91*uColor,contact)*(0.51+0.67*light);
  col += vec3(0.55,0.65,0.77)*(0.21*rim+0.165*back*back*back);
  col += vec3(0.17,0.18,0.205)*pow(light,8.0);
  col += 0.045*uColor*contact;
  float highlight = 1.0-smoothstep(0.0,60.0,abs(y-27.0));
  col += vec3(0.035,0.039,0.042)*highlight;
  // Evaluate the visible plate only, including when fingers overlap.
  if (y < -20.0) {
    if (a.x <= min(b.x,min(c.x,d.x))) {
      col = nailSurface(col,p,uF0,uJ0.zw);
    } else if (b.x <= min(c.x,d.x)) {
      col = nailSurface(col,p,uF1,uJ1.zw);
    } else if (c.x <= d.x) {
      col = nailSurface(col,p,uF2,uJ2.zw);
    } else {
      col = nailSurface(col,p,uF3,uJ3.zw);
    }
  }
  float opacity = coverage * (0.79 + 0.12*contact);
  fragColor = vec4(min(col,vec3(1.0))*opacity,opacity);
}
