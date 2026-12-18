import { formatDate } from '@fogahead/shared';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, Text } from 'react-native';
import { C, T } from '../theme';

export interface DateFieldProps {
  label: string;
  /** YYYY-MM-DD */
  value: string;
  max: string;
  onChange: (value: string) => void;
}

// The picker works in the phone's own time zone. Noon there is the same calendar day, whatever the zone.
const toDate = (day: string) => new Date(`${day}T12:00:00`);
const toDay = (d: Date) =>
  [String(d.getFullYear()).padStart(4, '0'), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

const box = { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1.5, borderColor: C.soft, borderRadius: 8, backgroundColor: C.paper } as const;

export function DateField({ label, value, max, onChange }: DateFieldProps) {
  const picker = {
    value: toDate(value),
    maximumDate: toDate(max),
    mode: 'date' as const,
    onValueChange: (_: unknown, date: Date) => onChange(toDay(date)),
  };
  if (Platform.OS === 'ios')
    return <DateTimePicker {...picker} display="compact" accentColor={C.sign} accessibilityLabel={label} style={{ alignSelf: 'flex-start' }} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${formatDate(`${value}T12:00:00+05:30`)}`}
      onPress={() => DateTimePickerAndroid.open(picker)}
      style={box}
    >
      <Text style={T.body}>{formatDate(`${value}T12:00:00+05:30`)}</Text>
    </Pressable>
  );
}

/** value is HH:MM. The picker only supplies hours and minutes: what zone they are in is up to the label. */
export function TimeField({ label, value, onChange }: Omit<DateFieldProps, 'max'>) {
  const picker = {
    value: new Date(`2025-01-01T${value}:00`),
    mode: 'time' as const,
    is24Hour: true,
    onValueChange: (_: unknown, date: Date) =>
      onChange([date.getHours(), date.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')),
  };
  if (Platform.OS === 'ios')
    return <DateTimePicker {...picker} locale="en_GB" display="compact" accentColor={C.sign} accessibilityLabel={label} style={{ alignSelf: 'flex-start' }} />;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={() => DateTimePickerAndroid.open(picker)} style={box}>
      <Text style={T.body}>{value}</Text>
    </Pressable>
  );
}
