import type { Commute } from '@fogahead/shared';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Commutes from '../app/commutes';
import Save from '../app/save';
import { ReminderTap } from '../components/ReminderTap';
import { remind, reminderTime, syncReminders } from '../reminder';

// The real client and key code run. Only the network, the phone's modules and the router are replaced.
const mockNav = { push: jest.fn(), replace: jest.fn() };
let mockParams: Record<string, string>;
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockNav.push(...a), replace: (...a: unknown[]) => mockNav.replace(...a) },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (f: () => void) => jest.requireActual('react').useEffect(f, [f]),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { apiUrl: 'http://api.test' } } } }));
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(171) }));
let mockScheduled: { identifier: string; content: object; trigger: object }[];
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DAILY: 'daily', WEEKLY: 'weekly' },
  AndroidImportance: { HIGH: 4 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: async () => mockScheduled,
  cancelScheduledNotificationAsync: async (id: string) => { mockScheduled = mockScheduled.filter((n) => n.identifier !== id); },
  useLastNotificationResponse: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
}));
const N = jest.mocked(Notifications);

const commute = (over: Partial<Commute> = {}): Commute => ({
  id: 'c_1', from: 'Greater Noida', to: 'Agra', mode: 'car', leave_time: '07:00', days: ['mon', 'tue'], language: 'en',
  created_at: '2026-12-18T20:00:00+05:30',
  telegram: { linked: false, code: 'EXAMPLE', url: 'https://t.me/example_bot?start=EXAMPLE' }, ...over,
});

