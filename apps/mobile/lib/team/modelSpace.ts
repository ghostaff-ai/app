import * as THREE from 'three';

// A worn part is shipped with its geometry quantized (KHR_mesh_quantization, scripts/ghost-parts.sh): positions,
// normals and texture places as small integers, with the node's scale and offset turning them back into the model's
// space. The renderer puts every mesh in the model's own space (so what is worn breathes with the body), which
// writes the node's transform into the vertices: done on small integers it would clip every value past ±1, so each
// attribute is made plain floats first. A model already in floats (the bundled ones) is left as it is.

function toFloats(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const { count, itemSize } = attribute;
  const out = new Float32Array(count * itemSize);
  const get = [attribute.getX, attribute.getY, attribute.getZ, attribute.getW];
  for (let i = 0; i < count; i++) for (let c = 0; c < itemSize; c++) out[i * itemSize + c] = get[c]!.call(attribute, i);
  return new THREE.BufferAttribute(out, itemSize);
}

/** Moves a mesh's geometry into its model's space (its world transform baked in), leaving the mesh untransformed. */
export function intoModelSpace(mesh: THREE.Mesh): void {
  const geometry = mesh.geometry as THREE.BufferGeometry;
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const plain = attribute instanceof THREE.BufferAttribute && attribute.array instanceof Float32Array && !attribute.normalized;
    if (!plain) geometry.setAttribute(name, toFloats(attribute));
  }
  geometry.applyMatrix4(mesh.matrixWorld);
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
}
