import * as THREE from 'three';

// A small, single-sample mirror of the scene. Use the tangent plane under the
// wheels (not world Y=0) so the reflection tracks changes in elevation and grade.
export class RoadMirror {
  constructor(road) {
    this.camera = new THREE.PerspectiveCamera();
    this.target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter });
    road.asphaltMat.uniforms.reflection.value = this.target.texture;
    this.normal = new THREE.Vector3();
    this.direction = new THREE.Vector3();
  }

  resize(width, height, economy) {
    const scale = Math.min(economy ? 0.22 : 0.38, 600 / Math.max(width, height));
    this.target.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  }

  render(renderer, scene, camera, car) {
    // A car object is optional: during a rebuild there is a frame where the
    // race car does not exist yet, and the mirror must simply skip.
    const anchor = car?.group ?? car;
    if (!anchor?.isObject3D) {
      renderer.setRenderTarget(null);
      return;
    }
    const mirror = this.camera;
    const origin = anchor.position;
    const n = this.normal.set(0, 1, 0).applyQuaternion(anchor.quaternion);
    mirror.position.copy(camera.position).sub(origin).reflect(n).add(origin);
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(n).negate();
    this.direction.set(0, 0, -1).applyQuaternion(camera.quaternion).reflect(n);
    mirror.lookAt(this.direction.add(mirror.position));
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, mirror);
    renderer.setRenderTarget(null);
  }
}
