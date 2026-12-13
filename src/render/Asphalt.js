import * as THREE from 'three';

// The surface, road paint, studs, lamps, projected beams and contact shadow all
// share one pass. UVs are measured in metres across and along the ribbon.
export function asphaltMaterial(aggregate, lane, edge) {
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      aggregate: { value: aggregate },
      reflection: { value: null },
      toCar: { value: new THREE.Matrix4() },
      wet: { value: 1 },
      brake: { value: 0 },
      lane: { value: lane },
      edge: { value: edge }
    },
    vertexShader: `
      uniform mat4 toCar;
      varying vec2 road;
      varying vec2 local;
      varying vec4 clip;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        local = (toCar * modelMatrix * vec4(position, 1.0)).xz;
        road = uv;
        gl_Position = clip = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      varying vec2 road;
      varying vec2 local;
      varying vec4 clip;
      uniform sampler2D aggregate;
      uniform sampler2D reflection;
      uniform float wet;
      uniform float brake;
      uniform float lane;
      uniform float edge;
      #include <fog_pars_fragment>

      // Analytic coverage keeps the thin lane edges stable at grazing angles.
      float band(float d, float width, float aa) {
        return clamp((width - abs(d)) / aa + 0.5, 0.0, 1.0) * min(1.0, width * 2.0 / aa);
      }
      float pool(vec2 d) { return 1.0 / (1.0 + dot(d,d)); }
      void main() {
        float x = abs(road.x);
        float z = road.y;
        vec3 grit = texture2D(aggregate, road / 6.0).rgb;
        vec3 ripple = texture2D(aggregate, road.yx / vec2(14.0, 8.0)).rgb;
        float grain = clamp(0.10 + grit.r * 1.2 + ripple.g * 0.52, 0.16, 1.65);
        float track = abs(mod(x, lane) - lane * 0.5);
        float tire = smoothstep(0.13, 0.42, abs(track - 0.82));
        float puddles = smoothstep(0.23, 0.79, grit.b * 0.56 + ripple.b * 0.48 + 0.06 * tire);

        float ax = max(fwidth(road.x), 0.002);
        float az = max(fwidth(z), 0.004);
        float dash = mod(z + 6.0, 12.0) - 6.0;
        float divider = min(x, abs(x - lane));
        float stripe = band(divider, 0.077, ax) * band(dash, 2.34, az);
        float shoulder = band(x - edge + 0.86, 0.083, ax);
        float yellow = band(x - edge + 0.36, 0.052, ax);
        float stud = band(divider, 0.077, ax) * band(dash - 2.76, 0.09, az);
        float line = max(stripe, shoulder);
        vec3 paint = vec3(0.71, 0.8, 0.97) * line + vec3(1.0, 0.56, 0.11) * yellow;

        // Reproject the low-resolution mirror, perturb it with two scales of
        // aggregate, then stretch highlights along the viewing direction.
        vec2 screen = clip.xy / clip.w * vec2(0.5, -0.5) + 0.5;
        float near = 1.0 - smoothstep(8.0, 68.0, vFogDepth);
        float spread = (0.013 + 0.075 * near) * (1.3 - 0.74 * puddles);
        vec2 slope = (grit.rg - 0.5) + (ripple.gr - 0.5) * 0.56;
        vec2 tap = vec2(0.0, spread * 0.65);
        vec2 st = screen + slope * vec2(0.013, spread * 1.7);
        vec3 reflected = texture2D(reflection, st).rgb * 0.36;
        reflected += (texture2D(reflection, st - tap).rgb + texture2D(reflection, st + tap).rgb) * 0.2;
        reflected += (texture2D(reflection, st - tap * 2.4).rgb + texture2D(reflection, st + tap * 2.4).rgb) * 0.12;
        float sheen = mix(0.04, 0.31 + 0.55 * puddles, wet) * (1.0 - 0.56 * line);

        // Pools from the rows of luminaires, and headlight falloff in car space.
        vec2 lamp = vec2((x - edge + 2.55) / 5.0, (mod(z + 10.0, 32.0) - 16.0) / 6.0);
        float lamps = pool(lamp);
        float forward = -local.y;
        float beams = smoothstep(1.9, 5.8, forward) * (1.0 - smoothstep(11.0, 39.0, forward));
        beams *= 1.0 - smoothstep(0.34, 1.0, abs(abs(local.x) - 0.95) / (1.2 + 0.22 * forward + 0.001));
        vec3 light = vec3(0.012, 0.017, 0.038) + lamps * vec3(0.049, 0.038, 0.031);
        light += vec3(0.113, 0.168, 0.231) * beams;
        vec3 surface = light * (0.44 + tire * 0.12) + paint * (0.36 + 0.24 * lamps + beams);
        surface += reflected * sheen;
        surface += vec3(1.0, 0.68, 0.32) * stud;
        surface *= (0.59 + grain * grain * 0.43) * (0.86 + grit.g * 0.38);
        surface *= 0.37 + 0.63 * smoothstep(0.0, 1.22, edge - x);

        // The body occludes the road and the two tail clusters light the water
        // behind it. Braking arrives as 0..1 from the live car, so the red on
        // the asphalt pulse with the brake lights.
        vec2 box = max(abs(local) - vec2(0.88, 2.22), 0.0);
        surface *= mix(0.055, 1.0, smoothstep(0.02, 0.69, length(box)));
        float aft = local.y - 2.42;
        float streak = pool(vec2((abs(local.x) - 0.66 + slope.x * .32) / .26, (aft - 0.6) / 1.5));
        surface += vec3(0.9, 0.006, 0.03) * streak * (0.11 + wet * 0.34 + brake * 0.78)
          * smoothstep(-0.3, 0.5, aft) * grain * grain * (0.5 + puddles);
        gl_FragColor = vec4(surface, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  });
}
