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

type ViewRoleValue = {
  role: ViewRole;
  setRole: (r: ViewRole) => void;
  /** The views this account has (020). The demo account has both. */
  roles: ViewRole[];
  /** "Become an editor too" / "Become a creator too": adds the view, then opens it. */
  addRole: (r: ViewRole) => Promise<boolean>;
};
const Ctx = createContext<ViewRoleValue | null>(null);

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

  const roles = useMemo<ViewRole[]>(() => {
    if (profile?.is_demo) return ['creator', 'editor'];
    const have = (profile?.roles ?? []).filter((x): x is ViewRole => x === 'creator' || x === 'editor');
    return have.length ? have : [profile?.role ?? 'creator'];
  }, [profile?.is_demo, profile?.roles, profile?.role]);

  const setRole = useCallback(
    (r: ViewRole) => {
      // Only a view you have (the database checks too).
      if (!roles.includes(r)) return;
      setRoleState(r);
      if (session) {
        supabase
          .from('profiles')
          .update({ role: r })
          .eq('id', session.user.id)
          .then(() => reloadProfile());
      }
    },
    [session, reloadProfile, roles],
  );

  const addRole = useCallback(
    async (r: ViewRole) => {
      const { error } = await supabase.rpc('add_my_role', { p_role: r });
      if (error) return false;
      setRoleState(r);
      if (session) await supabase.from('profiles').update({ role: r }).eq('id', session.user.id);
      await reloadProfile();
      return true;
    },
    [session, reloadProfile],
  );

  // Colours follow the view: blue accent and stripes in the editor view.
  setEditorMode(role === 'editor');

  const value = useMemo(() => ({ role, setRole, roles, addRole }), [role, setRole, roles, addRole]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useViewRole() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useViewRole must be used inside <ViewRoleProvider>');
  return v;
}

/** The view you're in, or null outside the signed-in screens (e.g. Set up your profile). */
export function useViewRoleMaybe() {
  return useContext(Ctx)?.role ?? null;
}
