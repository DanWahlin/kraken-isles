import { WebGPURenderer } from 'three/webgpu';
import {
  chooseBackend,
  detectWebGL2,
  detectWebGPU,
  isAppleMobile,
  probeBackend,
  queryAfterLoss,
  type Backend,
} from './detect';
import { showFallback } from './fallback';
import {
  detectPlatform,
  friendlyGpuName,
  heuristicTier,
  isPhoneDevice,
  refineWithBenchmark,
} from '../engine/capability';
import {
  benchmarkStorageKey,
  readStartupBenchmark,
  runTitleStartupBenchmark,
  writeStartupBenchmark,
} from '../engine/benchmark';
import { installDebug } from '../engine/debug';
import { prepareAudioContext } from '../audio/early-context';
import { TIER_NAMES, TIER_ORDER } from '../engine/tier-info';
import { browserStorage, isOldScope, renameStorageKeys } from '../game/storage-rename';
import { readOwnPackageUrls } from '../game/own-packages';
import type { Tier } from '../world/contracts';
import { watchTouch } from '../util/touch-mode';
import { watchUpright } from '../util/upright';

const stage = (p: number, msg: string) => window.__load?.(p, msg);
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
/** The longest the title waits for the course catalog and its packages (COURSE-PACKS.md §8). */
const CATALOG_WAIT_MS = 8000;

