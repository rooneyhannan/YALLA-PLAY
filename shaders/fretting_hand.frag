#include <flutter/runtime_effect.glsl>

// Coordinates in neck space. Each finger supplies its fingertip relative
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
// Only the short, softly flattened top of the pad is visible beyond DIP.
vec4 digit(vec2 p, vec4 f, vec4 joints, vec2 root) {
  float r = f.w;
  vec2 pip = joints.xy;
  vec2 dip = joints.zw;
  vec2 pad = f.xy + vec2(0.0,0.61*r);
  vec4 lower = bone(p,root,pip,1.04*r,0.98*r,f.z);
  vec4 middle = bone(p,pip,dip,0.98*r,0.89*r,f.z);
  vec2 q = p;
  q.y += 0.37*min(0.0,p.y-pad.y);
  vec4 endPad = bone(q,dip,pad,0.88*r,0.84*r,f.z);
  vec4 finger = mergeSkin(mergeSkin(lower,middle,r*0.18),endPad,r*0.14);
  // Soft change in reflected light over the middle knuckle and the
  // receding end joint. Keep the shading continuous at both joins.
  float arch = smoothstep(pip.y-r,pip.y+r,p.y);
  float fold = smoothstep(dip.y-r,dip.y+r,p.y);
  finger.z = finger.z * 0.57 + 0.15*arch - 0.11*(1.0-arch) - 0.19*(1.0-fold);
  return finger;
}

void main() {
  vec2 p = FlutterFragCoord().xy-uBase;
  vec4 wrist = bone(p,vec2(-18.0,49.0),vec2(-111.0,153.0),60.0,80.0,0.0);
  vec4 heel = bone(p,vec2(-53.0,13.0),vec2(48.0,0.0),34.0,36.0,0.0);
  vec4 bridge = bone(p,vec2(-73.0,9.0),vec2(69.0,-7.0),24.0,26.0,0.0);
  vec4 palm = mergeSkin(bridge,heel,17.0);
  vec4 a = digit(p,uF0,uJ0,vec2(78.0,-9.0));
  vec4 b = digit(p,uF1,uJ1,vec2(25.0,0.0));
  vec4 c = digit(p,uF2,uJ2,vec2(-30.0,6.0));
  vec4 d = digit(p,uF3,uJ3,vec2(-80.0,5.0));
  float web = mix(0.8,15.0,smoothstep(-39.0,5.0,p.y));
  vec4 fingers = mergeSkin(mergeSkin(a,b,web),mergeSkin(c,d,web),web);
  vec4 hand = mergeSkin(palm,fingers,12.0);
  vec4 skin = mergeSkin(hand,wrist,22.0);

  float ridge = 1.0-smoothstep(0.0,23.0,abs(wrist.x-hand.x));
  float coverage = 1.0-smoothstep(-0.9,0.9,skin.x);
  vec2 slope = skin.yz;
  float facing = sqrt(max(0.0,1.0-dot(slope,slope)));
  vec3 n = vec3(slope,facing);
  float light = max(0.0,dot(n,vec3(-0.48,-0.75,0.44)));
  float edge = 1.0-facing;
  float back = max(0.0,dot(n,vec3(0.83,0.53,0.15)));
  float contact = skin.w*(1.0-smoothstep(-37.0,20.0,p.y));
  vec3 albedo = vec3(0.27,0.31,0.36);
  vec3 col = mix(albedo,0.91*uColor,contact)*(0.64+0.48*light);
  col += vec3(0.55,0.65,0.77)*(0.37*edge*edge+0.17*back*back*back);
  col += vec3(0.08,0.095,0.11)*pow(light,7.0);
  col += 0.045*uColor*contact;
  float knuckles = smoothstep(-34.0,-6.0,p.y)*(1.0-smoothstep(0.0,33.0,p.y));
  col *= 1.0 - 0.09*ridge - 0.14*knuckles*(1.0-min(1.0,abs(fingers.y)));
  col += vec3(0.085,0.10,0.135)*ridge*smoothstep(-18.0,5.0,wrist.x-hand.x);
  col += vec3(0.032,0.045,0.058)*smoothstep(34.0,89.0,p.y);
  float opacity = coverage * (0.77 + 0.13*contact);
  fragColor = vec4(min(col,vec3(1.0))*opacity,opacity);
}
