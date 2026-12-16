#include <flutter/runtime_effect.glsl>

// Coordinates in neck space. Each finger supplies its fingertip relative
// to the palm, its pressure, and the lateral bend of its middle joint.
uniform vec2 uBase;
uniform vec3 uColor;
uniform vec4 uF0;
uniform vec4 uF1;
uniform vec4 uF2;
uniform vec4 uF3;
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

// A soft nail bed, foreshortened as the last joint turns into the neck.
float nail(vec2 p, vec4 f, float r) {
  vec2 q = p-vec2(f.x,f.y-uBase.y+r*0.68);
  q.x -= q.y*f.w*0.015;
  q /= vec2(r*0.5,r*(0.43-0.18*f.z));
  float d = dot(q*q,q*q);
  return (1.0-smoothstep(0.50,1.1,d))*(0.7-0.4*q.y);
}

vec4 digit(vec2 p, vec4 f, vec2 base, float r) {
  vec2 tip = vec2(f.x, f.y-uBase.y+r*0.72);
  vec2 first = mix(base,tip,0.49)+vec2(f.w,5.0);
  vec2 second = mix(base,tip,0.81)+vec2(0.55*f.w,1.0);
  vec4 proximal = bone(p,base,first,r*1.06,r*0.953,f.z);
  vec4 middle = bone(p,first,second,r*0.95,r*0.85,f.z);
  vec4 pad = bone(p,second,tip,r*0.83,r*0.79,f.z);
  vec4 finger = mergeSkin(mergeSkin(proximal,middle,r*0.34),pad,r*0.27);
  float t = clamp((base.y-p.y)/max(1.0,base.y-tip.y),0.0,1.0);
  // Roll the surface normal round the distal joint and the middle knuckle.
  finger.z += 0.36*sin(t*10.0+0.65)*smoothstep(0.0,0.2,t)*(1.0-smoothstep(0.94,1.0,t));
  return finger;
}

void main() {
  vec2 p = FlutterFragCoord().xy-uBase;
  vec4 wrist = bone(p,vec2(-27.0,68.0),vec2(-121.0,177.0),61.0,78.0,0.0);
  vec4 heel = bone(p,vec2(-50.0,21.0),vec2(37.0,12.0),49.0,54.0,0.0);
  vec4 bridge = bone(p,vec2(-68.0,5.0),vec2(64.0,0.0),28.0,32.0,0.0);
  vec4 palm = mergeSkin(bridge,heel,20.0);
  vec4 a = digit(p,uF0,vec2(78.0,-3.0),28.0);
  vec4 b = digit(p,uF1,vec2(24.0,7.0),29.5);
  vec4 c = digit(p,uF2,vec2(-30.0,10.0),27.0);
  vec4 d = digit(p,uF3,vec2(-78.0,4.0),23.0);
  float web = mix(1.0,19.0,smoothstep(-35.0,6.0,p.y));
  vec4 fingers = mergeSkin(mergeSkin(a,b,web),mergeSkin(c,d,web),web);
  vec4 hand = mergeSkin(palm,fingers,20.0);
  vec4 skin = mergeSkin(hand,wrist,22.0);

  float joint = (1.0-smoothstep(0.0,35.0,abs(p.y+1.0))) *
      (1.0-smoothstep(11.0,30.0,abs(mod(p.x+1.0,53.0)-26.5)));
  float ridge = 1.0-smoothstep(0.0,15.0,abs(wrist.x-hand.x));
  float coverage = 1.0-smoothstep(-0.9,0.9,skin.x);
  vec2 slope = skin.yz;
  float facing = sqrt(max(0.0,1.0-dot(slope,slope)));
  vec3 n = vec3(slope,facing);
  float light = max(0.0,dot(n,vec3(-0.58,-0.65,0.49)));
  float edge = 1.0-facing;
  float rim = edge*edge;
  float back = max(0.0,dot(n,vec3(0.83,0.53,0.15)));
  float contact = skin.w*(1.0-smoothstep(-36.0,27.0,p.y));
  vec3 albedo = vec3(0.255,0.29,0.34);
  vec3 col = mix(albedo,0.86*uColor,contact)*(0.62+0.46*light);
  col += vec3(0.58,0.69,0.83)*(0.51*rim+0.16*back*back*back);
  col += vec3(0.18,0.22,0.27)*pow(light,12.0);
  col += 0.04*uColor*contact;
  col *= 1.0 - 0.33 * joint - 0.09 * ridge;
  col += vec3(0.073,0.095,0.12) * ridge * smoothstep(-16.0,4.0,wrist.x-hand.x);
  float detail = nail(p,uF0,28.0)+nail(p,uF1,29.5)+nail(p,uF2,27.0)+nail(p,uF3,23.0);
  col += vec3(0.11,0.125,0.14)*detail;
  float opacity = coverage * (0.81 + 0.11*contact);
  fragColor = vec4(min(col,vec3(1.0))*opacity,opacity);
}
