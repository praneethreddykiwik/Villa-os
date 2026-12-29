/**
 * The 360 rooms of the Serenity villa, and how they connect.
 *
 * Every entry here must exist in public/showcase/panoramas/manifest.json;
 * tests/panorama.test.ts enforces that, so a room can never be offered without
 * its picture.
 *
 * The pictures are 3D RENDERINGS made by scripts/rooms3d. Which room opens onto
 * which follows the published floor plan; sizes, finishes and furniture are
 * indicative, and RENDERED_NOTE says so wherever they are shown.
 */

import { normalizeYaw, type PanoHotspot } from './panorama';

export const RENDERED_NOTE =
  '3D rendering, not a photograph. The arrangement of rooms follows the floor plan; sizes, finishes and furniture are indicative.';

/** Where the front door leads. Only a view that has an outside offers it. */
export const OUTSIDE = 'outside';

/** Pins sit a touch below the horizon, where a doorway actually is. */
const PIN_PITCH = -0.09;

export type PanoScene = {
  id: string;
  /** Tab label. */
  title: string;
  /** Public path to the equirectangular source. */
  image: string;
  /**
   * Caption line: the room as the plan names it, and the floor it sits on.
   */
  plan: string;
  /** Where the viewer opens. */
  initialYaw: number;
  hotspots: PanoHotspot[];
};

/** A named tour: the set of rooms shown together for one unit or villa type. */
export type PanoTour = {
  id: string;
  label: string;
  /** Short line naming the source drawing. */
  source: string;
  scenes: PanoScene[];
};

/** `ways` are [room, label, yaw]; the yaws are measured in the model by render.py. */
function scene(id: string, title: string, plan: string, initialYaw: number, ways: Array<[string, string, number]>): PanoScene {
  return {
    id, title, plan, initialYaw, image: `/showcase/panoramas/${id}.webp`,
    hotspots: ways.map(([to, label, yaw]) => ({ id: `${id}-to-${to}`, yaw: normalizeYaw(yaw), pitch: PIN_PITCH, label, targetSceneId: to })),
  };
}

export const PANO_TOURS: readonly PanoTour[] = [
  {
    id: 'serenity-267-east',
    label: '267 sq yds east facing villa',
    source: "267 sq yds east facing triplex, total 3,715 Sft (G+2)",
    scenes: [
      scene('ser-267e-living', 'Living', 'Living, ground floor, double height', 1.15, [
        ['ser-267e-dining', 'Dining', -2.266], ['ser-267e-master', 'Upstairs', -0.691], [OUTSIDE, 'Front door', 2.657],
      ]),
      scene('ser-267e-dining', 'Dining', 'Dining, ground floor', -1.45, [
        ['ser-267e-living', 'Living', 1.221], ['ser-267e-kitchen', 'Kitchen', -2.795],
      ]),
      scene('ser-267e-kitchen', 'Kitchen', 'Kitchen, ground floor', -2.1, [
        ['ser-267e-dining', 'Dining', 0],
      ]),
      scene('ser-267e-master', 'Master bedroom', 'Bedroom-2, first floor', 0.35, [
        ['ser-267e-living', 'Downstairs', -1.762], ['ser-267e-terrace', 'Up to the terrace', -1.45],
      ]),
      scene('ser-267e-terrace', 'Terrace', 'Terrace, second floor', -0.1, [
        ['ser-267e-master', 'Back inside', 3.091],
      ]),
    ],
  },
];

export function panoTour(id: string): PanoTour | undefined {
  return PANO_TOURS.find((t) => t.id === id);
}

/** Every scene across every tour, id -> scene. */
export function allPanoScenes(): Map<string, PanoScene> {
  const m = new Map<string, PanoScene>();
  for (const t of PANO_TOURS) for (const s of t.scenes) m.set(s.id, s);
  return m;
}

/**
 * Which Serenity villa type maps to a generated tour.
 *
 * The 267 sq yds east facing type is by far the most common on the master plan
 * (25 plots), so it is the one that was built first. Plots of any other size
 * get no tour until those types are generated too.
 */
export function serenityTourForPlot(plotSqYds: number, facing?: string): PanoTour | undefined {
  if (plotSqYds !== 267) return undefined;
  if (facing && facing.toLowerCase() !== 'east') return undefined;
  return panoTour('serenity-267-east');
}
