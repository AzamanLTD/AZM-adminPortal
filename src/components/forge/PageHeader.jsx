/**
 * A page's head, drawn as the page kit's (src/components/kit/PageHead.jsx):
 * the title, a line about the page, and its actions. `tint` is accepted and
 * ignored: the head carries no coloured mark.
 */
// eslint-disable-next-line no-unused-vars
export function PageHeader({ title, subtitle, meta, actions, tint = true }) {
  return (
    <header className="i-page-head">
      <div className="i-page-head__text">
        <h1 className="i-page-head__title">{title}</h1>
        {subtitle && <p className="i-page-head__lede">{subtitle}</p>}
        {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="i-page-head__actions">{actions}</div>}
    </header>
  );
}
