import { Pressable, StyleSheet, Text } from 'react-native';
import { C, T } from '../theme';

interface Props {
  label: string;
  /** What a screen reader says, when the label alone is not clear in a list. */
  name?: string;
  onPress: () => void;
  quiet?: boolean;
  disabled?: boolean;
}

export function Button({ label, name, onPress, quiet, disabled }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name ?? label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, quiet ? styles.quiet : styles.main, (pressed || disabled) && styles.pressed]}
    >
      <Text style={[T.strong, styles.text, { color: quiet ? C.sign : C.paper }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 52, borderRadius: 8, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  main: { backgroundColor: C.sign },
  quiet: { borderWidth: 1.5, borderColor: C.sign },
  pressed: { opacity: 0.75 },
  text: { textAlign: 'center' },
});
