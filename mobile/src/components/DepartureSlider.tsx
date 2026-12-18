import { formatTime, type Option } from '@fogahead/shared';
import Slider from '@react-native-community/slider';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, T } from '../theme';
import { fogText } from '../trip';

interface Props {
  options: Option[];
  index: number;
  onChange: (index: number) => void;
}

/** Picks one of the departures that the API tried. The buttons move one step, for a thumb or a screen reader. */
export function DepartureSlider({ options, index, onChange }: Props) {
  const option = options[index]!;
  const step = (by: number, label: string, Icon: typeof ChevronLeft) => {
    const disabled = !options[index + by];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => onChange(index + by)}
        style={({ pressed }) => [styles.step, pressed && styles.pressed, disabled && styles.disabled]}
      >
        <Icon size={28} color={C.ink} />
      </Pressable>
    );
  };

  return (
    <View>
      <View style={styles.row}>
        {step(-1, 'Leave earlier', ChevronLeft)}
        <View style={styles.now} accessible accessibilityLiveRegion="polite">
          <Text style={T.time}>Leave at {formatTime(option.depart)}</Text>
          <Text style={[T.body, styles.centre]}>{fogText(option)}</Text>
        </View>
        {step(1, 'Leave later', ChevronRight)}
      </View>
      {options.length > 1 && (
        // The native slider ignores a value of 0, so positions count from 1.
        <Slider
          style={styles.slider}
          testID="departure-slider"
          accessibilityLabel="Departure time"
          minimumValue={1}
          maximumValue={options.length}
          step={1}
          value={index + 1}
          onValueChange={(v) => {
            const next = Math.round(v) - 1;
            if (next !== index) onChange(next);
          }}
          tapToSeek
          minimumTrackTintColor={C.sign}
          maximumTrackTintColor={C.soft}
          thumbTintColor={Platform.OS === 'ios' ? undefined : C.sign}
          // iOS only: on Android the library parses these as numbers and crashes TalkBack on a time.
          {...(Platform.OS === 'ios' && {
            accessibilityUnits: 'in dense fog',
            accessibilityIncrements: ['', ...options.map((o) => `Leave at ${formatTime(o.depart)}, ${Math.round(o.fog_km)} km`)],
          })}
        />
      )}
      <View style={styles.ends}>
        <Text style={T.small}>{formatTime(options[0]!.depart)}</Text>
        <Text style={T.small}>{formatTime(options[options.length - 1]!.depart)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  now: { flex: 1, alignItems: 'center' },
  centre: { textAlign: 'center' },
  step: { width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: C.mist },
  disabled: { opacity: 0.3 },
  slider: { width: '100%', height: 44 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
});
