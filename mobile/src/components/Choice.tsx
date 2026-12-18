import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';

interface Props<V extends string> {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
}

export function Choice<V extends string>({ label, value, options, onChange }: Props<V>) {
  return (
    <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            onPress={() => onChange(o.value)}
            style={[styles.item, on && styles.on]}
          >
            <Text style={[T.strong, styles.text, on && styles.textOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', borderWidth: 1.5, borderColor: C.ink, borderRadius: 8, overflow: 'hidden' },
  item: { flex: 1, minHeight: 48, paddingHorizontal: 8, paddingVertical: 10, justifyContent: 'center', backgroundColor: C.paper },
  on: { backgroundColor: C.ink },
  text: { textAlign: 'center' },
  textOn: { color: C.paper },
});
