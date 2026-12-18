export type Band = 'very_dense' | 'dense' | 'moderate' | 'light' | 'clear' | 'no_forecast';

export interface BandInfo {
  label: string;
  colour: string;
  /** Lucide icon name, so that status never depends on colour alone. */
  icon: string;
}

/** A product choice, not an official scale. The API decides the band; clients only show it. */
export const BANDS: Record<Band, BandInfo> = {
  very_dense: { label: 'Very dense fog', colour: '#6d1a36', icon: 'octagon-alert' },
  dense: { label: 'Dense fog', colour: '#b3261e', icon: 'triangle-alert' },
  moderate: { label: 'Moderate fog', colour: '#a85d00', icon: 'cloud-fog' },
  light: { label: 'Light fog', colour: '#746b00', icon: 'haze' },
  clear: { label: 'Clear', colour: '#1f6f54', icon: 'sun' },
  no_forecast: { label: 'No forecast', colour: '#5f6570', icon: 'cloud-off' },
};
