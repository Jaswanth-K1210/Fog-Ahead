import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import App from './App';

test('shows the replay from the shared package', () => {
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('Greater Noida to Agra');
  expect(html).toContain('Leave at 06:00: 151 km in dense fog');
  expect(html).toContain('Leave at 10:00: 0 km in dense fog');
});
