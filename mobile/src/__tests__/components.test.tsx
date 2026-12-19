import type { Band, Option, Point } from '@fogahead/shared';
import { replayFixture } from '@fogahead/shared/replay';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform } from 'react-native';
import { DepartureSlider } from '../components/DepartureSlider';
import { RouteStrip } from '../components/RouteStrip';

const at = (time: string) => replayFixture.options.find((o) => o.depart.includes(`T${time}`))!;
const point = (km: number, band: Band, visibility_m: number | null): Point => ({
  km, band, visibility_m, eta: '2025-12-30T06:00:00+05:30', temp_c: null, wind_kmh: null, feels_like_c: null,
});

function Both({ options = replayFixture.options, onChange }: { options?: Option[]; onChange?: (i: number) => void }) {
  const [index, setIndex] = useState(0);
  return (
    <>
      <RouteStrip points={options[index]!.points} />
      <DepartureSlider options={options} index={index} onChange={(i) => { onChange?.(i); setIndex(i); }} />
    </>
  );
}

test('the strip is dense fog all the way at 06:00, in words as well as colour', async () => {
  await render(<RouteStrip points={at('06:00').points} />);
  expect(screen.getAllByTestId(/^strip-/, { includeHiddenElements: true })).toHaveLength(1);
  expect(screen.getByText('Dense fog')).toBeTruthy();
  expect(screen.getByText('0 to 162 km, 06:00 to 08:12')).toBeTruthy();
  expect(screen.getByText('Lowest visibility 60 m')).toBeTruthy();
});

test('the strip has no dense fog at 10:00', async () => {
  await render(<RouteStrip points={at('10:00').points} />);
  expect(screen.queryByText(/ense fog/)).toBeNull();
  expect(screen.getAllByText('Clear').length).toBeGreaterThan(0);
  expect(screen.getByText('Moderate fog')).toBeTruthy();
});

test('missing data is shown as no forecast, never as clear', async () => {
  await render(<RouteStrip points={[point(0, 'clear', 5000), point(5, 'no_forecast', null), point(10, 'clear', 5000)]} />);
  expect(screen.getByText('No forecast')).toBeTruthy();
  expect(screen.queryByText('Clear')).toBeNull();
});

test('a route with no points does not crash', async () => {
  await render(<RouteStrip points={[]} />);
  expect(screen.getByText('No forecast for this route.')).toBeTruthy();
});

test('moving the slider from 06:00 to 10:00 takes the strip from dense fog to none', async () => {
  await render(<Both />);
  expect(screen.getByText('Leave at 06:00')).toBeTruthy();
  expect(screen.getByText('162 km in dense fog')).toBeTruthy();
  const slider = screen.getByTestId('departure-slider');
  await fireEvent(slider, 'valueChange', 7);
  expect(screen.getByText('Leave at 09:00')).toBeTruthy();
  expect(screen.getByText('150 km in dense fog')).toBeTruthy();
  await fireEvent(slider, 'valueChange', 9);
  expect(screen.getByText('Leave at 10:00')).toBeTruthy();
  expect(screen.getByText('0 km in dense fog')).toBeTruthy();
  expect(screen.queryByText('Dense fog')).toBeNull();
});

test('the step buttons move one departure and stop at the ends', async () => {
  const onChange = jest.fn();
  await render(<Both options={[at('09:30'), at('10:00')]} onChange={onChange} />);
  expect(screen.getByRole('button', { name: 'Leave earlier' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Leave later' }));
  expect(onChange).toHaveBeenLastCalledWith(1);
  expect(screen.getByRole('button', { name: 'Leave later' })).toBeDisabled();
});

test('the slider position is never 0, which the native slider ignores', async () => {
  await render(<Both />);
  expect(screen.getByTestId('departure-slider').props.value).toBe(1);
});

test('Android never gets the spoken times that crash the slider under TalkBack', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  await render(<Both />);
  expect(screen.getByTestId('departure-slider').props.accessibilityIncrements).toBeUndefined();
  os.restore();
});
