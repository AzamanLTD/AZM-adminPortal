// Ride payouts: the figures the server sent, and a timing an older server
// does not report is said to be not reported, never shown as a default.
// Drawn on the server (see FeeProfiles.test.jsx); the form's checks are
// tested in lib/rideTimings.test.js.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RideTimings from './RideTimings';

function draw(values) {
  const qc = new QueryClient();
  qc.setQueryData(['admin', 'settings', 'ride-timings'], values);
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter><RideTimings /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('the ride payouts page', () => {
  it('shows both timings as the server holds them', () => {
    const html = draw({ rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60, rideCounterSmsEnabled: false });
    expect(html).toContain('Ride payouts');
    expect(html).toContain('10 min');
    expect(html).toContain('60 min');
    expect(html).not.toContain('Not reported by this server');
  });

  it('a timing the server does not report is said to be not reported', () => {
    const html = draw({ rideArrivalMinMinutes: null, rideSettleDelayMinutes: null });
    expect(html).toContain('Not reported by this server');
    expect(html).not.toContain('10 min');
    expect(html).not.toContain('60 min');
  });

  it('shows the counter SMS switch as the server holds it', () => {
    const off = draw({ rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60, rideCounterSmsEnabled: false });
    expect(off).toContain('Station counter tickets by SMS');
    expect(off).toContain('Switch on');
    expect(off).toContain('No counter ticket is sent by SMS');
    const on = draw({ rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60, rideCounterSmsEnabled: true });
    expect(on).toContain('Switch off');
    expect(on).toContain('Agents can send a counter ticket by SMS');
  });

  it('a counter SMS switch the server does not report is said to be not reported, never off', () => {
    const html = draw({ rideArrivalMinMinutes: 10, rideSettleDelayMinutes: 60, rideCounterSmsEnabled: null });
    expect(html).toContain('AzamanLTD/AZM-backend#479');
    expect(html).not.toContain('Switch on');
    expect(html).not.toContain('Switch off');
  });
});
