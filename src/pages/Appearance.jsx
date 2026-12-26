/**
 * Appearance: how the admin portal looks on this device.
 *
 * The look (a colour and a paper) and your comfort (light or dark, how much
 * moves, whether the side bar shows page names) are both kept on this
 * device. Every change shows at once, on the real portal around this page.
 *
 * A colour is never accepted blind: what is written on it is chosen for
 * contrast (src/lib/look/color.js), and this page shows the result. Paid,
 * waiting and failed keep their own colours whatever is chosen.
 */
import { useEffect, useState } from 'react';
import { Check, Info, RotateCcw } from '@/components/icons';

import { useTheme } from '@/lib/theme';
import { cleanHex } from '@/lib/look/color';
import {
  MODES, MOTIONS, PAPERS, PRESETS, TABS_AT, deriveLook, presetLook,
} from '@/lib/look/looks';
import { Button } from '@/components/forge';
import { PageHead } from '@/components/kit';

const SWATCHES = [
  '#6c4fd1', '#4b3fd6', '#1f5fd0', '#0f9b8e', '#1e8a5b', '#e0a100',
  '#d9622b', '#c8245c', '#b3261e', '#8a4b2a', '#3d4a5c', '#1a1815',
];

const PAPER_CHIP = {
  warm: 'oklch(0.951 0.012 75)', cool: 'oklch(0.951 0.012 250)', stone: 'oklch(0.951 0 0)', tinted: 'var(--accent-soft)',
};
const SIDENAV = { open: 'Shown', collapsed: 'Icons only' };

/** A small picture of the frame in a look: header, a sheet, the bottom bar. */
function Mini({ look, dark }) {
  const d = deriveLook(look, dark);
  return (
    <span className="az-mini" style={d.vars}>
      <span className="az-mini__head"><i className="az-mini__mark" /><i className="az-mini__nav" /></span>
      <span className="az-mini__sheet">
        <span className="az-mini__hero" />
        <span className="az-mini__rows"><span /><span /><span /></span>
        <span className="az-mini__line" />
      </span>
      <i className="az-mini__bar" />
    </span>
  );
}

function Choice({ label, options, value, onPick, chip = undefined }) {
  return (
    <div className="az-look__part">
      <h2>{label}</h2>
      <div className="az-opts" role="group" aria-label={label}>
        {Object.entries(options).map(([id, option]) => (
          <button
            key={id}
            type="button"
            className="az-opt"
            data-on={value === id || undefined}
            aria-pressed={value === id}
            onClick={() => onPick(id)}
          >
            {chip && <span className="az-opt__chip" style={chip(id)} />}
            {typeof option === 'string' ? option : option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Appearance() {
  const {
    theme, look, setLook, resetLook, tryLook, isOwnLook, report, comfort, setComfort,
  } = useTheme();
  const dark = theme === 'dark';
  // A look being tried under the mouse is put away when the page goes.
  useEffect(() => () => tryLook(null), [tryLook]);
  const [typed, setTyped] = useState('');

  const pickColour = (hex) => { const clean = cleanHex(hex); if (clean) { setTyped(''); setLook({ accent: clean }); } };

  return (
    <div className="az-look" data-testid="appearance">
      <PageHead
        title="Appearance"
        lede="How the admin portal looks on this device. Every change shows straight away, here and on every page."
      />

      <section className="az-look__part" aria-label="Ready-made looks">
        <h2>Start from a look</h2>
        <p>Each is a colour and a paper. Rest the mouse on one to try it; press to keep it.</p>
        <div className="az-looks" onPointerLeave={() => tryLook(null)}>
          {PRESETS.map((preset) => {
            const on = look.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className="az-look-card"
                data-on={on || undefined}
                aria-pressed={on}
                data-testid={`look-${preset.id}`}
                onPointerEnter={(e) => { if (e.pointerType === 'mouse') tryLook(presetLook(preset.id)); }}
                onFocus={() => tryLook(presetLook(preset.id))}
                onBlur={() => tryLook(null)}
                onClick={() => setLook(presetLook(preset.id))}
              >
                <Mini look={presetLook(preset.id)} dark={dark} />
                <span className="az-look-card__name">
                  {preset.name}
                  {on && <span className="az-look-card__tick" aria-label="In use"><Check size={12} strokeWidth={3} /></span>}
                </span>
                <span className="az-look-card__note">{preset.note}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="az-look__cols">
        <section className="az-look__part" aria-label="Colour">
          <h2>Colour</h2>
          <p>The mark, links, what is selected, the focus ring and the charts. Buttons stay ink, so an action looks the same everywhere.</p>
          <div className="az-swatches">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className="az-swatch"
                style={{ background: hex }}
                data-on={look.accent === hex || undefined}
                aria-pressed={look.accent === hex}
                aria-label={`Colour ${hex}`}
                onClick={() => pickColour(hex)}
              />
            ))}
          </div>
          <div className="az-own">
            <input type="color" aria-label="Pick any colour" value={look.accent} onChange={(e) => pickColour(e.target.value)} />
            <input
              className="i-input"
              aria-label="Colour as a hex code"
              placeholder={look.accent}
              value={typed}
              maxLength={7}
              onChange={(e) => { setTyped(e.target.value); if (/^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) setLook({ accent: cleanHex(e.target.value) }); }}
            />
          </div>
          <div className="az-proof" data-testid="look-proof">
            <span className="az-proof__mark" aria-hidden />
            <span className="az-proof__link">A link</span>
            <span className="az-proof__tint">Selected</span>
          </div>
          <div className="az-proof__say">
            Writing on the colour is {report.text === '#ffffff' ? 'white' : 'black'}, chosen so it can be read
            ({report.textRatio} to 1). Links in the colour are darkened or lightened as far as they must be to read.
            {report.adjusted && ` The colour is shown a little ${dark ? 'lighter in dark mode' : 'deeper'} so it stays visible.`}
          </div>
        </section>

        <div style={{ display: 'grid', gap: 28 }}>
          <Choice label="Paper" options={PAPERS} value={look.paper} onPick={(paper) => setLook({ paper })} chip={(id) => ({ background: PAPER_CHIP[id] })} />
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <Button variant="ghost" icon={RotateCcw} disabled={!isOwnLook} onClick={resetLook} data-testid="look-reset">
          Back to the starting look
        </Button>
      </div>

      <div className="az-look__note" role="note">
        <Info size={16} strokeWidth={1.75} style={{ flex: 'none', marginTop: 2 }} />
        <span>The look is kept on this device. Another device signs in with the starting look until it is chosen there too.</span>
      </div>

      <section className="az-look__part" aria-label="Your comfort" style={{ borderTop: '1px solid var(--line)', paddingTop: 24 }}>
        <h2>Your comfort</h2>
        <p>These are yours, on this device.</p>
        <div className="az-look__cols" style={{ marginTop: 6 }}>
          <Choice label="Light or dark" options={MODES} value={comfort.mode} onPick={(mode) => setComfort({ mode })} />
          <Choice label="Movement" options={MOTIONS} value={comfort.motion} onPick={(motion) => setComfort({ motion })} />
          <Choice label="Open pages" options={TABS_AT} value={comfort.tabs} onPick={(tabs) => setComfort({ tabs })} />
          <Choice label="Side bar" options={SIDENAV} value={comfort.sidenav} onPick={(sidenav) => setComfort({ sidenav })} />
        </div>
      </section>
    </div>
  );
}
