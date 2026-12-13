import { ArrowDownRight, ArrowUpRight, Minus } from '@/components/icons';
import { cn } from '@/lib/utils';

/**
 * A figure and what it is, drawn as the page kit's stat tile (14px label,
 * a 30px figure in the text face with even widths, a quiet delta). The
 * figure is shown as it is: it never rolls up, since money must never move
 * on screen by itself.
 * @param {{ label: string, value: number|string, format?: (v: any) => string, delta?: number, deltaLabel?: string, polarity?: 'normal'|'invert', spark?: number[], onClick?: () => void }} props
 */
export function KpiCard({ label, value, format = v => Math.round(v).toLocaleString(),
                          delta, deltaLabel, polarity = 'normal', spark, onClick }) {
  const dir = delta == null ? 'flat' : delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const Icon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  return (
    <div className={cn('f-card f-kpi', onClick && 'cursor-pointer')}
         data-polarity={polarity === 'invert' ? 'invert' : undefined}
         onClick={onClick}>
      <div className="f-kpi__k">{label}</div>
      <div className="f-kpi__v">
        {typeof value === 'number' ? format(value) : value}
      </div>
      {delta != null && (
        <div className={`f-kpi__d f-kpi__d--${dir}`}>
          <Icon size={12} strokeWidth={2.4} aria-hidden />
          {deltaLabel ?? `${Math.abs(delta)}%`}
        </div>
      )}
      {spark && <Sparkline data={spark} className="mt-1" />}
    </div>
  );
}

/**
 * A small line of how a figure moved, in the look's colour (data, not
 * decoration). Drawn still.
 * @param {{ data?: number[], height?: number, className?: string }} props
 */
export function Sparkline({ data, height = 28, className = '' }) {
  if (!data?.length) return null;
  const max = Math.max(...data), min = Math.min(...data), span = max - min || 1;
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * 100},${height - ((v - min) / span) * height}`).join(' ');
  return (
    <svg className={className} viewBox={`0 0 100 ${height}`} height={height} preserveAspectRatio="none" aria-hidden>
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
