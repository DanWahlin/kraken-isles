import {
  CanvasTexture,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  type Node,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three/webgpu';
import { color, normalView, normalWorld, positionGeometry, texture, uniform, uv } from 'three/tsl';
import { mulberry32 } from '../../util/math';
import { aim, halfHeight, halfWidth, type View } from './camera';
import { sceneRenderer } from './SceneCanvas';
import coastlines from './land.json';

export interface GlobePose extends View {
  axis: { x: number; y: number; z: number };
  latitude: number;
  hour: number;
}

// A painted atlas, not a source of geographic measurements.
function atlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1440;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(4, 4);
  ctx.translate(180, 90);
  ctx.fillStyle = '#116bac';
  ctx.fillRect(-180, -90, 360, 180);
  const land = new Path2D();
  land.addPath(new Path2D(coastlines.join('')), new DOMMatrix().scale(0.25));
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#42c6c8';
  ctx.stroke(land);
  const belt = ctx.createLinearGradient(0, -72, 0, 72);
  for (const [offset, paint] of [
    [0, '#ebf6dd'],
    [0.18, '#73b381'],
    [0.33, '#eac578'],
    [0.5, '#37976e'],
    [0.68, '#d2bc73'],
    [0.85, '#6daf88'],
    [1, '#f2fcff'],
  ] as const)
    belt.addColorStop(offset, paint);
  ctx.fillStyle = belt;
  ctx.fill(land, 'evenodd');
  const random = mulberry32(452);
  ctx.fillStyle = '#e2fbff';
  for (let i = 0; i < 3500; i++) {
    const x = random() * 360 - 180,
      y = random() * 180 - 90;
    ctx.globalAlpha = Math.abs(y) > 73 ? 0.85 : random() * 0.23;
    ctx.beginPath();
    ctx.ellipse(x, y, 0.3 + random() * 4, 0.15 + random() * 0.75, Math.sin(x * 0.1) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#cdedff44';
  ctx.lineWidth = 0.19;
  for (let x = -180; x < 180; x += 15) ctx.strokeRect(x, -90, 15, 180);
  for (let y = -90; y < 90; y += 15) ctx.strokeRect(-180, y, 360, 15);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

function portBadge(letter: 'N' | 'S', tint: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(64, 64);
  ctx.lineJoin = 'round';
  ctx.save();
  ctx.beginPath();
  if (letter === 'N') ctx.arc(0, 0, 48, 0, Math.PI * 2);
  else {
    ctx.rotate(Math.PI / 4);
    ctx.rect(-39, -39, 78, 78);
  }
  ctx.restore();
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.strokeStyle = '#061525';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.fillStyle = '#061525';
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(letter, 0, 21);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return new MeshBasicNodeMaterial({
    map,
    alphaTest: 0.5,
    alphaToCoverage: true,
    depthTest: false,
    depthWrite: false,
  });
}

export async function createGlobe(canvas: HTMLCanvasElement) {
  const renderer = await sceneRenderer(canvas);
  const scene = new Scene();
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 80);
  camera.position.z = 21;
  const globe = new Group();
  scene.add(globe);
  const map = atlas();
  const material = new MeshBasicNodeMaterial();
  const latitude = uniform(0.64);
  const light = normalWorld.x.negate();
  const edge = normalView.z.clamp().oneMinus().pow(3);
  const day = light.smoothstep(-0.035, 0.035);
  const ocean = texture(map).rgb.mul(day.mul(light.max(0).mul(0.8).add(0.48)).add(0.075));
  const surface = ocean.add(color(0x419be0).mul(edge)).add(color(0x06122d));
  const band = (at: Node<'float'> | number, width: number) =>
    positionGeometry.y
      .sub(at)
      .abs()
      .smoothstep(width, width + 0.006)
      .oneMinus();
  const dash = uv().x.mul(26).fract().smoothstep(0.6, 0.66).oneMinus();
  const northTint = '#82deff',
    southTint = '#ffaf79';
  const rim = band(latitude, 0.017).max(band(latitude.negate(), 0.017).mul(dash));
  material.colorNode = surface
    .mul(rim.mul(0.94).oneMinus())
    .add(color(northTint).mul(band(latitude, 0.007)))
    .add(color(southTint).mul(band(latitude.negate(), 0.007)).mul(dash))
    .add(color(0xe0f2ff).mul(band(0, 0.002)).mul(0.35));
  const sphere = new SphereGeometry(1, 96, 64);
  const earth = new Mesh(sphere, material);
  earth.scale.setScalar(2.85);
  globe.add(earth);
  const rod = new CylinderGeometry(0.026, 0.026, 7, 12);
  const brass = new MeshBasicNodeMaterial({ color: 0xffdd89 });
  globe.add(new Mesh(rod, brass));
  const marker = new SphereGeometry(0.14, 18, 12);
  const badge = new PlaneGeometry(0.84, 0.84);
  const north = portBadge('N', northTint);
  const south = portBadge('S', southTint);
  const upper = new Mesh(badge, north),
    lower = new Mesh(badge, south);
  upper.renderOrder = lower.renderOrder = 1;
  const pole = new Mesh(marker, brass);
  pole.position.y = 3.5;
  globe.add(pole);
  scene.add(upper, lower);
  const towardCamera = new Vector3(),
    x = new Vector3(),
    y = new Vector3(),
    z = new Vector3(),
    basis = new Matrix4();
  function draw(pose: GlobePose) {
    aim(camera, pose);
    // Keep the Sun fixed to the left in the front view. A port is at noon on the sunward meridian.
    y.copy(pose.axis);
    x.set(1, 0, 0).addScaledVector(y, -y.x).normalize();
    z.crossVectors(x, y);
    globe.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
    const lat = (pose.latitude * Math.PI) / 180;
    latitude.value = Math.sin(lat);
    const spin = ((pose.hour - 18) * Math.PI) / 12;
    earth.rotation.y = spin;
    const r = 2.92 * Math.cos(lat);
    upper.position.set(r * Math.sin(spin), 2.92 * latitude.value, r * Math.cos(spin));
    lower.position.copy(upper.position);
    lower.position.y *= -1;
    // Test the anchor, not the flat badge: the globe would cut through letters near the limb.
    towardCamera.set(0, 0, 1).applyQuaternion(camera.quaternion);
    upper.position.applyQuaternion(globe.quaternion);
    lower.position.applyQuaternion(globe.quaternion);
    upper.visible = upper.position.dot(towardCamera) >= -1e-6;
    lower.visible = lower.position.dot(towardCamera) >= -1e-6;
    upper.quaternion.copy(camera.quaternion);
    lower.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
  }
  function dispose() {
    north.map?.dispose();
    south.map?.dispose();
    for (const resource of [sphere, rod, marker, badge, map, material, north, south, brass])
      resource.dispose();
    void renderer.dispose();
  }
  try {
    await renderer.compileAsync(scene, camera);
    return { draw, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
