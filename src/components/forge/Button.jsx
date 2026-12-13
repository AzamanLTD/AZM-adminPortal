import { forwardRef } from 'react';
import { Loader2 } from '@/components/icons';
import { cn } from '@/lib/utils';

const VARIANT = {
  primary:'f-btn--primary', secondary:'', outline:'', ghost:'f-btn--ghost', danger:'f-btn--danger', destructive:'f-btn--danger',
};
const SIZE = { sm:'f-btn--sm', md:'', lg:'f-btn--lg' };

/**
 * The only button in the product: an ink pill (primary, the one main action
 * of a view), a white pill with a hairline (secondary, every other action),
 * words alone (ghost), or red words in a red hairline (danger; solid inside
 * the dialog that confirms it). Styles in src/styles/forge.css.
 * Deliberately NOT a motion.button: the press is pure CSS, so a table with
 * 400 row-actions costs zero listeners and zero React re-renders.
 *
 * While `loading`, the button is switched off whatever else it was told:
 * `disabled={false}` from a caller never lets a second press through while
 * the first is still on its way.
 * @typedef {import('react').ButtonHTMLAttributes<HTMLButtonElement> & {
 *   variant?: 'primary'|'secondary'|'outline'|'ghost'|'danger'|'destructive',
 *   size?: 'sm'|'md'|'lg',
 *   icon?: import('@/components/icons').AppIcon,
 *   iconRight?: import('@/components/icons').AppIcon,
 *   loading?: boolean,
 *   block?: boolean,
 * }} ButtonProps
 */
/** @type {import('react').ForwardRefRenderFunction<HTMLButtonElement, ButtonProps>} */
function ButtonImpl({
  variant='secondary', size='md', icon:Icon, iconRight:IconRight,
  loading=false, block=false, className, children, disabled, onClick, ...props
}, ref) {
  const iconOnly = !children && (Icon || IconRight);
  const off = Boolean(loading || disabled);
  const px = size === 'sm' ? 14 : 16;
  return (
    <button
      ref={ref}
      {...props}
      className={cn('f-btn', VARIANT[variant], SIZE[size],
        iconOnly && 'f-btn--icon', block && 'f-btn--block', className)}
      aria-busy={loading || undefined}
      disabled={off}
      // A press that reaches a switched-off button (a stale render) does nothing.
      onClick={off ? undefined : onClick}
    >
      {loading
        ? <Loader2 size={px} strokeWidth={1.75} className="shrink-0 animate-spin" aria-hidden />
        : Icon && <Icon size={px} strokeWidth={1.75} className="shrink-0" aria-hidden />}
      {children}
      {IconRight && !loading && <IconRight size={px} strokeWidth={1.75} className="shrink-0" aria-hidden />}
    </button>
  );
}
/** @type {import('react').ForwardRefExoticComponent<ButtonProps & import('react').RefAttributes<HTMLButtonElement>>} */
export const Button = forwardRef(ButtonImpl);
