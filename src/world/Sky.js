import * as THREE from 'three';

// Distant skyline and stars stay at optical infinity in both cameras. Nearby
// architecture, trees and fixtures are real geometry with their own parallax.
export function createSky(assets) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      city: { value: assets.city }, hills: { value: assets.fuji },
      rural: { value: 0 }, aurora: { value: 0 }, cosmic: { value: 0 },
      tint: { value: new THREE.Color() }, time: { value: 0 }
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      uniform sampler2D city, hills;
      uniform float rural, aurora, cosmic, time;
      uniform vec3 tint;

      vec3 curtains(vec2 uv) {
        float phase = 3.0 * uv.x + time * 0.14;
        float y = uv.y - 0.15 - 0.035 * sin(phase * 2.0) - 0.042 * cos(phase * 4.4);
        float rays = 0.64 + 0.09 * sin(phase * 156.0) + 0.18 * sin(phase * 41.0);
        float a = exp(-abs(y) * 17.0) * smoothstep(-0.02, 0.0, y);
        float b = exp(-abs(y - 0.09) * 11.0) * smoothstep(0.0, 0.1, y);
        return (vec3(0.02, 0.8, 0.34) * a + vec3(0.18, 0.29, 0.58) * b) * rays;
      }
      vec3 planet(vec2 uv, vec3 base) {
        vec2 p = uv - vec2(0.26, 0.2);
        p = mat2(0.94, -0.34, 0.34, 0.94) * p;
        float d = length(p);
        float r = length(p * vec2(1.0, 5.5));
        vec3 col = base + 0.09 * vec3(0.7, 0.18, 1.0) * exp(-d * 9.0);
        if (d < 0.098) {
          float lit = smoothstep(-0.1, 0.1, p.y - 0.58 * p.x);
          col = vec3(0.023, 0.018, 0.11) + vec3(0.48, 0.23, 0.59) * lit * lit;
          col += pow(d / 0.098, 14.0) * vec3(0.85, 0.43, 1.0) * lit;
        }
        if (d > 0.098 || p.y < 0.0) {
          float rings = smoothstep(0.12, 0.126, r) * (1.0 - smoothstep(0.19, 0.2, r));
          col += vec3(0.62, 0.34, 0.95) * rings * (0.38 + 0.25 * cos(r * 415.0) + 0.17 * sin(930.0 * r));
        }
        return col;
      }
      void main() {
        vec3 dir = normalize(direction);
        float yaw = atan(dir.x, -dir.z);
        float height = asin(clamp(dir.y, -1.0, 1.0));
        float u = 1.0 - abs(mod(0.59 + yaw * 0.63662, 2.0) - 1.0);
        vec3 color = texture2D(city, vec2(u, 0.39 + height * 1.14)).rgb;
        if (rural > 0.0) {
          vec3 mountains = texture2D(hills, vec2(u, 0.19 + height * 1.14)).rgb;
          color = mix(color, mountains, rural);
        }
        color *= tint;
        if (aurora > 0.0) color += curtains(vec2(yaw, height)) * aurora;
        if (cosmic > 0.0) color = mix(color, planet(vec2(yaw, height), color), cosmic);
        color = mix(color, vec3(0.002, 0.006, 0.039), smoothstep(0.49, 0.62, height));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), material);
  sky.frustumCulled = false;
  sky.renderOrder = 1;
  return sky;
}
