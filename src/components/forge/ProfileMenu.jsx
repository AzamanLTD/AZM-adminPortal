// src/components/forge/ProfileMenu.jsx
import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, LogOut, Settings as SettingsIcon } from '@/components/icons';
import { spring } from '@/lib/motion';

/**
 * Real profile menu with initials avatar, admin email, role, sign-out with confirm.
 * Works for both portals — pass user info and logout handler via props.
 */
export function ProfileMenu({ user, onLogout, onNavigateSettings }) {
  const [open, setOpen] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const on = e => { if (ref.current && !ref.current.contains(e.target)) { setOpen(false); setConfirmOut(false); } };
    document.addEventListener('mousedown', on);
    return () => document.removeEventListener('mousedown', on);
  }, []);

  const initials = (user?.username || user?.email || user?.name || 'A')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(s => s[0].toUpperCase())
    .join('') || 'A';

  const displayName = user?.username || user?.name || user?.email?.split('@')[0] || 'Admin';
  const displayEmail = user?.email || user?.username ? `${user.username}` : 'Signed in';
  const role = user?.role || 'ADMIN';

  return (
    <div className="relative" ref={ref}>
      <button className="f-avatar-btn" onClick={() => setOpen(o => !o)}>
        <div className="f-avatar f-avatar--sm">{initials}</div>
        <ChevronDown size={14} strokeWidth={1.75} className="text-ink-3" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="f-pop f-pop--right"
            initial={{ opacity:0, scale:0.97, y:-4 }}
            animate={{ opacity:1, scale:1, y:0, transition: spring.popover }}
            exit={{ opacity:0, scale:0.98, y:-2, transition: spring.popover }}>
            <div className="f-pop__group">
              <div className="px-3 py-2">
                <div className="text-sm font-medium text-ink">{displayName}</div>
                <div className="text-xs text-ink-3">{displayEmail}</div>
                <div className="mt-1 text-sm text-ink-3">
                  {String(role).charAt(0).toUpperCase() + String(role).slice(1).toLowerCase().replace(/_/g, ' ')}
                </div>
              </div>
            </div>
            <div className="f-pop__group">
              <button className="f-pop__item" onClick={() => { onNavigateSettings?.(); setOpen(false); }}>
                <SettingsIcon size={17} strokeWidth={1.75} />
                Settings
              </button>
              {confirmOut ? (
                <button className="f-pop__item f-pop__item--danger" onClick={() => { onLogout?.(); setOpen(false); setConfirmOut(false); }}>
                  <LogOut size={17} strokeWidth={1.75} />
                  Confirm sign out
                </button>
              ) : (
                <button className="f-pop__item f-pop__item--danger" onClick={() => setConfirmOut(true)}>
                  <LogOut size={17} strokeWidth={1.75} />
                  Sign out
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ProfileMenu;
