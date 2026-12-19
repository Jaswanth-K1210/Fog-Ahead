const preset = require('jest-expo/jest-preset');

// Reminder times depend on the phone's time zone, so the tests fix one.
process.env.TZ = 'Asia/Kolkata';

const transform = { ...preset.transform };
transform['\\.m?[jt]sx?$'] = transform['\\.[jt]sx?$'];
delete transform['\\.[jt]sx?$'];

module.exports = {
  ...preset,
  // The first test of a file also loads the app's modules, which took over 5 s on a Windows laptop.
  testTimeout: 30000,
  // Watchman on this host fails on a missing Homebrew dylib; Jest's node crawler works reliably.
  watchman: false,
  transform,
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|lucide-react-native|@fogahead))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
};
