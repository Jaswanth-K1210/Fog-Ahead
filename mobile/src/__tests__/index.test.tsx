import { replayFixture } from '@fogahead/shared/replay';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { check } from '../api';
import Index from '../app/index';
import { EXAMPLE, toRequest } from '../trip';

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const mockPush = jest.fn();

jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) } }));

beforeEach(() => mockPush.mockReset());

test('the home screen validates places and starts a trip check or the 30 Dec replay', async () => {
  await render(<SafeAreaProvider initialMetrics={METRICS}><Index /></SafeAreaProvider>);

  await fireEvent.press(screen.getByRole('button', { name: 'Check the fog' }));
  expect(screen.getByText('Enter the place you start from.')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByLabelText('From'), 'Greater Noida');
  await fireEvent.changeText(screen.getByLabelText('To'), 'Agra');
  await fireEvent.press(screen.getByRole('radio', { name: 'Two-wheeler' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Replay a past day' }));
  expect(screen.getByText('Replay of an archived forecast')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Check the fog' }));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: '/trip',
    params: { from: 'Greater Noida', to: 'Agra', mode: 'two_wheeler', replay: '2025-12-30' },
  });

  await fireEvent.press(screen.getByRole('button', { name: 'Replay 30 Dec 2025, Greater Noida to Agra' }));
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/trip', params: EXAMPLE });
  expect(router).toBeTruthy();
});

test('without an apiUrl configured, only the stored 30 Dec 2025 example succeeds', async () => {
  await expect(check(toRequest(EXAMPLE)!)).resolves.toEqual(replayFixture);
  await expect(check({ from: 'Delhi', to: 'Agra', mode: 'car' })).rejects.toMatchObject({ code: 'no_server' });
});
