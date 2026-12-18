import { formatDate, formatTime, type CheckResult } from '@fogahead/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { check } from '../api';
import { Button } from '../components/Button';
import { DepartureSlider } from '../components/DepartureSlider';
import { Explain } from '../components/Explain';
import { RouteStrip } from '../components/RouteStrip';
import { C, T } from '../theme';
import { coldest, duration, errorText, fogText, sameTime, toRequest } from '../trip';

export default function Trip() {
  const { from, to, mode, replay } = useLocalSearchParams();
  const request = useMemo(() => toRequest({ from, to, mode, replay }), [from, to, mode, replay]);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!request) return;
    let current = true;
    setResult(null);
    setError(null);
    check(request).then(
      (r) => current && setResult(r),
      (e) => current && setError(errorText(e)),
    );
    return () => { current = false; };
  }, [request, attempt]);

  const edit = () => (router.canGoBack() ? router.back() : router.replace('/'));
  if (result && request)
    return (
      <Result key={`${attempt}`} result={result}
        onSave={() => router.push({ pathname: '/save', params: { from: request.from, to: request.to, mode: request.mode } })} />
    );
  if (request && !error)
    return (
      <View style={styles.middle} accessibilityLiveRegion="polite">
        <ActivityIndicator size="large" color={C.sign} />
        <Text style={[T.body, styles.centre]}>Checking the forecast along {request.from} to {request.to}</Text>
      </View>
    );
  return (
    <View style={styles.middle}>
      <Text style={T.heading} accessibilityRole="header">No fog check for this trip</Text>
      <Text style={T.body} accessibilityRole="alert">{error ?? 'The trip is not complete. Enter it again.'}</Text>
      {request && <Button label="Try again" onPress={() => setAttempt(attempt + 1)} />}
      <Button quiet={!!request} label="Change trip" onPress={edit} />
    </View>
  );
}

function Result({ result: r, onSave }: { result: CheckResult; onSave: () => void }) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const option = r.options[index]!;
  const made = r.forecast.made_at;
  return (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        <View>
          <Text style={T.heading} accessibilityRole="header">
            {r.route.name}, {r.mode === 'car' ? 'car' : 'two-wheeler'}
          </Text>
          <Text style={T.strong}>
            {r.forecast.replay ? 'Replay of an archived forecast' : 'Live forecast'}, {formatDate(r.depart)}
          </Text>
        </View>
        <BestTime result={r} index={index} onShow={setIndex} />
        <View style={styles.section}>
          <Text style={T.heading} accessibilityRole="header">
            Leaving at {formatTime(option.depart)}, arriving at {formatTime(option.arrive)}
          </Text>
          <RouteStrip points={option.points} />
        </View>
        {r.mode === 'two_wheeler' && <Cold points={option.points} />}
        <Explain result={r} />
        <Button quiet label="Save this commute" onPress={onSave} />
        <View>
          <Text style={T.small}>Forecast: {r.forecast.source}. {made
            ? `Fetched ${formatDate(made)} at ${formatTime(made)}.`
            : 'The time it was made is not known.'}</Text>
          <Text style={T.small}>Route: {r.route.source}.{r.route.approximate && ' Approximate, not the real road.'}</Text>
          <Text style={T.small}>All times are Indian time. Dense fog means visibility under 200 m. A forecast can be wrong: look at the road before you go.</Text>
        </View>
      </ScrollView>
      <View style={[styles.dock, { paddingBottom: insets.bottom + 8 }]}>
        <DepartureSlider options={r.options} index={index} onChange={setIndex} />
      </View>
    </View>
  );
}

/** The answer, set like an expressway sign. */
function BestTime({ result: r, index, onShow }: { result: CheckResult; index: number; onShow: (i: number) => void }) {
  const first = r.options[0]!;
  const best = r.best_leave;
  if (!best)
    return (
      <View style={styles.sign}>
        <Text style={[T.heading, styles.onSign]}>No best time to show</Text>
        <Text style={[T.body, styles.onSign]}>Every departure tried has a part of the route with no forecast.</Text>
      </View>
    );
  const at = r.options.findIndex((o) => sameTime(o.depart, best.depart));
  const gaps = r.options.some((o) => o.unknown_km > 0);
  return (
    <View style={styles.sign}>
      <Text style={[T.title, styles.onSign]}>Leave at {formatTime(best.depart)}</Text>
      <Text style={[T.strong, styles.onSign]}>{fogText({ fog_km: best.fog_km, unknown_km: 0 })}</Text>
      <Text style={[T.body, styles.onSign]}>
        {at === 0
          ? `You arrive at ${formatTime(best.arrive)}. No later time up to ${formatTime(r.options[r.options.length - 1]!.depart)} has less dense fog.`
          : `You arrive at ${formatTime(best.arrive)}, ${duration(first.arrive, best.arrive)} later than leaving at ${formatTime(first.depart)}.`}
        {gaps && ' Times with a missing forecast are left out.'}
      </Text>
      {at >= 0 && at !== index && (
        <Pressable accessibilityRole="button" onPress={() => onShow(at)} style={({ pressed }) => [styles.show, pressed && styles.pressed]}>
          <Text style={[T.strong, { color: C.sign }]}>Show the {formatTime(best.depart)} trip</Text>
        </Pressable>
      )}
    </View>
  );
}

function Cold({ points }: { points: CheckResult['points'] }) {
  const p = coldest(points);
  return (
    <View>
      <Text style={T.heading} accessibilityRole="header">Cold while riding</Text>
      <Text style={T.body}>
        {p
          ? `Feels like ${p.feels_like_c!.toFixed(1)} °C at the coldest point, ${Math.round(p.km)} km in at ${formatTime(p.eta)}.${p.temp_c === null ? '' : ` The air is ${p.temp_c.toFixed(1)} °C.`}`
          : 'No forecast for temperature and wind on this trip.'}
        {p && points.some((q) => q.feels_like_c === null) && ' Some parts of the route have no temperature forecast.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { gap: 20, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28 },
  middle: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  centre: { textAlign: 'center' },
  section: { gap: 14 },
  sign: { backgroundColor: C.sign, borderRadius: 14, padding: 16, gap: 2, borderWidth: 3, borderColor: C.paper, outlineWidth: 3, outlineColor: C.sign, outlineStyle: 'solid', margin: 3 },
  onSign: { color: C.paper },
  show: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', marginTop: 12, paddingHorizontal: 16, borderRadius: 8, backgroundColor: C.paper },
  pressed: { opacity: 0.8 },
  dock: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line },
});
