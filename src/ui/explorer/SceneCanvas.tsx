import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { WebGPURenderer } from 'three/webgpu';

export async function sceneRenderer(canvas: HTMLCanvasElement) {
  const renderer = new WebGPURenderer({
    canvas,
    alpha: true,
    antialias: true,
    reversedDepthBuffer: true,
    forceWebGL: new URLSearchParams(location.search).has('webgl'),
  });
  await renderer.init();
  renderer.setClearColor(0x000000, 0);
  const width = Math.min(1920, Math.max(640, Math.round(canvas.clientWidth * devicePixelRatio)));
  renderer.setSize(width, Math.round((width * 9) / 16), false);
  return renderer;
}

interface Stage<T> {
  draw: (pose: T) => void;
  dispose: () => void;
}

/** Draw only when the model or the view changes, not on every narration tick. */
export function SceneCanvas<T>({
  create,
  pose,
}: {
  create: (canvas: HTMLCanvasElement) => Promise<Stage<T>>;
  pose: T;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, fail] = useState(false);
  const [stage, setStage] = useState<Stage<T>>();
  useEffect(() => {
    let active = true;
    let world: Stage<T> | undefined;
    void create(canvas.current!).then(
      (value) => {
        if (!active) return value.dispose();
        world = value;
        setStage(value);
      },
      (error) => {
        console.error('The 3D table could not start.', error);
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
      world?.dispose();
    };
  }, [create]);
  useLayoutEffect(() => stage?.draw(pose), [stage, pose]);
  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      {!stage && (
        <small className="cx-loading" role="status">
          {failed ? '3D unavailable. Use the diagram.' : 'Preparing the 3D table…'}
        </small>
      )}
    </>
  );
}
