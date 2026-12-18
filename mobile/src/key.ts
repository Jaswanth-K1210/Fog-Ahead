import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const NAME = 'fogahead.commute-key';

// The browser has no secure store. The web build is only a preview of the app.
const store = Platform.OS === 'web'
  ? { get: async () => localStorage.getItem(NAME), set: async (v: string) => localStorage.setItem(NAME, v) }
  : { get: () => SecureStore.getItemAsync(NAME), set: (v: string) => SecureStore.setItemAsync(NAME, v) };

async function load() {
  const saved = await store.get();
  if (saved) return saved;
  const key = Array.from(getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  await store.set(key); // before its first use, or a commute could be saved under a key that is then lost
  return key;
}

let key: Promise<string> | undefined;

/** The only way to reach this phone's commutes (CONTRACT.md). Made once. Never log it or put it in a URL. */
export function commuteKey() {
  // Shared, so that two calls at the first start cannot make two keys.
  key ??= load().catch((e) => {
    key = undefined;
    throw e;
  });
  return key;
}
