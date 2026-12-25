import { NEAR_RIM, RIM_LOOSE } from './snowField';
import { LIGHT } from './snowLight';

const GRAIN = /* glsl */ `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 hash3(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
float gradientNoise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec4 a = 6.2832 * vec4(hash(i), hash(i + vec2(1, 0)), hash(i + vec2(0, 1)), hash(i + vec2(1, 1)));
  vec4 c = cos(a), s = sin(a);
  float low = mix(c.x * f.x + s.x * f.y, c.y * (f.x - 1.) + s.y * f.y, u.x);
  float high = mix(c.z * f.x + s.z * (f.y - 1.), c.w * (f.x - 1.) + s.w * (f.y - 1.), u.x);
  return mix(low, high, u.y);
}
// Each octave is turned, so no square pattern shows, and fades out once it is
// smaller than a pixel, so it stays sharp up close and never shimmers.
float detail(vec2 p, float px) {
  const mat2 TURN = mat2(.8, .6, -.6, .8);
  float v = 0., w = .55, f = .55;
  for (int k = 0; k < 4; k++) {
    p = TURN * p;
    v += w * gradientNoise(p * f) * (1. - smoothstep(.25, .7, px * f));
    f *= 2.3;
    w *= .46;
  }
  return v;
}
// Round grains. xy is the lean of the surface of a grain, z is how much it covers.
vec3 grains(vec2 p, float size, float cover, float px) {
  p /= size;
  px /= size;
  vec2 i = floor(p);
  vec3 found = vec3(0.);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec2 c = i + vec2(x, y);
    vec3 seed = hash3(c);
    vec2 d = p - c - .5 - (seed.xy - .5) * .8;
    float e = seed.z * 17.;
    // atan has no answer in the very middle of a grain.
    float corners = dot(d, d) > 1e-8 ? sin(atan(d.y, d.x) * 3. + e) : 0.;
    float r = (.2 + .27 * fract(e)) * (1. + .16 * corners);
    float a = (1. - smoothstep(r - px * .7, r + px * .7, length(d))) * step(seed.z, cover);
    if (a > found.z) found = vec3(d / r, a);
  }
  return mix(found, vec3(0., 0., cover * .4), smoothstep(.35, .9, px));
}`;

export const SETTLED_VERTEX = /* glsl */ `
attribute float aDepth, aLate, aNear;
attribute vec4 aSlope;
attribute vec2 aLight;
// How much the snow has the tint of a part, then how much of it a part has melted.
attribute vec2 aMark;
// How much is missing in a hole, then the slope of that.
attribute vec3 aDent;
uniform float uFill, uLying;
varying vec3 vPlace, vUp;
varying float vDepth, vFull, vNear;
varying vec2 vLight;
varying float vTint, vHole;
void main() {
  float f = smoothstep(aLate * .4, aLate * .4 + .6, uFill) * (1. - aMark.y);
  // A shake throws up the snow on the floors, and only thins out the rest.
  f *= aNear < ${NEAR_RIM}. ? uLying : mix(1., uLying, ${RIM_LOOSE});
  vec2 hole = -aDepth * f * aDent.yz;
  f *= 1. - aDent.x;
  vDepth = aDepth * f;
  vPlace = vec3(position.xy, position.z + vDepth + .02);
  vUp = vec3(-(aSlope.xy + aSlope.zw * f + hole), 1.);
  vFull = aDepth;
  vNear = aNear;
  vLight = aLight;
  vTint = aMark.x;
  vHole = max(aDent.x, 0.);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPlace, 1.);
}`;

