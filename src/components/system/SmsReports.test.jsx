import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Report } from './SmsReports';

it.each([null, 0, 1])('keeps provider delivery distinct from a successful query (%s)', delivered => {
  const view = renderToStaticMarkup(<Report result={{supportRef:'abc', sent:1, delivered,status:1}} />);
  expect(view).toContain(delivered === 1 ? 'Delivery reported' : 'Delivery unconfirmed');
  expect(view).toContain('Delivered ' + (delivered ?? 'Unknown'));
});
