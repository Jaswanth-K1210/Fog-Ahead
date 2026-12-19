import type { CheckResult } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { check, explain } from '../api';
import Trip from '../app/trip';
import { coldest, duration, EXAMPLE, fogText, placeError, stretches, toRequest, yesterday } from '../trip';

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const renderTrip = () => render(<SafeAreaProvider initialMetrics={METRICS}><Trip /></SafeAreaProvider>);

const mockPush = jest.fn();
let mockParams: Record<string, unknown>;
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, router: { push: (...args: unknown[]) => mockPush(...args) } }));
jest.mock('../api', () => ({ check: jest.fn(), explain: jest.fn() }));
const mockCheck = jest.mocked(check);
const mockExplain = jest.mocked(explain);
const open = async (result: CheckResult, params: Record<string, unknown> = EXAMPLE) => {
  mockParams = params;
  mockCheck.mockResolvedValue(result);
  await renderTrip();
  await screen.findByText(/^Leaving at/);
};
beforeEach(() => {
  mockCheck.mockReset();
  mockPush.mockReset();
  mockExplain.mockReset().mockImplementation(async (_, language) => ({ text: `text ${language}`, language, source: 'template' }));
});

test('the replay shows its label, the best time and what it costs', async () => {
  await open(replayFixture);
  expect(mockCheck).toHaveBeenCalledWith({
    from: 'Greater Noida', to: 'Agra', mode: 'car', replay_date: '2025-12-30', depart: '2025-12-30T06:00:00+05:30', window_hours: 5,
  });
  expect(screen.getByText('Replay of an archived forecast, 30 Dec 2025')).toBeTruthy();
  expect(screen.getByText('You arrive at 12:12, 4 hours later than leaving at 06:00.')).toBeTruthy();
  expect(screen.getByText(/Open-Meteo historical forecast API.*Fetched 19 Dec 2026/)).toBeTruthy();
  expect(screen.getByText(/OpenStreetMap via OSRM/)).toBeTruthy();
  expect(screen.queryByText(/Approximate, not the real road/)).toBeNull();
  expect(screen.queryByText(/safe/i)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Show the 10:00 trip' }));
  expect(screen.getByText('Leaving at 10:00, arriving at 12:12')).toBeTruthy();
  expect(screen.queryByText('Cold while riding')).toBeNull();
});

test('a two-wheeler gets the coldest point, or a plain "no forecast"', async () => {
  const points = replayFixture.points.map((p, i) => ({ ...p, temp_c: 7.6, feels_like_c: i === 2 ? 2.5 : 4 }));
  const options = [{ ...replayFixture.options[0]!, points }, replayFixture.options[8]!];
  await open({ ...replayFixture, mode: 'two_wheeler', options }, { ...EXAMPLE, mode: 'two_wheeler' });
  expect(screen.getByText('Feels like 2.5 °C at the coldest point, 10 km in at 06:11. The air is 7.6 °C.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Leave later' }));
  expect(screen.getByText('No forecast for temperature and wind on this trip.')).toBeTruthy();
});

test('no best time is said plainly', async () => {
  await open({ ...replayFixture, best_leave: null });
  expect(screen.getByText('No best time to show')).toBeTruthy();
});

test('a failed check can be tried again', async () => {
  mockParams = EXAMPLE;
  mockCheck.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(replayFixture);
  await renderTrip();
  await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Leaving at 06:00, arriving at 08:12')).toBeTruthy();
});

test('a broken link asks for the trip again and calls nothing', async () => {
  mockParams = { from: 'Agra', mode: 'car' };
  await renderTrip();
  expect(screen.getByText('The trip is not complete. Enter it again.')).toBeTruthy();
  expect(mockCheck).not.toHaveBeenCalled();
});

test('the explanation switches between English and Hindi and says who wrote it', async () => {
  mockExplain.mockImplementation(async (_, language) => (language === 'en'
    ? { text: 'Fog is expected all the way.', language, source: 'bedrock' }
    : { text: 'पूरे रास्ते कोहरा रहेगा।', language, source: 'template' }));
  await open(replayFixture);
  expect(await screen.findByText('Fog is expected all the way.')).toBeTruthy();
  expect(screen.getByText('Written by AI, from the check for leaving at 06:00.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'हिन्दी' }));
  expect(await screen.findByText('पूरे रास्ते कोहरा रहेगा।')).toBeTruthy();
  expect(screen.getByText('Standard text, from the check for leaving at 06:00.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'English' }));
  expect(screen.getByText('Fog is expected all the way.')).toBeTruthy();
  expect(mockExplain.mock.calls.map(([, language]) => language)).toEqual(['en', 'hi']); // no call twice
});

test('a failed explanation leaves the answer on screen and can be tried again', async () => {
  mockExplain.mockRejectedValueOnce(new Error('x'));
  await open(replayFixture);
  expect(await screen.findByText(/^No explanation\./)).toBeTruthy();
  expect(screen.getByText('Leave at 10:00')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Try the explanation again' }));
  expect(await screen.findByText('text en')).toBeTruthy();
});

test('a checked trip can be saved as a commute', async () => {
  await open(replayFixture);
  await fireEvent.press(screen.getByRole('button', { name: 'Save this commute' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/save', params: { from: 'Greater Noida', to: 'Agra', mode: 'car' } });
});

test('trip rules', () => {
  expect(toRequest({ from: ' Agra ', to: 'Delhi', mode: 'car' })).toEqual({ from: 'Agra', to: 'Delhi', mode: 'car' });
  expect(toRequest({ from: 'Agra', to: 'Delhi', mode: 'bus' })).toBeNull();
  expect(toRequest({ from: 'Agra', to: 'Delhi', mode: 'car', replay: 'x' })).toBeNull();
  expect(placeError('Agra', 'agra ')).toBe('Choose two different places.');
  expect(duration('2025-12-30T06:00:00+05:30', '2025-12-30T07:30:00+05:30')).toBe('1 hour 30 minutes');
  expect(fogText({ fog_km: 10, unknown_km: 5 })).toBe('10 km in dense fog, 5 km with no forecast');
  expect(fogText({ fog_km: 0.4, unknown_km: 0 })).toBe('under 1 km in dense fog');
  expect(yesterday(Date.parse('2026-12-18T19:00:00Z'))).toBe('2026-12-18'); // already the 19th in India
  expect(coldest(replayFixture.points)).toBeNull();
});

test('the dense parts of the strip add up to the fog distance of the API', () => {
  for (const o of replayFixture.options) {
    const km = stretches(o.points)
      .filter((s) => s.band === 'dense' || s.band === 'very_dense')
      .reduce((sum, s) => sum + s.to.km - s.from.km, 0);
    expect(km).toBe(o.fog_km);
  }
});