let server: Commute[];
const mockFetch = jest.fn();
const answer = (status: number, body?: unknown) =>
  ({ ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const calls = (method: string) => mockFetch.mock.calls.filter(([, init]) => init.method === method);

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockScheduled = [];
  server = [];
  globalThis.fetch = mockFetch;
  mockFetch.mockImplementation(async (url: string, { method, body }: { method: string; body?: string }) => {
    if (method === 'GET') return answer(200, { commutes: server });
    if (method === 'DELETE') {
      server = server.filter((c) => !url.endsWith(`/${c.id}`));
      return answer(204);
    }
    server.push(commute(JSON.parse(body!)));
    return answer(201, server[server.length - 1]);
  });
  N.getPermissionsAsync.mockResolvedValue({ granted: true } as never);
  N.requestPermissionsAsync.mockResolvedValue({ granted: false } as never);
  N.scheduleNotificationAsync.mockImplementation(async (n) => {
    mockScheduled.push(n as never);
    return n.identifier!;
  });
});

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const show = (screenNode: React.ReactNode) => render(<SafeAreaProvider initialMetrics={METRICS}>{screenNode}</SafeAreaProvider>);
const openSave = () => {
  mockParams = { from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler' };
  return show(<Save />);
};
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

test('saving a commute sends it with the private key and schedules a reminder 45 minutes before on each day', async () => {
  await openSave();
  for (const day of ['Wednesday', 'Thursday', 'Friday']) await fireEvent.press(screen.getByRole('checkbox', { name: day }));
  await fireEvent.press(screen.getByRole('radio', { name: 'हिन्दी' }));
  await press('Save commute');
  await waitFor(() => expect(mockNav.replace).toHaveBeenCalledWith({ pathname: '/commutes', params: {} }));

  const [url, init] = calls('POST')[0]!;
  expect(url).toBe('http://api.test/commutes');
  expect(JSON.parse(init.body)).toEqual({
    from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler', leave_time: '07:00', days: ['mon', 'tue'], language: 'hi',
  });
  expect(init.headers['x-fogahead-key']).toBe('ab'.repeat(32));
  expect([...mockStore.values()]).toEqual(['ab'.repeat(32)]);

  expect(mockScheduled.map((n) => [n.identifier, n.trigger])).toEqual([
    ['commute:c_1:mon', { type: 'weekly', channelId: 'commute', weekday: 2, hour: 6, minute: 15 }],
    ['commute:c_1:tue', { type: 'weekly', channelId: 'commute', weekday: 3, hour: 6, minute: 15 }],
  ]);
  expect(mockScheduled[0]!.content).toMatchObject({ data: { from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler' } });
});

test('a commute without a day is not sent', async () => {
  await openSave();
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
    await fireEvent.press(screen.getByRole('checkbox', { name: day }));
  await press('Save commute');
  expect(screen.getByText('Choose at least one day.')).toBeTruthy();
  expect(mockFetch).not.toHaveBeenCalled();
});

test('a refused commute shows the reason from the server and schedules nothing', async () => {
  mockFetch.mockResolvedValue(answer(400, { error: { code: 'invalid_request', message: 'You already have 10 commutes.' } }));
  await openSave();
  await press('Save commute');
  expect(await screen.findByText('You already have 10 commutes.')).toBeTruthy();
  expect(mockScheduled).toEqual([]);
  expect(mockNav.replace).not.toHaveBeenCalled();
});

test('without permission the commute is saved and the user is told that there is no reminder', async () => {
  N.getPermissionsAsync.mockResolvedValue({ granted: false } as never);
  await openSave();
  await press('Save commute');
  await waitFor(() => expect(mockNav.replace).toHaveBeenCalledWith({ pathname: '/commutes', params: { reminder: 'failed' } }));
  expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(server).toHaveLength(1);
  expect(mockScheduled).toEqual([]);

  mockParams = { reminder: 'failed' };
  await show(<Commutes />);
  expect(await screen.findByText(/^The commute is saved\. The reminder is not set\./)).toBeTruthy();
  expect(screen.getByRole('switch', { name: /^Reminder for/ }).props.value).toBe(false);
});

test('the list connects Telegram, switches the reminder, opens the trip and deletes', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  server = [commute()];
  await show(<Commutes />);
  expect(await screen.findByText('07:00 Indian time, car')).toBeTruthy();
  expect(screen.getByText('Mon, Tue')).toBeTruthy();
  const name = 'Greater Noida to Agra, 07:00';

  await press(`Connect Telegram for ${name}`);
  expect(openURL).toHaveBeenCalledWith('https://t.me/example_bot?start=EXAMPLE');

  const toggle = () => screen.getByRole('switch', { name: `Reminder for ${name}` });
  await fireEvent(toggle(), 'valueChange', true);
  await waitFor(() => expect(toggle().props.value).toBe(true));
  expect(mockScheduled).toHaveLength(2);
  await fireEvent(toggle(), 'valueChange', false);
  await waitFor(() => expect(toggle().props.value).toBe(false));
  expect(mockScheduled).toEqual([]);

  await press(`Check the fog for ${name}`);
  expect(mockNav.push).toHaveBeenCalledWith({ pathname: '/trip', params: { from: 'Greater Noida', to: 'Agra', mode: 'car' } });

  await remind(commute());
  await press(`Delete ${name}`);
  expect(calls('DELETE')).toHaveLength(0); // asks first
  await press(`Delete ${name}`);
  expect(await screen.findByText(/^No saved commutes\./)).toBeTruthy();
  expect(calls('DELETE')[0]![0]).toBe('http://api.test/commutes/c_1');
  expect(mockScheduled).toEqual([]);
});

test('Telegram is shown as connected, or as not set up, without a button', async () => {
  server = [
    commute({ telegram: { linked: true, code: null, url: null } }),
    commute({ id: 'c_2', telegram: { linked: false, code: 'X', url: null } }),
    commute({ id: 'c_3', telegram: { linked: false, code: 'X', url: 'https://example.com/' } }),
  ];
  await show(<Commutes />);
  expect(await screen.findByText('Telegram is connected. The alert comes in English.')).toBeTruthy();
  expect(screen.getAllByText('Telegram alerts are not set up on this server.')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /^Connect Telegram/ })).toBeNull();
});

test('a tapped reminder opens the trip check once, and a broken one opens nothing', async () => {
  const tap = (data: object) =>
    N.useLastNotificationResponse.mockReturnValue({ notification: { request: { content: { data } } } } as never);
  tap({ from: 'Greater Noida', to: 'Agra', mode: 'car' });
  const { unmount } = await render(<ReminderTap />);
  expect(mockNav.push).toHaveBeenCalledWith({ pathname: '/trip', params: { from: 'Greater Noida', to: 'Agra', mode: 'car' } });
  expect(N.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  await act(async () => unmount());
  mockNav.push.mockClear();
  tap({ from: 'Agra' });
  await render(<ReminderTap />);
  expect(mockNav.push).not.toHaveBeenCalled();
});

test('reminder times', () => {
  expect(reminderTime('mon', '07:00')).toEqual({ weekday: 2, hour: 6, minute: 15 });
  expect(reminderTime('sun', '00:30')).toEqual({ weekday: 7, hour: 23, minute: 45 }); // the evening before
});

test('a commute on every day uses one trigger, and Android gets its channel before the permission question', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  N.getPermissionsAsync.mockResolvedValue({ granted: false } as never);
  N.requestPermissionsAsync.mockResolvedValue({ granted: true } as never);
  expect(await remind(commute({ days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }))).toBe(true);
  expect(mockScheduled.map((n) => n.trigger)).toEqual([{ type: 'daily', channelId: 'commute', hour: 6, minute: 15 }]);
  expect(N.setNotificationChannelAsync.mock.invocationCallOrder[0]!).toBeLessThan(N.requestPermissionsAsync.mock.invocationCallOrder[0]!);
  os.restore();
});

test('a reminder that fails half way leaves no days behind', async () => {
  N.scheduleNotificationAsync
    .mockImplementationOnce(async (n) => { mockScheduled.push(n as never); return ''; })
    .mockRejectedValueOnce(new Error('x'));
  await expect(remind(commute())).rejects.toThrow('x');
  expect(mockScheduled).toEqual([]);
});

test('reminders of commutes that no longer exist are cancelled', async () => {
  await remind(commute());
  await remind(commute({ id: 'c_12' }));
  expect(await syncReminders([commute()])).toEqual(new Set(['c_1']));
  expect(mockScheduled.map((n) => n.identifier)).toEqual(['commute:c_1:mon', 'commute:c_1:tue']);
});
