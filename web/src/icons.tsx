import type { Band } from '@fogahead/shared';
import { CloudFog, CloudOff, Haze, type LucideIcon, OctagonAlert, Sun, TriangleAlert } from 'lucide-react';

/** The icons that BANDS names in the shared package. A test checks that they match. */
export const BAND_ICONS: Record<Band, LucideIcon> = {
  very_dense: OctagonAlert, dense: TriangleAlert, moderate: CloudFog, light: Haze, clear: Sun, no_forecast: CloudOff,
};
