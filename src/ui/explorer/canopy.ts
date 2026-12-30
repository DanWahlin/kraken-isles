import {
  BoxGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  MeshBasicNodeMaterial,
  CanvasTexture,
  SRGBColorSpace,
  PlaneGeometry,
  Group,
  Scene,
  HemisphereLight,
  DirectionalLight,
  OrthographicCamera,
  Color,
  InstancedMesh,
  Object3D,
  Vector3,
  type BufferGeometry,
} from 'three/webgpu';
import { mulberry32 } from '../../util/math';
import { aim, halfHeight, halfWidth, type View } from './camera';
import { sceneRenderer } from './SceneCanvas';

/** A shaded spray of leaves, baked once and reused at different depths, scales and tints. */
function foliageTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const random = mulberry32(245);
  // Layer small clusters from the shaded underside to the sunlit crown.
  const sprays = Array.from({ length: 52 }, (_, i) => {
    const angle = i * 2.4,
      r = 185 * Math.sqrt(i / 52);
    return { x: 256 + r * Math.cos(angle), y: 259 + r * 0.91 * Math.sin(angle), size: 39 + random() * 26 };
  }).sort((a, b) => b.y - a.y);
  for (const { x, y, size } of sprays) {
    const light = (490 - y) / 490;
    ctx.fillStyle = `hsl(${175 - light * 62} 48% ${12 + light * 22}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, size * 0.82, size * 0.77, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let j = 0; j < 54; j++) {
      const angle = j * 2.4,
        r = Math.sqrt(random()) * size;
      const dx = r * Math.cos(angle),
        dy = r * Math.sin(angle);
      const strength = light * 0.77 + 0.21 * random() - (0.2 * dy) / size - (0.07 * dx) / size;
      const hue = 183 - 92 * strength + random() * 12;
      const l = 13 + strength * 43;
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.rotate(angle + random() - 0.5);
      ctx.scale(12 + random() * 18, 5 + random() * 7);
      ctx.fillStyle = `hsl(${hue} 49% ${l}%)`;
      ctx.beginPath();
      ctx.moveTo(-0.9, 0);
      ctx.quadraticCurveTo(-0.05, -1.35, 1, 0);
      ctx.quadraticCurveTo(0, 1.4, -0.9, 0);
      ctx.fill();
      ctx.fillStyle = `hsl(${hue - 7} 55% ${l + 7}%)`;
      ctx.beginPath();
      ctx.moveTo(-0.9, 0);
      ctx.quadraticCurveTo(-0.05, -1.35, 1, 0);
      ctx.fill();
      ctx.restore();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export const deckY = -1.34;
export interface Pose extends View {
  span: number;
  climb: number;
  delivery: number;
}

export async function createCanopy(canvas: HTMLCanvasElement) {
  const renderer = await sceneRenderer(canvas);
  const scene = new Scene();
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 80);
  const sun = new DirectionalLight(0xffebbd, 3.2);
  sun.position.set(-5, 9, 6);
  const rim = new DirectionalLight(0xffb254, 3.6);
  rim.position.set(4, 6, -5);
  scene.add(sun, rim, new HemisphereLight(0xd6faff, 0x78628a, 1.85));
  const material = new MeshStandardNodeMaterial({ roughness: 0.87 });
  const block = new BoxGeometry();
  const stone = new DodecahedronGeometry(0.5);
  const disk = new CylinderGeometry(0.5, 0.5, 1, 48);
  const pole = new CylinderGeometry(0.42, 0.5, 1, 8);
  const spray = new PlaneGeometry(1, 1);
  const texture = foliageTexture();
  const foliage = new MeshBasicNodeMaterial({ map: texture, alphaTest: 0.38, alphaToCoverage: true });
  const up = new Vector3(0, 1, 0);
  const direction = new Vector3();
  const batches: InstancedMesh[] = [];
  const rand = mulberry32(74);
  function model(
    build: (
      piece: (
        shape: BufferGeometry,
        color: number,
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
        turn?: number,
        tilt?: number,
      ) => void,
    ) => void,
  ) {
    const group = new Group();
    const parts = new Map<BufferGeometry, { piece: Object3D; paint: Color }[]>();
    build((shape, color, x, y, z, w, h, d, turn = 0, tilt = 0) => {
      const piece = new Object3D();
      piece.position.set(x, y, z);
      piece.scale.set(w, h, d);
      piece.rotation.set(0, turn, tilt);
      piece.updateMatrix();
      if (!parts.has(shape)) parts.set(shape, []);
      parts.get(shape)!.push({ piece, paint: new Color(color) });
    });
    for (const [geometry, items] of parts) {
      const batch = new InstancedMesh(geometry, geometry === spray ? foliage : material, items.length);
      items.forEach(({ piece, paint }, i) => {
        batch.setMatrixAt(i, piece.matrix);
        batch.setColorAt(i, paint);
      });
      batches.push(batch);
      group.add(batch);
    }
    scene.add(group);
    return group;
  }
  const brass = 0xe6aa55;
  const leaves = [0x73baca, 0x97d4ae, 0xc5df8b, 0xf9ee98, 0xfffddf];
  model((add) => {
    // A brass-bound relief map, with a course of stepping stones through the forest.
    for (const [y, w, h, col] of [
      [-3, 13, 0.35, 0x432834],
      [-2.81, 13.15, 0.12, brass],
      [-2.62, 12.95, 0.27, 0x714132],
      [-2.45, 13.1, 0.09, brass],
      [-2.37, 12.76, 0.1, 0x0d5157],
    ])
      add(disk, col, 0, y, 0, w, h, w * 0.66);
    for (let i = 0; i < 80; i++) {
      const a = (i * Math.PI) / 40;
      const x = 6.22 * Math.sin(a),
        z = 4.05 * Math.cos(a);
      add(block, brass, x, -2.3, z, 0.045, 0.035, i % 5 === 0 ? 0.36 : 0.15, a);
    }
    for (let i = 0; i < 70; i++) {
      const a = rand() * Math.PI * 2,
        r = 1.4 + rand() * 4.25;
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r * 0.65;
      if (Math.abs(x) < 1.05) continue;
      const size = 0.45 + rand() * 1.15;
      add(stone, 0x334948, x, -2.37, z, size, 0.3 + size * 0.42, size, rand());
      for (let k = 0; k < 3; k++) {
        add(
          spray,
          leaves[(i + k) % 4],
          x + (k - 1) * size * 0.25,
          -2.11 + rand() * 0.18,
          z + rand() * 0.35,
          size * (0.72 + 0.35 * rand()),
          size * (0.43 + rand() * 0.32),
          1,
          rand() - 0.35,
          rand() * 0.7 - 0.35,
        );
      }
    }
    for (let i = 0; i < 15; i++) {
      const z = i * 0.4 - 2.9;
      add(stone, 0x61ccbb, Math.sin(z * 2) * 0.55, -2.29, z, 0.6 + rand() * 0.54, 0.05, 0.23, rand() * 0.3);
    }
    for (const side of [-1, 1]) {
      for (const [offset, z, height] of [
        [4.32, -2.05, 4.2],
        [5.2, -1.25, 3.7],
        [5.83, -0.05, 2.8],
        [4.72, 0.78, 2.3],
      ]) {
        const x = side * offset,
          h = height + (side < 0 ? 0.38 : 0);
        add(pole, 0x583327, x, -2.35 + h * 0.5, z, 0.33, h - 0.2, 0.33);
        for (let k = 0; k < 7; k++) {
          const angle = k * 2.4;
          const reach = 0.68 + rand() * 0.52;
          const y = h - 3.35 + k * 0.21;
          const tx = x + reach * Math.cos(angle),
            tz = z - reach * Math.sin(angle);
          add(
            pole,
            0x68422c,
            (x + tx) / 2,
            y - 0.53,
            (z + tz) / 2,
            0.12,
            Math.hypot(reach, 0.86),
            0.12,
            angle,
            -Math.atan2(reach, 0.86),
          );
          const width = 1.12 + rand() * 0.86;
          add(
            spray,
            leaves[Math.floor(k * 0.65)],
            tx,
            y + 0.12,
            tz,
            width,
            width * (0.68 + rand() * 0.2),
            1,
            rand() * 0.86 - 0.23,
            rand() * 0.55 - 0.28,
          );
        }
        add(spray, 0xaccf95, x, h - 2.43, z + 0.37, 1.55, 1.48, 1, 0.2);
        add(spray, 0xfff7ba, x, h - 1.81, z, 2.06, 1.56, 1, 0.2);
      }
    }
    for (let i = 0; i < 66; i++) {
      const x = (rand() > 0.5 ? 1 : -1) * (3.7 + rand() * 3.2);
      add(stone, 0xffdf6f, x, rand() * 5.8 - 2.1, rand() * 4 - 2, 0.045, 0.055, 0.045);
    }
  });
  function tower(sign: number) {
    const trunk = model((add) => {
      add(pole, 0x75402e, 0, 0.5, 0, 0.58, 1, 0.58);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        add(pole, 0x492c29, Math.sin(a) * 0.23, 0.5, Math.cos(a) * 0.23, 0.12, 1, 0.12);
      }
    });
    const deck = model((add) => {
      for (let i = 0; i < 11; i++)
        add(block, i % 2 ? 0xb66a39 : 0xe59b50, (i - 5) * 0.205, -0.08, 0, 0.19, 0.14, 1.7);
      for (const z of [-0.78, 0.78]) {
        add(block, 0x633322, 0, -0.23, z, 2.32, 0.23, 0.16);
        add(block, brass, 0, -0.16, z * 1.12, 2.34, 0.044, 0.04);
        for (const x of [-0.86, 0.86])
          add(block, 0x88452a, x * 0.6, -0.53, z * 0.62, 0.14, 1.1, 0.14, 0, -Math.sign(x) * 0.9);
      }
      for (const x of [-1, 0, 1]) {
        add(pole, 0x633c25, x, 0.35, -0.72, 0.105, 0.82, 0.105);
        add(stone, brass, x, 0.78, -0.72, 0.17, 0.17, 0.17);
      }
      add(block, 0xcf8640, 0, 0.57, -0.72, 2.05, 0.09, 0.1);
      add(pole, 0x72422b, sign * 0.84, 0.59, 0.39, 0.095, 1.25, 0.095);
      add(block, 0xffda75, sign * 0.84, 1.17, 0.39, 0.235, 0.34, 0.235, 0.4);
      add(block, 0x65302c, sign * 0.84, 1.38, 0.39, 0.32, 0.08, 0.32, 0.4);
      add(stone, 0xd08b47, sign * 0.84, 1.47, 0.39, 0.13, 0.17, 0.13);
      for (let i = 0; i < 4; i++) add(disk, 0xe5a454, 0, -0.5 - i * 0.085, 0, 0.68, 0.05, 0.68);
    });
    return (x: number, y: number) => {
      trunk.position.set(x, -2.45, 0);
      trunk.scale.y = y + 2.45;
      deck.position.set(x, y, 0);
    };
  }
  const low = tower(-1),
    high = tower(1);
  const ropeMaterial = new MeshStandardNodeMaterial({ color: 0xf9d080 });
  const rope = new Mesh(pole, ropeMaterial);
  scene.add(rope);
  const cargo = model((add) => {
    add(block, 0xbc6631, 0, -0.4, 0, 0.56, 0.45, 0.48);
    for (const x of [-0.18, 0.18]) add(block, brass, x, -0.4, 0, 0.055, 0.49, 0.51);
    add(block, 0xffdf87, 0, -0.115, 0, 0.08, 0.25, 0.08);
    add(stone, brass, 0, 0, 0, 0.2, 0.2, 0.2);
  });
  let disposed = false;
  function dispose() {
    disposed = true;
    batches.forEach((batch) => batch.dispose());
    for (const asset of [block, stone, disk, pole, spray, texture, foliage, material, ropeMaterial])
      asset.dispose();
    void renderer.dispose();
  }
  function draw(pose: Pose) {
    if (disposed) return;
    const { span, climb, delivery } = pose;
    aim(camera, pose);
    low(-span / 2, deckY);
    high(span / 2, deckY + climb);
    rope.position.set(0, deckY + climb / 2, 0);
    rope.scale.set(0.055, Math.hypot(span, climb), 0.055);
    rope.quaternion.setFromUnitVectors(up, direction.set(span, climb, 0).normalize());
    cargo.position.set((delivery - 0.5) * span, deckY + delivery * climb, 0);
    renderer.render(scene, camera);
  }
  try {
    camera.position.z = 21;
    await renderer.compileAsync(scene, camera);
    return { draw, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
