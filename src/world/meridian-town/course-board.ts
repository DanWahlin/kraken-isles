import type { BufferGeometry, Group } from 'three/webgpu';
import { islandCourseBoard } from '../../learn/course-board';
import { addCourseBoardNotices, addCourseBoardTimber } from '../sites/course-board';
import { SignSet } from '../sites/sign';
import type { MaterialKey, VillageBoxCollider } from '../village/kit';
import { COURSE_BOARDS } from '../islands/course-boards';
import type { MeridianAnchor } from './index';

/**
 * Port Meridian's course notice board (docs/specs/COURSE-BOARDS.md) on the quay, clear of the plaza:
 * its timber merges into the town's chunks, and its lettering is a small sign set of its own (one draw).
 * A step a board, so the town's build keeps breathing.
 */
export function* addMeridianCourseBoard(
  buckets: Record<MaterialKey, BufferGeometry[]>,
  colliders: { boxes: VillageBoxCollider[]; camera?: VillageBoxCollider[] },
  group: Group,
  tower: MeridianAnchor,
): Generator<void, { stampBoard?: (crest: string) => void; dispose(): void }, void> {
  const board = islandCourseBoard('meridian');
  if (!board) return { dispose() {} };
  const pose = COURSE_BOARDS.meridian;
  const parts = addCourseBoardTimber(buckets, pose, board);
  colliders.boxes.push(parts.box);
  colliders.camera?.push(parts.camera);
  // The lettering needs a canvas (none in the town's Node tests).
  if (typeof document === 'undefined') return { dispose() {} };
  const signs = new SignSet('meridian course board');
  const stampBoard = addCourseBoardNotices(signs, pose, board);
  // The plaza side of the clock tower, just below the dial, clear of the stone bands.
  const banner = signs.add([board.title], 4.8, 1.72, { look: 'cloth', pixels: 512 });
  banner.object.position.set(tower.tx!, tower.y + 9.84, tower.tz! + 2.85);
  banner.object.visible = false;
  const mesh = yield* signs.finalizeSteps();
  group.add(mesh);
  return {
    stampBoard(crest) {
      stampBoard(crest);
      if (banner.object.visible) return;
      banner.redraw([board.title], { crest, fill: '#17455b', colors: ['#fff1ca'], size: 0.23 });
      banner.object.visible = true;
      signs.update();
    },
    dispose: () => signs.dispose(),
  };
}
