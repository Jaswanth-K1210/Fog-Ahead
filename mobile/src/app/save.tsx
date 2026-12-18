import type { Day, Language } from '@fogahead/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { commuteApi } from '../api';
import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { TimeField } from '../components/DateField';
import { LANGUAGES } from '../components/Explain';
import { REMIND_MIN, remind } from '../reminder';
import { C, T } from '../theme';
import { DAYS, errorText, toRequest } from '../trip';

export default function Save() {
  const insets = useSafeAreaInsets();
  const { from, to, mode } = useLocalSearchParams();
  const trip = toRequest({ from, to, mode });
  const [time, setTime] = useState('07:00');
  const [days, setDays] = useState<Day[]>(['mon', 'tue', 'wed', 'thu', 'fri']);
  const [language, setLanguage] = useState<Language>('en');
  const [reminder, setReminder] = useState(Platform.OS !== 'web');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!trip)
    return (
      <View style={styles.page}>
        <Text style={T.body} accessibilityRole="alert">The trip is not complete. Enter it again.</Text>
        <Button label="Enter a trip" onPress={() => router.replace('/')} />
      </View>
    );

  const save = async () => {
    if (!days.length) return setError('Choose at least one day.');
    setBusy(true);
    setError(null);
    try {
      const commute = await (await commuteApi()).saveCommute({
        from: trip.from, to: trip.to, mode: trip.mode, leave_time: time, days, language,
      });
      // The commute is saved from here on. A reminder that fails must not invite a second save.
      const reminded = !reminder || (await remind(commute).catch(() => false));
      router.replace({ pathname: '/commutes', params: reminded ? {} : { reminder: 'failed' } });
    } catch (e) {
      setError(errorText(e, 'The commute could not be saved. Try again.'));
      setBusy(false);
    }
  };

  return (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        <Text style={T.heading} accessibilityRole="header">
          {trip.from} to {trip.to}, {trip.mode === 'car' ? 'car' : 'two-wheeler'}
        </Text>
        <View style={styles.field}>
          <Text style={T.strong}>Usual leave time, Indian time</Text>
          <TimeField label="Usual leave time" value={time} onChange={setTime} />
        </View>
        <View style={styles.field}>
          <Text style={T.strong}>Days</Text>
          <View style={styles.days}>
            {DAYS.map(({ value, label, short }) => {
              const on = days.includes(value);
              return (
                <Pressable
                  key={value}
                  accessibilityRole="checkbox"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: on }}
                  aria-checked={on}
                  // Kept in week order, whatever the order of the taps.
                  onPress={() => setDays(DAYS.map((d) => d.value).filter((d) => (d === value ? !on : days.includes(d))))}
                  style={[styles.day, on && styles.dayOn]}
                >
                  <Text style={[T.strong, on && { color: C.paper }]}>{short}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.field}>
          <Text style={T.strong}>Language of the Telegram alert</Text>
          <Choice label="Language of the Telegram alert" value={language} onChange={setLanguage} options={LANGUAGES} />
        </View>
        {Platform.OS !== 'web' && (
          <View style={styles.row}>
            <Text style={[T.body, styles.fill]}>Remind me on this phone about {REMIND_MIN} minutes before</Text>
            <Switch accessibilityLabel="Remind me on this phone" value={reminder} onValueChange={setReminder} trackColor={{ true: C.sign }} />
          </View>
        )}
      </ScrollView>
      <View style={[styles.dock, { paddingBottom: insets.bottom + 12 }]}>
        {error && <Text style={[T.body, { color: C.error }]} accessibilityRole="alert">{error}</Text>}
        <Button label={busy ? 'Saving' : 'Save commute'} disabled={busy} onPress={save} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { gap: 22, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28 },
  field: { gap: 6 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  day: { minWidth: 60, minHeight: 48, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.ink, borderRadius: 8, backgroundColor: C.paper },
  dayOn: { backgroundColor: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  dock: { gap: 10, paddingHorizontal: 20, paddingTop: 12, backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line },
});
