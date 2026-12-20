// A quantized part (KHR_mesh_quantization, scripts/ghost-parts.sh) put in its model's space (modelSpace.ts): its node's
// scale and offset turn the small integers back into the model's units, without clipping them at ±1.
import * as THREE from 'three';
import { intoModelSpace } from '@/lib/team/modelSpace';

describe("a part's mesh in its model's space", () => {
  it('turns quantized positions, normals and texture places into floats in the model\'s units', () => {
    const geometry = new THREE.BufferGeometry();
    // Two vertices at the quantized grid's ends, and the node that maps it to 0.3 … 0.7 on x.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Int16Array([-32767, 0, 0, 32767, 32767, 0]), 3, true));
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 0, 127, 0, 127, 0]), 3, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array([0, 65535, 65535, 0]), 2, true));
    const mesh = new THREE.Mesh(geometry);
    mesh.scale.setScalar(0.2);
    mesh.position.set(0.5, 0.4, 0);
    mesh.updateMatrixWorld(true);

    intoModelSpace(mesh);

    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(position.array).toBeInstanceOf(Float32Array);
    expect(position.normalized).toBe(false);
    expect([position.getX(0), position.getY(0), position.getX(1), position.getY(1)].map((v) => +v.toFixed(4))).toEqual([0.3, 0.4, 0.7, 0.6]);
    expect([...(geometry.getAttribute('normal') as THREE.BufferAttribute).array].map((v) => +v.toFixed(4))).toEqual([0, 0, 1, 0, 1, 0]);
    expect([...(geometry.getAttribute('uv') as THREE.BufferAttribute).array]).toEqual([0, 1, 1, 0]);
    expect([mesh.position.toArray(), mesh.scale.toArray()]).toEqual([[0, 0, 0], [1, 1, 1]]);
  });

  it('leaves a model already in floats as it is, but in its space', () => {
    const geometry = new THREE.BufferGeometry();
    const floats = new THREE.BufferAttribute(new Float32Array([1, 2, 3]), 3);
    geometry.setAttribute('position', floats);
    const mesh = new THREE.Mesh(geometry);
    mesh.position.set(1, 0, 0);
    mesh.updateMatrixWorld(true);
    intoModelSpace(mesh);
    expect(geometry.getAttribute('position')).toBe(floats);
    expect([...floats.array]).toEqual([2, 2, 3]);
  });
});
