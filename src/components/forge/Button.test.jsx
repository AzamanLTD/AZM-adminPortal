import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from './Button';

/** The <button> element the forwardRef render returns. */
const el = (props) => /** @type {any} */ (Button).render(props, null);

describe('the button while its action is on its way', () => {
  it('loading wins over disabled={false}: the button is off and a press does nothing', () => {
    const onClick = vi.fn();
    const b = el({ loading: true, disabled: false, onClick, children: 'Approve' });
    expect(b.props.disabled).toBe(true);
    expect(b.props.onClick).toBeUndefined();
    expect(renderToStaticMarkup(<Button loading disabled={false} onClick={onClick}>Approve</Button>)).toMatch(/<button[^>]*disabled=""/);
  });

  it('a switched-off button drops the press too', () => {
    const b = el({ disabled: true, onClick: () => {}, children: 'x' });
    expect(b.props.disabled).toBe(true);
    expect(b.props.onClick).toBeUndefined();
  });

  it('an idle button keeps its handler', () => {
    const onClick = vi.fn();
    const b = el({ onClick, children: 'Go' });
    expect(b.props.disabled).toBe(false);
    b.props.onClick();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