export const SETTLED_FRAGMENT = /* glsl */ `
${GRAIN}
uniform vec3 uLit, uMid, uDeep, uInk, uTint;
varying vec3 vPlace, vUp;
varying float vDepth, vFull, vNear;
varying vec2 vLight;
varying float vTint, vHole;
void main() {
  float ground = step(75., vNear), rim = step(25., vNear) * (1. - ground);
  // From under the floor, the snow on it would float over the model.
  if (ground > 0. && cameraPosition.z < 0.) discard;
  vec2 q = vPlace.xy + 200.;
  float px = max(length(dFdx(q)), length(dFdy(q))) * .7;

  // First single grains, then patches, then a blanket.
  float k = vDepth / mix(min(1.2, vFull * .5 + .05), 1., ground);
  float b = k + detail(q * 1.6, px * 1.6) * .55 - .42;
  float soft = fwidth(b) * .8 + .015;
  float body = smoothstep(-soft, soft, b);
  float cover = smoothstep(.01, .5, k) * .85;
  vec3 grain = grains(q, 1.05, cover, px), small = grains(q + 37., .5, cover, px);
  if (small.z > grain.z) grain = small;
  float alpha = max(body, grain.z * (1. - rim)) * mix(1., smoothstep(.1, .3, vDepth), rim);
  if (alpha < .01) discard;

  float e = max(.07, px), here = detail(q, px);
  vec2 bump = vec2(detail(q + vec2(e, 0.), px) - here, detail(q + vec2(0., e), px) - here) / e;
  vec3 up = normalize(vUp) + vec3(grain.xy * .55 * grain.z * (1. - body) - bump * .15, 0.);
  // The snow on a rim is thin, so light comes through it from all sides.
  up = normalize(normalize(up) + vec3(0., 0., 1.1 * rim));
  float lamp = dot(up, normalize(vec3(${LIGHT.join(', ')}))), inside = smoothstep(0., .3, vHole);
  float light = .1 * rim + .36 * smoothstep(.1, .85, vLight.x)
    + .64 * smoothstep(mix(.38, .12, inside), .92, lamp) * mix(.12, 1., vLight.y);
  // The snow round a hole lights its dark side, less so further down.
  light += inside * (.5 * (dot(up, vec3(.38, -.45, .81)) - .8) - .14 * vHole);
  // Three soft tones, like a shaded drawing.
  vec3 color = mix(mix(uDeep, uMid, smoothstep(.12, .46, light)), uLit, smoothstep(.5, .8, light));

  // A few crystals catch the light as the view turns.
  float close = 1. - smoothstep(.12, .6, px * 2.), seed = hash(floor(q * 2.2));
  float glint = sin(seed * 900. + dot(normalize(cameraPosition - vPlace), vec3(19., 27., 13.)));
  color += step(.988, seed) * pow(max(0., glint), 18.) * .5 * vLight.y * close;

  // The line that the model has where two faces meet.
  float line = 1. - smoothstep(.1, .1 + max(fwidth(vNear), .02) * 1.6, vNear);
  color = mix(color, uInk, line * .5 * smoothstep(.3, .9, alpha));
  color = mix(color, uTint * (.45 + .55 * light), vTint * .42);
  gl_FragColor = vec4(min(color, 1.), alpha);
}`;

export const FLAKE_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uFalling, uFloor, uPixels;
uniform vec3 uRoom;
uniform vec2 uHalf, uCenter;
varying float vAlpha;
varying vec2 vTurn;
const float SPEED = 16., SWAY = 3.5, GUST = 5., WIND = 3.;
void main() {
  // One in five falls over the model, however small it is in the room. Until the
  // model is known, uHalf is 0.
  float over = step(aSeed.w, .2) * step(.5, uHalf.x);
  float big = fract(aSeed.w * 7.3), high = uRoom.z, a = aSeed.x * 40.;
  float turns = .5 + 1.1 * fract(aSeed.w * 19.);
  // Bigger flakes fall faster, and each one speeds up and slows down as it turns.
  float pace = .55 + .5 * big + .4 * fract(aSeed.w * 31.7);
  float fallen = aSeed.z * high + uTime * SPEED * pace + sin(uTime * turns * 2. + a) * SWAY * .28;
  float z = high - mod(fallen, high);
  // Wind moves neighbours together. Sway is a flake's own.
  float gust = sin(uTime * .23 + z * .012) + .5 * sin(uTime * .61 + z * .021 + aSeed.y * 1.5);
  float blown = WIND * ((high - z) / SPEED - high / SPEED * .75) * mix(1., .35, over);
  vec2 xy = (aSeed.xy * 2. - 1.) * mix(uRoom.xy, max(uHalf - 3., 1.), over);
  xy += vec2(sin(uTime * turns + a), cos(uTime * turns * .83 + a * 1.7)) * SWAY * (.4 + .6 * aSeed.y);
  xy += vec2(.86, .5) * (gust * GUST + blown);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(xy + uCenter, z, 1.);
  gl_Position = clip;
  float least = uPixels / 450.;
  float size = (.45 + .6 * big * big) * 1.5 * projectionMatrix[1][1] * uPixels / clip.w;
  gl_PointSize = clamp(size, 1.5 * least, 8. * least);
  vTurn = vec2(aSeed.w * 40. + uTime * (aSeed.x - .5) * 3.,
    .5 + .5 * abs(sin(uTime * (.7 + aSeed.y * 1.6) + aSeed.z * 20.)));
  vAlpha = uFalling * (.55 + .45 * fract(aSeed.w * 13.));
  vAlpha *= smoothstep(0., 8., z) * (1. - smoothstep(high * .8, high, z));
  // A flake over the model stops at its floor.
  if (all(lessThan(abs(xy), uHalf)) && z < uFloor) vAlpha = 0.;
}`;

/** Snow that was shaken up: it rises, turns round with the bin, and comes down where it was. */
export const SHAKEN_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uAge, uPixels, uRim;
uniform vec2 uCenter;
varying float vAlpha;
varying vec2 vTurn;
void main() {
  float rise = 1. - exp(-3.6 * uAge);
  float z = (8. + 44. * aSeed.x * aSeed.x) * rise;
  z -= (6. + 10. * aSeed.y) * uAge * smoothstep(.2, 1.4, uAge);
  // A tall bin lifts all of that to its rim, and lets it down again in time.
  z += max(0., uRim - position.z - 19.) * (rise - smoothstep(1.8, 5., uAge));
  float w = (.8 + 1.6 * aSeed.z) * (1. - exp(-.9 * uAge));
  vec2 from = position.xy - uCenter;
  // Below the rim the walls are in the way, so it only moves sideways above them.
  float clear = position.z + z - uRim;
  vec2 xy = mix(from, mat2(cos(w), sin(w), -sin(w), cos(w)) * from, smoothstep(0., 11., clear));
  vec2 sway = vec2(sin(uAge * 2. + aSeed.w * 20.), cos(uAge * 1.6 + aSeed.x * 20.));
  xy += uCenter + sway * min(5., max(clear, 0.) * .25);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(xy, position.z + z, 1.);
  gl_Position = clip;
  float least = uPixels / 450.;
  float size = (.45 + .6 * aSeed.w * aSeed.w) * 1.5 * projectionMatrix[1][1] * uPixels / clip.w;
  gl_PointSize = clamp(size, 1.5 * least, 8. * least);
  vTurn = vec2(aSeed.w * 40. + uAge * (aSeed.x - .5) * 6.,
    .5 + .5 * abs(sin(uAge * (1.4 + aSeed.y * 3.2) + aSeed.z * 20.)));
  vAlpha = smoothstep(-.5, 2., z) * (1. - smoothstep(4.5, 6., uAge));
}`;

