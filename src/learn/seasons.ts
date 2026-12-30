import type { NarratedStep } from './explorer';
import { clamp } from '../util/math';

export interface SeasonPosition {
  phase: number;
  tilt: number;
}
export interface SeasonStep extends NarratedStep, SeasonPosition {
  focus: 'axis' | 'spin' | 'orbit' | 'sunlight';
}
export interface SeasonCheck extends SeasonPosition {
  target: 'daylight' | 'noon';
  prompt: string;
  hint: string;
  explain: string;
}
export interface SeasonsExplorer {
  model: 'seasons';
  title: string;
  latitude: number;
  steps: SeasonStep[];
  checks: SeasonCheck[];
}

const rad = Math.PI / 180;
export const quarters = ['March', 'June', 'September', 'December'] as const;

/** Ideal circular orbit, measured from the March equinox. No refraction or twilight. */
export function seasons({ phase, tilt }: SeasonPosition, latitude: number) {
  const longitude = phase * rad;
  const inclination = tilt * rad;
  // In the close-up the Sun stays on the left. The orbit inset uses a fixed reference frame.
  const axis = {
    x: -Math.sin(inclination) * Math.sin(longitude),
    y: Math.cos(inclination),
    z: Math.sin(inclination) * Math.cos(longitude),
  };
  const declination = Math.asin(-axis.x);
  function port(degrees: number) {
    const lat = degrees * rad;
    const sunset = Math.acos(clamp(-Math.tan(lat) * Math.tan(declination), -1, 1));
    return { hours: (24 * sunset) / Math.PI, noon: 90 - Math.abs(lat - declination) / rad };
  }
  return { axis, north: port(latitude), south: port(-latitude) };
}

export function prediction(check: SeasonCheck, latitude: number) {
  const { north, south } = seasons(check, latitude);
  const key = check.target === 'daylight' ? 'hours' : 'noon';
  const difference = north[key] - south[key];
  return Math.abs(difference) < 1e-8 ? 'equal' : difference > 0 ? 'north' : 'south';
}
