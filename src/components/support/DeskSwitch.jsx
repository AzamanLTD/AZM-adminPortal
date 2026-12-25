/**
 * "I am on" and "I am off", for someone with the support right. New
 * conversations go only to people who are on.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Power } from '@/components/icons';
import { Button, Card, CardBody, Tag } from '@/components/forge';
import { failMessage } from '@/components/system/parts';
import { DESK_KEY, SUPPORT_KEY, ghanaTime, readDesk, readOr, supportApi } from '@/lib/support';

/** What being on or off means now, in words. @param {import('@/lib/support').Agent} agent */
export function sayPresence({ on, byHand, onUntil, nextOnAt, shifts }) {
  if (on) {
    const until = onUntil ? ` until ${ghanaTime(onUntil)}` : '';
    return byHand ? `Switched on by hand${until}.` : `On shift${until}.`;
  }
  const next = nextOnAt ? ` Next on ${ghanaTime(nextOnAt)}.` : '';
  if (byHand) return `Switched off by hand.${next}`;
  if (shifts.length === 0) return 'No shifts are set.';
  return `Not on shift.${next}`;
}

/** @param {{ agent: import('@/lib/support').Agent }} props */
export default function DeskSwitch({ agent }) {
  const qc = useQueryClient();
  const turn = useMutation({
    mutationFn: (/** @type {boolean} */ on) => readOr(supportApi.setOn(on), readDesk, 'an answer'),
    onSuccess: (desk) => {
      qc.setQueryData(DESK_KEY, desk);
      qc.invalidateQueries({ queryKey: SUPPORT_KEY });
    },
    onError: (e) => {
      toast.error(failMessage(e, 'The switch did not change.'));
      qc.invalidateQueries({ queryKey: DESK_KEY });
    },
  });
  return (
    <Card>
      <CardBody className="i-row">
        <div className="i-row__main">
          <span className="i-row__title">{agent.on ? 'You are on' : 'You are off'}</span>
          <span className="i-row__meta">{sayPresence(agent)} {agent.on ? 'New conversations can come to you.' : 'New conversations go to others or wait.'} Times are Ghana time.</span>
        </div>
        <div className="i-row__end">
          <Tag tone={agent.on ? 'ok' : 'neutral'}>{agent.on ? 'On' : 'Off'}</Tag>
          <Button icon={Power} variant={agent.on ? 'secondary' : 'primary'} loading={turn.isPending}
            onClick={() => turn.mutate(!agent.on)}>{agent.on ? 'Go off' : 'Go on'}</Button>
        </div>
      </CardBody>
    </Card>
  );
}