async function boot(): Promise<void> {
  stage(0.05, 'Charting the isles');
  // Keys with the game's old name (`copilot-isles.*`) move to `kraken-isles.*` before anything reads them.
  renameStorageKeys(browserStorage('local'));
  renameStorageKeys(browserStorage('session'));
  // URL options: ?webgl forces the WebGL2 backend, and ?webgpu asks for WebGPU on an iPhone or iPad;
  // ?hdr enables HDR output on HDR displays (WebGPU); ?tier= overrides the quality tier;
  // ?forceGpu / ?forceSoftware are test overrides.
  const q = new URLSearchParams(location.search);
  if (q.has('package')) {
    stage(0.05, 'Opening the course package');
    try {
      const { openPackage } = await import('../course/published');
      await openPackage(q.get('package')!);
    } catch (error) {
      console.error(error);
      stage(1, 'Cannot open the course package. Check its URL, format and sharing settings.');
      return;
    }
  }
  // The site's catalog adds its packages to the course list (COURSE-PACKS.md §8), read while the
  // graphics card is probed, then the packages this player added by URL. A missing catalog lists
  // only the built-in courses. The whole step has one deadline, so the title never waits longer.
  const catalogDeadline = performance.now() + CATALOG_WAIT_MS;
  const catalog = q.has('package')
    ? Promise.resolve()
    : import('../course/catalog')
        .then(async ({ readCatalog, packageBase }) => {
          const listed = await readCatalog(`${import.meta.env.BASE_URL}catalog.json`, CATALOG_WAIT_MS);
          const own = readOwnPackageUrls(browserStorage('local')).flatMap((url) => {
            try {
              const base = packageBase(url);
              return listed.includes(base) ? [] : [base];
            } catch {
              return [];
            }
          });
          if (!listed.length && !own.length) return;
          const { openListedPackages } = await import('../course/published');
          await openListedPackages(
            listed,
            [...new Set(own)],
            Math.max(0, catalogDeadline - performance.now()),
          );
        })
        .catch((error: unknown) => console.warn('Course catalog not loaded:', error));
  // Always probe WebGPU: even with ?webgl, a device without WebGL2 should still get WebGPU (not the 2D stub).
  const { webgpu, webgl, choice } = await probeBackend(
    async () => {
      const [gpu, gl] = [await detectWebGPU(), detectWebGL2()];
      const options = {
        preferWebGL: q.has('webgl') || (isAppleMobile(navigator) && !q.has('webgpu')),
        force: q.has('forceGpu'),
        forceSoftware: q.has('forceSoftware'),
      };
      return { webgpu: gpu, webgl: gl, choice: chooseBackend(gpu, gl, options) };
    },
    (ms) => {
      stage(0.05, 'Waking the graphics card');
      return new Promise((r) => setTimeout(r, ms));
    },
  );
  if (!choice.backend) return showFallback(choice.reason);
  let backend: Backend = choice.backend;

  const [{ Engine }, { TIERS }, { createPost }, { Input }] = await Promise.all([
    import('../engine/engine'),
    import('../engine/quality'),
    import('../engine/post'),
    import('../engine/input'),
  ]);
  const saved = readQuality();
  const phone = isPhoneDevice(navigator, Math.min(screen.width, screen.height));
  const gpuName = backend === 'webgpu' ? `${webgpu.vendor} ${webgpu.architecture}` : webgl.renderer;
  const heuristic = heuristicTier({
    backend,
    // WebGPU names only the vendor and architecture ("nvidia ampere"); the WebGL renderer string names
    // the model ("RTX 3060", "M3 Max") on Windows, macOS, and Linux alike.
    gpu: backend === 'webgpu' ? `${gpuName} ${webgl.renderer}` : gpuName,
    isPhone: phone,
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    software: (backend === 'webgpu' ? webgpu.kind : webgl.kind) === 'software',
  });
  const benchmarkKey = benchmarkStorageKey(backend, gpuName);
  const cachedBenchmark = readStartupBenchmark(benchmarkKey);
  const autoTier = cachedBenchmark ? refineWithBenchmark(heuristic, cachedBenchmark.gpuMs, phone) : heuristic;
  const urlTier = asTier(q.get('tier'));
  const savedTier = asTier(saved);
  const hasTierOverride = q.has('tier') || savedTier !== null;
  const tier = TIERS[urlTier ?? savedTier ?? autoTier] ?? TIERS.medium;

  const hdr = backend === 'webgpu' && q.has('hdr') && matchMedia('(dynamic-range: high)').matches;
  const canvas = document.getElementById('gl') as HTMLCanvasElement;
  canvas.tabIndex = 0;
  const create = (b: Backend): WebGPURenderer => Engine.createRenderer({ canvas, backend: b, tier, hdr });
  // Consensus E1/E3: if WebGPU device creation fails, retry on the WebGL2 backend, then the 2D stub.
  let renderer = create(backend);
  try {
    await renderer.init();
  } catch (err) {
    if (backend !== 'webgpu' || !(webgl.webgl2 && (webgl.kind === 'hardware' || q.has('forceGpu')))) {
      console.error(err);
      return showFallback(webgl.webgl2 ? 'software' : 'no-webgl2');
    }
    console.warn('WebGPU init failed; retrying on the WebGL2 backend', err);
    void renderer.dispose();
    backend = 'webgl2';
    renderer = create(backend);
    await renderer.init();
  }
  // PLAN §14.2: mobile GPUs can drop the device (memory pressure, backgrounding). The page reloads into
  // the voyage; real recovery (recreate device + re-upload packs) is issues.md #5.
  let keepPlace: (() => void) | null = null;
  renderer.onDeviceLost = (info: unknown) => {
    console.warn('GPU device lost', info);
    void renderer.setAnimationLoop(null);
    try {
      keepPlace?.();
    } catch (error) {
      console.error(error);
    }
    const query = queryAfterLoss(location.search, backend);
    if (query === null) return showFallback('lost');
    const url = new URL(location.href);
    url.search = query;
    location.replace(url);
  };

  const engine = Engine.fromRenderer(renderer, { canvas, backend, tier, hdr });
  stage(0.25, 'Raising the swell');
  const gameModules = Promise.all([
    import('../game/flow'),
    import('../ui/mount'),
    import('../audio'),
    import('../ui/learn/LearnLayer'),
    import('../game/hud.css'),
  ]);
  // While the game's code loads: the first AudioContext starts the browser's audio service, a long
  // block that froze the title on its first click (early-context.ts).
  prepareAudioContext();
  const [{ GameFlow }, { mountUi }, { createAudio }, { mountLearn }] = await gameModules;
  const titlePostOptions = { lean: true, temporal: !q.has('notaa') };
  let post = await createPost(renderer, engine.scene, engine.camera, tier, titlePostOptions);
  if (post) engine.renderFn = post.render;
  let richPostReady = false;
  let postSwaps = 0;
  const upgradePost = async (_cove?: unknown, opts: { warm?: boolean } = {}) => {
    if (richPostReady) return post;
    postSwaps++;
    const rich = await createPost(renderer, engine.scene, engine.camera, tier, { temporal: !q.has('notaa') });
    if (!rich) {
      post?.dispose();
      post = null;
      engine.renderFn = null;
      richPostReady = true;
      return null;
    }
    const previous = post;
    post = rich;
    engine.renderFn = rich.render;
    // The opening warms the world through this post a few objects a frame (warm: false); otherwise
    // one render builds everything now.
    if (opts.warm !== false) {
      await rich.compile();
      engine.renderNow();
    }
    previous?.dispose();
    richPostReady = true;
    return rich;
  };
  // Back at the title after a voyage: the title's lean post again, and the island's freed.
  const restoreTitlePost = async () => {
    if (!richPostReady) return;
    richPostReady = false;
    const swap = ++postSwaps;
    // Nothing's drawn until the title's post is ready: the title, built meanwhile, drew once through
    // the island's post, and on Medium its scene pass (with TRAA's velocity output) built a second set
    // of the title's shaders that stayed for the page (issue 248).
    engine.renderFn = () => {};
    const lean = await createPost(renderer, engine.scene, engine.camera, tier, titlePostOptions);
    // A voyage set sail meanwhile: it has the island's post.
    if (swap !== postSwaps) return lean?.dispose();
    const rich = post;
    post = lean;
    engine.renderFn = lean ? lean.render : null;
    rich?.dispose();
  };
  watchTouch();
  const input = new Input(canvas);
  const audio = createAudio();
  const renderInfo = `${backend === 'webgpu' ? 'WebGPU' : 'WebGL2'} · ${TIER_NAMES[tier.tier]}`;
  await catalog;
  const flow = new GameFlow({
    engine,
    input,
    audio,
    hudParent: document.body,
    renderInfo,
    upgradePost,
    restoreTitlePost,
    graphics: {
      backend,
      platform: detectPlatform(navigator),
      gpu: friendlyGpuName(webgl.renderer, webgpu.vendor),
      tier: tier.tier,
      autoTier,
      urlTier,
      maxRenderScale: engine.maxManualScale(),
    },
  });

  stage(0.55, 'Rigging the brigantine');
  flow.showTitle();
  registerServiceWorker();
  stage(0.75, 'Lighting the lighthouses');
  const titleCompileT0 = performance.now();
  await Promise.all([
    post ? post.compile() : renderer.compileAsync(engine.scene, engine.camera),
    flow.titleReady(),
  ]);
  (window as unknown as { __titleCompileMs?: number }).__titleCompileMs = performance.now() - titleCompileT0;
  engine.renderNow();
  await nextFrame();

  if (!hasTierOverride && !cachedBenchmark && !q.has('skipBenchmark')) {
    stage(0.86, 'Testing the trade winds');
    try {
      const sample = await runTitleStartupBenchmark(engine, {
        backend,
        gpu: gpuName,
        heuristicTier: heuristic,
        isPhone: phone,
      });
      writeStartupBenchmark(benchmarkKey, sample);
      flow.setAutoTier(sample.refinedTier);
      if (sample.refinedTier !== tier.tier) {
        console.info(`Benchmark selected ${sample.refinedTier}; applying on next load.`);
      }
    } catch (err) {
      console.warn('Startup benchmark failed', err);
    }
  }

  mountUi(document.getElementById('ui')!, flow);
  mountLearn(
    document.body,
    flow.learn,
    {
      subscribe: (fn) => flow.subscribe(() => fn()),
      get: () => flow.getState().screen === 'playing',
    },
    {
      subscribe: (fn) => flow.subscribe(() => fn()),
      muted: () => flow.getState().settings.muted,
      volume: () => {
        const { voice, master } = flow.getState().settings;
        return (voice * master) ** 2;
      },
      reduced: () => flow.getState().settings.reducedMotion,
      toggle: () => flow.updateSettings({ muted: !flow.getState().settings.muted }),
    },
    {
      playing: audio.music.songPlaying,
      play: audio.music.playSong,
      silent: () => audio.volumes.muted || audio.volumes.master === 0 || audio.volumes.music === 0,
    },
  );
  watchUpright((upright) => flow.hold(upright));
  engine.start();
  flow.resumeAfterReload();
  for (let i = 0; i < 12; i++) await nextFrame();
  engine.counters.hitches.length = 0;
  engine.counters.stalls.length = 0;
  engine.counters.arm();
  stage(1, 'Ready');

  installDebug(
    engine.counters,
    canvas,
    () => engine.fps,
    () => flow.getState().screen,
    {
      backend,
      reason: backend === choice.backend ? choice.reason : 'webgpu init failed',
      hdr: hdr && backend === 'webgpu',
      features: webgpu.features,
    },
    {
      getCpuMs: () => engine.cpuMs,
      getGpuMs: () => engine.gpuMs,
      getGpuBusyMs: () => engine.gpuBusyMs,
      getGpuRawMs: () => engine.gpuRawMs,
      still: {
        freeze(on, sim) {
          engine.clock.paused = on;
          if (on && sim !== undefined) {
            engine.clock.sim = sim;
            flow.holdTitleStill(sim);
          }
          engine.setRenderScale(on ? 1 : null);
          if (on) engine.stop();
          else engine.start();
        },
        still: () => engine.renderStill(),
        restartJitter: () => post?.restartJitter(),
      },
    },
  );
  keepPlace = () => flow.keepPlace();
  if (import.meta.env.DEV || q.has('debug')) (window as unknown as { __flow: unknown }).__flow = flow;

  const loading = document.getElementById('loading');
  void (window.__loadDone?.() ?? Promise.resolve()).then(() => {
    loading?.classList.add('gone');
    setTimeout(() => loading?.remove(), 1000);
  });
}

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.setTimeout(() => {
    void navigator.serviceWorker.register('./sw.js').catch((err: unknown) => {
      console.warn('Service worker registration failed', err);
    });
    // The old path's (Copilot Isles) service worker stays registered after its sw.js went 404, and
    // offline it can still start the old build. Unregister it (issue 321).
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.filter((r) => isOldScope(r.scope)).map((r) => r.unregister())))
      .catch(() => undefined);
  }, 0);
}

function asTier(s: string | null): Tier | null {
  return TIER_ORDER.includes(s as Tier) ? (s as Tier) : null;
}

function readQuality(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem('kraken-isles.settings.v1') ?? 'null') as {
      quality?: string;
    } | null;
    return s?.quality ?? null;
  } catch {
    return null;
  }
}

boot().catch((err) => {
  console.error(err);
  stage(1, 'Something went wrong while loading. Please reload.');
});
