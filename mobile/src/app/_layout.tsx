import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { ReminderTap } from '../components/ReminderTap';
import { C } from '../theme';

export default function Layout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.mist },
          headerTintColor: C.ink,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: C.mist },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'FogAhead', headerShown: false }} />
        <Stack.Screen name="trip" options={{ title: 'Fog on your route', headerBackTitle: 'Trip' }} />
        <Stack.Screen name="save" options={{ title: 'Save this commute', headerBackTitle: 'Back' }} />
        <Stack.Screen name="commutes" options={{ title: 'Saved commutes', headerBackTitle: 'Back' }} />
      </Stack>
      {Platform.OS !== 'web' && <ReminderTap />}
    </>
  );
}