export const FLAKE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying vec2 vTurn;
void main() {
  // Snow plates have six sides. Each one tilts and turns as it falls.
  vec2 p = gl_PointCoord * 2. - 1.;
  float c = cos(vTurn.x), s = sin(vTurn.x);
  p = mat2(c, s, -s, c) * p;
  p.y /= vTurn.y;
  vec2 q = abs(p);
  float d = max(q.x * .866 + q.y * .5, q.y);
  float alpha = (1. - smoothstep(.5, .86, d)) * vAlpha * mix(.78, 1., vTurn.y);
  if (alpha < .02) discard;
  gl_FragColor = vec4(uColor, alpha);
}`;

/** Grains that jump up from one place. `position` is the speed of each one. */
export const PUFF_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform float uAge, uPixels, uScale;
uniform vec3 uFrom;
varying float vAlpha;
varying vec2 vTurn;
void main() {
  vec3 place = uFrom + uScale * (position * uAge - vec3(0., 0., 65.) * uAge * uAge);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(place, 1.);
  gl_Position = clip;
  float least = uPixels / 450.;
  float size = (.6 + .8 * aSeed.x) * uScale * projectionMatrix[1][1] * uPixels / clip.w;
  gl_PointSize = clamp(size, 1.5 * least, 8. * least);
  vTurn = vec2(aSeed.w * 40. + uAge * (aSeed.y - .5) * 9., .5 + .5 * aSeed.z);
  vAlpha = 1. - smoothstep(.3, .8, uAge);
}`;

export const BALL_VERTEX = /* glsl */ `
varying vec3 vUp, vBall;
void main() {
  // Pressed by hand, so it is not quite round.
  vec3 way = normalize(position);
  float lump = sin(way.x * 5. + 1.) * sin(way.y * 4.3 + 2.) + .6 * sin(way.z * 7. + way.x * 4.);
  vBall = position;
  vUp = normalize(mat3(modelMatrix) * way);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position * (1. + .05 * lump), 1.);
}`;

export const BALL_FRAGMENT = /* glsl */ `
${GRAIN}
uniform vec3 uLit, uMid, uDeep;
varying vec3 vUp, vBall;
void main() {
  vec2 q = vBall.xy * 1.3 + vBall.z * vec2(.9, -.7) + 60.;
  float px = max(length(dFdx(q)), length(dFdy(q))) * .7, e = max(.07, px), here = detail(q, px);
  vec2 bump = vec2(detail(q + vec2(e, 0.), px) - here, detail(q + vec2(0., e), px) - here) / e;
  vec3 up = normalize(normalize(vUp) - vec3(bump * .13, 0.));
  float light = .3 + .2 * up.z + .6 * smoothstep(-.1, .9, dot(up, normalize(vec3(${LIGHT.join(', ')}))));
  vec3 color = mix(mix(uDeep, uMid, smoothstep(.12, .46, light)), uLit, smoothstep(.5, .8, light));
  gl_FragColor = vec4(color, 1.);
}`;
