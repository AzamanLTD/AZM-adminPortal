/** Add one weekly shift for one person, in Ghana time. */
import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input } from '@/components/forge';
import { Failed } from '@/components/kit';
import { failMessage } from '@/components/system/parts';
import { DAYS, WEEK, minutesOf, sayShift } from '@/lib/support';

/**
 * @param {{ name: string, pending: boolean, error: unknown, onAdd: (shift: import('@/lib/support').ShiftTimes) => void, onClose: () => void }} props
 */
export default function ShiftForm({ name, pending, error, onAdd, onClose }) {
  const [day, setDay] = useState(1);
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('17:00');
  const startMinute = minutesOf(from);
  const endMinute = minutesOf(to);
  const shift = startMinute !== null && endMinute !== null && startMinute !== endMinute ? { day, startMinute, endMinute } : null;

  return (
    <Dialog open onOpenChange={(/** @type {boolean} */ o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add a shift for {name}</DialogTitle>
          <DialogDescription>It repeats every week, in Ghana time. An end before the start is the next morning.</DialogDescription>
        </DialogHeader>
        <form className="i-stack" onSubmit={(e) => { e.preventDefault(); if (shift && !pending) onAdd(shift); }}>
          <Field label="Day">
            {({ id }) => (
              <select id={id} className="f-input" value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {WEEK.map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}
              </select>
            )}
          </Field>
          <Field label="From">{({ id }) => <Input id={id} type="time" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{({ id }) => <Input id={id} type="time" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          <p className="i-small" role="status">{shift ? sayShift(shift) : 'Choose two different times.'}</p>
          {Boolean(error) && <Failed inline title={failMessage(error, 'The shift was not added.')} />}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!shift} loading={pending}>Add the shift</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
