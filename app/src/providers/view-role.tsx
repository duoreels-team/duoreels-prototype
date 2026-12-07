/**
 * Creator view or editor view (prototype S.role / switchRole / roleSet).
 * Saved only on your profile (profiles.role): it follows you to every phone, and another
 * email signing in on this phone never opens in your view. (It used to be kept on the
 * phone too, which leaked the last person's view to the next one.)
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';

import { setEditorMode } from '@/constants/brand';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

type ViewRole = 'creator' | 'editor';

const Ctx = createContext<{ role: ViewRole; setRole: (r: ViewRole) => void } | null>(null);

export function ViewRoleProvider({ children }: PropsWithChildren) {
  const { profile, session, reloadProfile } = useAuth();
  const [role, setRoleState] = useState<ViewRole>(() => profile?.role ?? 'creator');

  // When the profile says something else (changed on another phone), follow it.
  useEffect(() => {
    if (!profile?.role) return;
    const t = setTimeout(() => {
      setRoleState(profile.role);
    }, 0);
    return () => clearTimeout(t);
  }, [profile?.role]);

  const setRole = useCallback(
    (r: ViewRole) => {
      setRoleState(r);
      if (session) {
        supabase
          .from('profiles')
          .update({ role: r })
          .eq('id', session.user.id)
          .then(() => reloadProfile());
      }
    },
    [session, reloadProfile],
  );

  // Colours follow the view: blue accent and stripes in the editor view.
  setEditorMode(role === 'editor');

  const value = useMemo(() => ({ role, setRole }), [role, setRole]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useViewRole() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useViewRole must be used inside <ViewRoleProvider>');
  return v;
}
