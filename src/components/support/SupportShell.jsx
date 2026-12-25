/**
 * The portal for someone with the support right who is not an admin: the
 * support desk and nothing else. It has the desk's own header and none of its
 * stack, status notices or counts, because those read admin routes, which
 * refuse this person's session.
 */
import { useLocation } from 'react-router-dom';
import { CalendarClock, MessageSquare } from '@/components/icons';
import { TooltipProvider } from '@/components/forge/Tooltip';
import { TopNav } from '@/components/desk/Bars';
import { HeaderTools } from '@/components/desk/DeskTools';
import { doorOf, useDesk } from '@/lib/support.hooks';

const page = (/** @type {string} */ id, /** @type {string} */ to, /** @type {string} */ label, /** @type {any} */ icon, /** @type {number|undefined} */ badge) => (
  { id, label, icon, items: [{ to, label, icon, badge }] });

/** @param {{ user: any, onLogout: () => void, children: import('react').ReactNode }} props */
export default function SupportShell({ user, onLogout, children }) {
  const { pathname } = useLocation();
  const { waiting } = doorOf(useDesk());
  const category = {
    id: 'support', label: 'Support', groups: [
      page('conversations', '/support', 'Conversations', MessageSquare, waiting),
      page('people', '/support/people', 'Support people', CalendarClock, undefined),
    ],
  };
  const here = pathname.startsWith('/support/people') ? 'people' : pathname.startsWith('/support') ? 'conversations' : null;
  return (
    <TooltipProvider>
      <div className="az-app" data-testid="support-shell">
        <a className="az-skip" href="#az-content">Skip to the page</a>
        <header className="az-header">
          <div className="az-header__start">
            <div className="az-brand sup-shell__brand">
              <span className="az-brand__mark" aria-hidden>AZ</span>
              <span className="az-brand__name">Azaman Support</span>
            </div>
          </div>
          <TopNav category={category} sectionId={here} pathname={pathname} refusal={undefined} />
          <div className="az-header__end"><HeaderTools user={user} role="Support" onLogout={onLogout} jump={false} /></div>
        </header>
        <div className="az-body">
          <main className="az-content sup-shell__page" id="az-content" tabIndex={-1}>{children}</main>
        </div>
      </div>
    </TooltipProvider>
  );
}
