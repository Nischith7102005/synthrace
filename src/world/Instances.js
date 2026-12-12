import * as THREE from 'three';

// Keep imported transforms (including meshopt's position/scale quantization).
// One draw per kind of fixture instead of one per mesh per road segment.
export class Instances extends THREE.InstancedMesh {
  constructor(parent, template, count) {
    super(template.geometry, template.material, count);
    template.updateMatrix();
    this.local = template.matrix.clone();
    this.matrixAt = new THREE.Matrix4();
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(this);
  }

  put(index, object) {
    object.updateMatrix();
    this.setMatrixAt(index, this.matrixAt.multiplyMatrices(object.matrix, this.local));
    this.instanceMatrix.needsUpdate = true;
    this.boundingSphere = null;
  }
}

export function unlit(color, map = null) {
  return new THREE.MeshBasicMaterial({ color, map, toneMapped: false });
}

export function plane(width, height, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.set(x, y, z);
  return mesh;
}
