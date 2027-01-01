/** Three.js adds the camera matrices and precision lines itself. */
const noise = /* glsl */`
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }`

export const star = {
  vertex: /* glsl */`
    attribute float size; attribute float seed; attribute vec3 tint; attribute float soft; attribute float keep;
    uniform float time, scale, calm, hush;
    varying vec3 vTint; varying float vA; varying float vSoft;
    void main(){
      vec4 p = modelViewMatrix * vec4(position, 1.);
      float d = -p.z;
      float tw = 1. + (1. - calm) * .22 * sin(time * (1. + fract(seed) * 2.) + seed * 40.);
      gl_PointSize = clamp(size * tw * scale / max(d, .1), 0., 900.);
      // small stars fade early, great ones are seen from far away; all fade out just before the camera passes
      vA = smoothstep(40. + size * 46., 12. + size * 12., d) * smoothstep(.6, 5., d) * mix(1., keep, hush);
      vTint = tint; vSoft = soft;
      gl_Position = projectionMatrix * p;
    }`,
  fragment: /* glsl */`
    varying vec3 vTint; varying float vA; varying float vSoft;
    void main(){
      vec2 q = gl_PointCoord - .5; float d = length(q) * 2.;
      if (d > 1.) discard;
      float core = smoothstep(.2, .05, d) * (1. - vSoft);
      float halo = pow(1. - d, 2.6) * .75;
      float ray = (1. - vSoft) * .35 * pow(1. - d, 3.) * (smoothstep(.035, 0., abs(q.x)) + smoothstep(.035, 0., abs(q.y)));
      gl_FragColor = vec4(mix(vTint, vec3(1.), core * .85) * (core + halo + ray), 1.) * vA;
    }`
}

/** A photo seen through a small glass planet: bulged, rim-lit, with a slow highlight. */
export const orb = {
  vertex: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragment: /* glsl */`
    uniform sampler2D map; uniform float ready, alpha, time, hot; uniform vec3 tint; uniform vec2 look;
    varying vec2 vUv;
    void main(){
      vec2 q = vUv * 2. - 1.; float d = length(q);
      float edge = fwidth(d) * 1.5;
      if (d > 1.) discard;
      float z = sqrt(max(0., 1. - d * d));
      vec2 uv = .5 + q * (.5 - .09 * z) + look * .035 * z;
      vec3 c = mix(tint * .25, texture2D(map, uv).rgb, ready);
      vec3 n = vec3(q, z);
      float light = .5 + .62 * max(dot(n, normalize(vec3(-.5, .65, .6))), 0.);
      float rim = pow(1. - z, 3.2);
      c = c * light + tint * rim * (1.1 + hot) + pow(max(dot(n, normalize(vec3(-.45, .6, .75))), 0.), 42.) * .35;
      gl_FragColor = vec4(c, alpha * smoothstep(1., 1. - edge, d));
      #include <colorspace_fragment>
    }`
}

/** Space-time: a grid that sinks under the weight of nearby events. */
export const MASSES = 14
export const fabric = {
  vertex: /* glsl */`
    uniform vec4 mass[${MASSES}]; varying vec3 vP; varying float vSink; varying float vD;
    void main(){
      vec4 w = modelMatrix * vec4(position, 1.); float sink = 0.;
      for (int i = 0; i < ${MASSES}; i++) { vec2 d = w.xz - mass[i].xy; sink += mass[i].z / (1. + dot(d, d) * mass[i].w); }
      w.y -= sink; vSink = sink; vP = w.xyz;
      vec4 v = viewMatrix * w; vD = -v.z;
      gl_Position = projectionMatrix * v;
    }`,
  fragment: /* glsl */`
    uniform vec3 tint; uniform float time; varying vec3 vP; varying float vSink; varying float vD;
    float line(vec2 p, float s){ vec2 g = abs(fract(p / s - .5) - .5) / fwidth(p / s); return 1. - min(min(g.x, g.y), 1.); }
    void main(){
      float a = line(vP.xz, 2.5) * .34 + line(vP.xz, 12.5) * .4;
      float pulse = smoothstep(.985, 1., sin(vP.z * .05 - time * .9)) * .5;
      float fade = smoothstep(105., 12., vD) * smoothstep(75., 20., abs(vP.x - cameraPosition.x));
      vec3 c = mix(tint * .55, tint * 1.5, clamp(vSink * .22, 0., 1.));
      gl_FragColor = vec4(c * (a * (1. + pulse)) * fade, 1.);
    }`
}

export const nebula = {
  vertex: /* glsl */`varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`,
  fragment: /* glsl */`
    uniform vec3 a, b; uniform vec2 drift; uniform float aspect, time; varying vec2 vP; ${noise}
    void main(){
      vec2 p = vP * vec2(aspect, 1.) * .9 + drift;
      float n = noise(p * 1.1) * .55 + noise(p * 2.3 + 7. + time * .01) * .3 + noise(p * 5.1 + 3.) * .15;
      float m = noise(p * .8 + 20.);
      float band = smoothstep(1.5, .1, abs(vP.y * 1.1 - .25 + (m - .5) * 1.1));
      vec3 c = vec3(.0012, .0016, .005) + mix(a, b, m) * pow(n, 3.4) * band * 1.25;
      gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - .5) * .0012, 1.);
      #include <colorspace_fragment>
    }`
}

/** Lightning: a camera-facing ribbon, white-hot in the middle with a soft coloured glow around it. */
export const bolt = {
  vertex: /* glsl */`
    attribute vec3 before, after; attribute float side, power;
    uniform vec2 size; uniform float width;
    varying float vSide, vPower;
    void main(){
      mat4 m = projectionMatrix * modelViewMatrix;
      vec4 p = m * vec4(position, 1.), a = m * vec4(before, 1.), b = m * vec4(after, 1.);
      vec2 P = p.xy / p.w * size, A = a.xy / a.w * size, B = b.xy / b.w * size;
      vec2 pa = P - A, bp = B - P;
      // a segment seen end-on, or crossing behind the camera, has no usable direction
      if (dot(pa, pa) < .5 || a.w < .2) pa = bp; if (dot(bp, bp) < .5 || b.w < .2) bp = pa;
      vec2 u = normalize(pa + 1e-4), v = normalize(bp + 1e-4); if (dot(u, v) < -.3) v = u;
      vec2 t = normalize(u + v + 1e-4), n = vec2(-t.y, t.x);
      float miter = 1. / max(.75, dot(n, vec2(-u.y, u.x)));
      float w = clamp(width * size.y / p.w, 7., 30.) * power * smoothstep(1.5, 5., p.w);
      p.xy += n * side * w * miter / size * p.w;
      vSide = side; vPower = power;
      gl_Position = p;
    }`,
  fragment: /* glsl */`
    uniform vec3 tint; uniform float glow; varying float vSide, vPower;
    void main(){
      float d = abs(vSide), core = smoothstep(.13, .04, d), halo = pow(1. - d, 3.) * .5;
      gl_FragColor = vec4((vec3(.92, .98, 1.) * core + tint * halo) * glow * smoothstep(0., .35, vPower), 1.);
    }`
}
