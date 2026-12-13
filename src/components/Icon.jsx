import { forwardRef } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';

/**
 * The one way an icon is drawn in the admin portal. It wraps Hugeicons so the
 * defaults are decided here and nowhere else:
 *  - size 24 and stroke 1.5, the Hugeicons drawing grid; pages pass `size`
 *    (and, where a heavier line is wanted, `strokeWidth`) as they always did;
 *  - colour follows the surrounding text (currentColor) unless `color` is set;
 *  - an icon that sits beside words is decoration, so it is hidden from screen
 *    readers; an icon that stands alone is given a `label`, which becomes its
 *    accessible name (role "img"). Put the label on the icon only when there is
 *    no visible text and no aria-label on the button around it.
 *
 * Most pages import a ready-made component from '@/components/icons' (for
 * example `<Wallet size={16} />`). Use <Icon icon={...} /> directly when the
 * drawing is chosen at run time.
 *
 * @typedef {Omit<import('@hugeicons/react').HugeiconsProps, 'icon' | 'altIcon' | 'showAlt'> & {
 *   icon: import('@hugeicons/react').IconSvgElement,
 *   label?: string,
 * }} IconProps
 */

export const ICON_SIZE = 24;
export const ICON_STROKE = 1.5;

/** @type {import('react').ForwardRefExoticComponent<IconProps & import('react').RefAttributes<SVGSVGElement>>} */
export const Icon = forwardRef(function Icon(
  { icon, size = ICON_SIZE, strokeWidth = ICON_STROKE, label, ...rest },
  ref,
) {
  const name = label || rest['aria-label'];
  const a11y = name
    ? { role: 'img', 'aria-label': name }
    : { 'aria-hidden': rest['aria-hidden'] ?? true, focusable: /** @type {const} */ ('false') };
  return <HugeiconsIcon ref={ref} icon={icon} size={size} strokeWidth={strokeWidth} {...rest} {...a11y} />;
});
