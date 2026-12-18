import type { Commute } from '@fogahead/shared';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { commuteApi } from '../api';
import { Button } from '../components/Button';
import { forget, remind, REMIND_MIN, syncReminders } from '../reminder';
import { C, T } from '../theme';
import { daysText, errorText } from '../trip';

const NO_REMINDER = 'The reminder is not set. Allow notifications for this app in the settings of the phone, then switch the reminder on.';

export default function Commutes() {
  const { reminder } = useLocalSearchParams();
  const [commutes, setCommutes] = useState<Commute[] | null>(null);
  const [reminded, setReminded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(reminder === 'failed' ? `The commute is saved. ${NO_REMINDER}` : null);

  const load = useCallback(async () => {
    try {
      const list = await (await commuteApi()).listCommutes();
      setCommutes(list);
      setError(null);
      setReminded(await syncReminders(list));
    } catch (e) {
      setError(errorText(e, 'The saved commutes could not be read. Try again.'));
    }
  }, []);
  useFocusEffect(useCallback(() => void load(), [load]));
  // Coming back from Telegram or the settings: the link or the permission may have changed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void load(); });
    return () => sub.remove();
  }, [load]);

  /** Runs one change, says what went wrong, and shows how things are afterwards. */
  const change = async (work: () => Promise<string | void>, failed: string) => {
    setNotice(null);
    try {
      const said = await work();
      if (said) setNotice(said);
    } catch (e) {
      setNotice(errorText(e, failed));
    }
    await load();
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {notice && (
        <View style={styles.field}>
          <Text style={[T.body, { color: C.error }]} accessibilityRole="alert">{notice}</Text>
          {notice.includes(NO_REMINDER) && <Button quiet label="Open settings" onPress={() => void Linking.openSettings()} />}
        </View>
      )}
      {error && (
        <View style={styles.field}>
          <Text style={T.body} accessibilityRole="alert">{error}</Text>
          <Button quiet label="Try again" onPress={load} />
        </View>
      )}
      {!commutes && !error && <ActivityIndicator size="large" color={C.sign} accessibilityLabel="Reading your saved commutes" />}
      {commutes?.length === 0 && (
        <View style={styles.field}>
          <Text style={T.body}>No saved commutes. Check a trip, then choose "Save this commute" under the result.</Text>
          <Button label="Check a trip" onPress={() => router.replace('/')} />
        </View>
      )}
      {commutes?.map((c) => (
        <Card
          key={c.id}
          commute={c}
          reminded={reminded.has(c.id)}
          onRemind={(on) => change(async () => {
            if (!on) return forget(c.id);
            if (!(await remind(c))) return NO_REMINDER;
          }, 'The reminder could not be changed. Try again.')}
          onTelegram={(url) => change(async () => { await Linking.openURL(url); }, 'Telegram could not be opened on this phone.')}
          onDelete={() => change(async () => {
            await (await commuteApi()).deleteCommute(c.id);
            await forget(c.id);
          }, 'The commute could not be deleted. Try again.')}
        />
      ))}
    </ScrollView>
  );
}

interface CardProps {
  commute: Commute;
  reminded: boolean;
  onRemind: (on: boolean) => void;
  onTelegram: (url: string) => void;
  onDelete: () => Promise<void>;
}

function Card({ commute: c, reminded, onRemind, onTelegram, onDelete }: CardProps) {
  const [asking, setAsking] = useState(false);
  const name = `${c.from} to ${c.to}, ${c.leave_time}`;
  const { linked, url } = c.telegram;
  return (
    <View style={styles.card}>
      <View>
        <Text style={T.heading} accessibilityRole="header">{c.from} to {c.to}</Text>
        <Text style={T.body}>{c.leave_time} Indian time, {c.mode === 'car' ? 'car' : 'two-wheeler'}</Text>
        <Text style={T.body}>{daysText(c.days)}</Text>
      </View>
      {Platform.OS !== 'web' && (
        <View style={styles.row}>
          <Text style={[T.body, styles.fill]}>Remind me on this phone about {REMIND_MIN} minutes before</Text>
          <Switch accessibilityLabel={`Reminder for ${name}`} value={reminded} onValueChange={onRemind} trackColor={{ true: C.sign }} />
        </View>
      )}
      {linked ? (
        <Text style={T.body}>Telegram is connected. The alert comes in {c.language === 'hi' ? 'Hindi' : 'English'}.</Text>
      ) : url?.startsWith('https://t.me/') ? (
        <Button quiet label="Connect Telegram" name={`Connect Telegram for ${name}`} onPress={() => onTelegram(url)} />
      ) : (
        <Text style={T.small}>Telegram alerts are not set up on this server.</Text>
      )}
      <Button label="Check the fog" name={`Check the fog for ${name}`}
        onPress={() => router.push({ pathname: '/trip', params: { from: c.from, to: c.to, mode: c.mode } })} />
      {asking ? (
        <View style={styles.field}>
          <Text style={T.strong} accessibilityRole="alert">Delete this commute and its reminder?</Text>
          <Button label="Delete" name={`Delete ${name}`} onPress={() => { setAsking(false); void onDelete(); }} />
          <Button quiet label="Keep" name={`Keep ${name}`} onPress={() => setAsking(false)} />
        </View>
      ) : (
        <Button quiet label="Delete" name={`Delete ${name}`} onPress={() => setAsking(true)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { gap: 16, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 },
  field: { gap: 10 },
  card: { gap: 12, padding: 16, borderRadius: 14, backgroundColor: C.paper, borderWidth: 1, borderColor: C.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
});
