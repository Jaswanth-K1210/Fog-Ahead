import { C } from '../theme';
import type { DateFieldProps } from './DateField';

export function DateField({ label, value, max, onChange }: DateFieldProps) {
  return (
    <input
      type="date"
      aria-label={label}
      value={value}
      max={max}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      style={{ font: 'inherit', fontSize: 16, minHeight: 48, padding: '0 12px', border: `1.5px solid ${C.soft}`, borderRadius: 8, boxSizing: 'border-box' }}
    />
  );
}
