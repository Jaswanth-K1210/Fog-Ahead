import type { Mode } from '@fogahead/shared';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { DateField } from '../components/DateField';
import { C, T } from '../theme';
import { EXAMPLE, placeError, yesterday, type TripParams } from '../trip';

const show = (params: TripParams) => router.push({ pathname: '/trip', params });

export default function Index() {
  const insets = useSafeAreaInsets();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [mode, setMode] = useState<Mode>('car');
  const [when, setWhen] = useState<'now' | 'replay'>('now');
  const [day, setDay] = useState(EXAMPLE.replay!);
  const [error, setError] = useState<string | null>(null);
  const toInput = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = () => {
    const problem = placeError(from, to);
    setError(problem);
    if (!problem) show({ from: from.trim(), to: to.trim(), mode, ...(when === 'replay' && { replay: day }) });
  };

  const field = { style: [T.body, styles.input], placeholderTextColor: C.soft, maxLength: 100, autoCapitalize: 'words', autoCorrect: false } as const;
  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.intro}>
          <Text style={T.strong}>FogAhead</Text>
          <Text style={T.title} accessibilityRole="header">Know where the fog is before you reach it.</Text>
          <Text style={T.body}>See the fog expected on each part of your route when you get there, and when to leave to meet less of it.</Text>
          <Button quiet label="Saved commutes" onPress={() => router.push('/commutes')} />
        </View>
        <View style={styles.form}>
          <View>
            <Text style={T.strong}>From</Text>
            <TextInput {...field} accessibilityLabel="From" placeholder="Greater Noida" value={from} onChangeText={setFrom}
              returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => toInput.current?.focus()} />
          </View>
          <View>
            <Text style={T.strong}>To</Text>
            <TextInput {...field} ref={toInput} accessibilityLabel="To" placeholder="Agra" value={to} onChangeText={setTo}
              returnKeyType="go" onSubmitEditing={submit} />
          </View>
          <Choice label="Vehicle" value={mode} onChange={setMode}
            options={[{ value: 'car', label: 'Car' }, { value: 'two_wheeler', label: 'Two-wheeler' }]} />
          <Choice label="When" value={when} onChange={setWhen}
            options={[{ value: 'now', label: 'Leaving now' }, { value: 'replay', label: 'Replay a past day' }]} />
          {when === 'replay' && (
            <View style={styles.replay}>
              <Text style={T.body}>Replay of an archived forecast</Text>
              <DateField label="Replay date" value={day} max={yesterday()} onChange={setDay} />
            </View>
          )}
        </View>
      </ScrollView>
      <View style={[styles.dock, { paddingBottom: insets.bottom + 12 }]}>
        {error && <Text style={[T.body, { color: C.error }]} accessibilityRole="alert">{error}</Text>}
        <Button label="Check the fog" onPress={submit} />
        <Button quiet label="Replay 30 Dec 2025, Greater Noida to Agra" onPress={() => show(EXAMPLE)} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // The form sits low, next to the button, where a thumb reaches it.
  page: { flexGrow: 1, justifyContent: 'space-between', gap: 28, paddingHorizontal: 20, paddingBottom: 20 },
  intro: { gap: 8 },
  form: { gap: 16 },
  input: { minHeight: 48, marginTop: 4, paddingHorizontal: 12, borderWidth: 1.5, borderColor: C.soft, borderRadius: 8, backgroundColor: C.paper },
  replay: { gap: 8 },
  dock: { gap: 10, paddingHorizontal: 20, paddingTop: 12, backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line },
});
