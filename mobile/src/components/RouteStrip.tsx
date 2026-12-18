import { BANDS, formatKm, formatTime, type Band, type Point } from '@fogahead/shared';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { C, T } from '../theme';
import { stretches, type Stretch } from '../trip';
import { BandIcon } from './BandIcon';

const HEIGHT = 56;
// Thicker fog stands taller, so the strip can be read without its colours. No forecast is an empty box.
const TALL: Record<Band, number> = { very_dense: 56, dense: 44, moderate: 30, light: 18, clear: 8, no_forecast: 30 };

const where = (s: Stretch) =>
  `${Math.round(s.from.km)} to ${formatKm(s.to.km)}, ${formatTime(s.from.eta)} to ${formatTime(s.to.eta)}`;
const detail = (s: Stretch) =>
  s.band === 'no_forecast' || s.lowest_m === null
    ? 'Fog is possible here. The forecast is missing.'
    : `Lowest visibility ${Math.round(s.lowest_m).toLocaleString('en-IN')} m`;

export function RouteStrip({ points }: { points: Point[] }) {
  const [width, setWidth] = useState(320);
  const parts = stretches(points);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || !parts.length) return <Text style={T.body}>No forecast for this route.</Text>;
  const x = (km: number) => ((km - first.km) / (last.km - first.km || 1)) * width;

  return (
    <View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Fog along the route. ${parts.map((s) => `${BANDS[s.band].label}, ${where(s)}`).join('. ')}.`}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        <Svg width="100%" height={HEIGHT}>
          {parts.map((s) => {
            const empty = s.band === 'no_forecast';
            const inset = empty ? 1 : 0;
            return (
              <Rect
                key={s.from.km}
                testID={`strip-${s.band}`}
                x={x(s.from.km) + inset}
                y={HEIGHT - TALL[s.band] + inset}
                width={Math.max(2, x(s.to.km) - x(s.from.km) - 2 * inset)}
                height={TALL[s.band] - 2 * inset}
                fill={empty ? 'none' : BANDS[s.band].colour}
                stroke={empty ? BANDS.no_forecast.colour : undefined}
                strokeWidth={empty ? 2 : 0}
                strokeDasharray={empty ? '4 4' : undefined}
              />
            );
          })}
        </Svg>
        <View style={styles.ends}>
          <Text style={T.small}>{formatTime(first.eta)}, start</Text>
          <Text style={T.small}>{formatTime(last.eta)}, {formatKm(last.km)}</Text>
        </View>
      </View>
      {parts.map((s) => (
        <View key={s.from.km} style={styles.row} accessible>
          <BandIcon band={s.band} />
          <View style={styles.text}>
            <Text style={[T.strong, { color: BANDS[s.band].colour }]}>{BANDS[s.band].label}</Text>
            <Text style={T.body}>{where(s)}</Text>
            <Text style={T.small}>{detail(s)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  ends: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 12, paddingTop: 6, borderTopWidth: 2, borderTopColor: C.ink },
  row: { flexDirection: 'row', gap: 12, paddingTop: 16 },
  text: { flex: 1 },
});
