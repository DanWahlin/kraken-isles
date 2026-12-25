import { BoxGeometry, InstancedMesh, Mesh, MeshBasicNodeMaterial, Scene, type Material } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { releaseGpuCopies } from './gpu-release';

describe('releaseGpuCopies', () => {
  it("frees the shaders only the sleeping parts' plain meshes use", async () => {
    const freed: string[] = [];
    const material = (name: string): Material => {
      const m = new MeshBasicNodeMaterial();
      m.addEventListener('dispose', () => freed.push(name));
      return m;
    };
    const own = material('own');
    const shared = material('shared with the scene');
    const instanced = material('instanced');
    const both = material('plain and instanced');

    const scene = new Scene();
    const hidden = new Mesh(new BoxGeometry(), shared);
    hidden.visible = false;
    scene.add(hidden);
    const roots = [
      new Mesh(new BoxGeometry(), own),
      new Mesh(new BoxGeometry(), own),
      new Mesh(new BoxGeometry(), shared),
      new InstancedMesh(new BoxGeometry(), instanced, 2),
      new Mesh(new BoxGeometry(), both),
      new InstancedMesh(new BoxGeometry(), both, 2),
    ];

    const out = await releaseGpuCopies(roots, scene);
    expect(freed).toEqual(['own']);
    expect(out.materials).toBe(1);
  });
});
