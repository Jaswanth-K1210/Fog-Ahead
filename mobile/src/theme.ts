import { StyleSheet } from 'react-native';

export const C = {
  mist: '#e9eef0',
  paper: '#ffffff',
  ink: '#14232b',
  soft: '#4a5a63',
  line: '#b4c0c6',
  sign: '#0b4f8a', // the blue of Indian expressway signs
  error: '#b3261e',
};

// The system typeface: it has Devanagari on both platforms and follows the user's text size.
export const T = StyleSheet.create({
  title: { fontSize: 30, lineHeight: 36, fontWeight: '700', color: C.ink },
  heading: { fontSize: 19, lineHeight: 25, fontWeight: '600', color: C.ink },
  body: { fontSize: 16, lineHeight: 23, color: C.ink },
  strong: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: C.ink },
  small: { fontSize: 14, lineHeight: 20, color: C.soft },
  time: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
});
