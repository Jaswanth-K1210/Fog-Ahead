import { BANDS, type Band } from '@fogahead/shared';
import CloudFog from 'lucide-react-native/icons/cloud-fog';
import CloudOff from 'lucide-react-native/icons/cloud-off';
import Haze from 'lucide-react-native/icons/haze';
import OctagonAlert from 'lucide-react-native/icons/octagon-alert';
import Sun from 'lucide-react-native/icons/sun';
import TriangleAlert from 'lucide-react-native/icons/triangle-alert';

// The icons that BANDS names, imported one by one so that the bundle does not carry all of Lucide.
const ICONS = {
  very_dense: OctagonAlert, dense: TriangleAlert, moderate: CloudFog, light: Haze, clear: Sun, no_forecast: CloudOff,
};

export function BandIcon({ band }: { band: Band }) {
  const Icon = ICONS[band];
  return <Icon size={24} color={BANDS[band].colour} />;
}
