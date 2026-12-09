import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { deleteProjectForReal } from '@/lib/delete-project';
import { emitLive } from '@/lib/live';
import { loadMarket } from '@/lib/market';
import { isRealKey, rememberPerson, setMe } from '@/lib/people';
import { fetchProjects, PROJECT_COLUMNS, type Project } from '@/lib/projects';
import { fetchActivity, type Activity } from '@/lib/review';
import { humanError } from '@/lib/errors';
import { onBackOnline } from '@/lib/net';
import { syncApple } from '@/lib/iap';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

type Status = 'loading' | 'ready' | 'error';

type ProjectsContextValue = {
  status: Status;
  error: string | null;
  projects: Project[];
  activity: Activity[];
  reload: () => Promise<void>;
  /** Re-read one project (and the activity list) after something changed it. */
  refreshProject: (id: string) => Promise<void>;
  reloadActivity: () => Promise<void>;
  /** Change fields on screen only (the caller saves them). */
  setLocal: (id: string, fields: Partial<Project>) => void;
  /** Change fields now, save in the background; puts them back if saving fails. */
  update: (id: string, fields: Partial<Project>) => Promise<string | null>;
  /** Hide now, really delete (rows + files) after delayMs unless the returned undo runs first. */
  removeLater: (ids: string | string[], delayMs: number, onError?: (msg: string) => void) => () => void;
  /** Me › Sample projects: copy the Maya/Leo demo projects in, or take them all out. Returns an error line or null. */
  addSamples: () => Promise<string | null>;
  removeSamples: () => Promise<string | null>;
};

const ProjectsContext = createContext<ProjectsContextValue | null>(null);

export function useProjects() {
  const value = useContext(ProjectsContext);
  if (!value) throw new Error('useProjects must be used inside <ProjectsProvider>');
  return value;
}

/**
 * The two sides of one account (017). Creator view: projects you own. Editor view: projects a
 * creator invited you to and you joined. (The demo account plays both sides of its own
 * projects, so it sees them in both views, like the prototype.)
 */
export function useSideProjects(side: 'creator' | 'editor') {
  const { projects } = useProjects();
  const { session, profile } = useAuth();
  const me = session?.user.id;
  if (profile?.is_demo) return projects;
  return projects.filter((p) => (side === 'creator' ? p.owner_id === me : p.owner_id !== me));
}

export function useProject(id: string | undefined) {
  const { projects } = useProjects();
  return projects.find((p) => p.id === id) ?? null;
}

function loadError(error: { code?: string; message?: string }) {
  // The 003 update hasn't been run in Supabase yet.
  if (error.code === '42703' || /column/i.test(error.message ?? '')) {
    console.warn('[projects] database needs the newest migration in app/supabase');
    return "Couldn't load your projects. Try again.";
  }
  return humanError(error, 'Couldn’t load your projects · try again');
}

export function ProjectsProvider({ children }: PropsWithChildren) {
  const { session, profile, reloadProfile } = useAuth();
  const userId = session?.user.id;
  const isDemo = profile?.is_demo === true;
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  // Bumped when the other people's names and photos arrive, so every row shows them.
  const [, setPeopleN] = useState(0);
  // Who's signed in, for "the other person on this project" everywhere (020).
  setMe(userId ?? null, isDemo);
  if (userId && profile) rememberPerson(userId, profile.name || 'You', profile.avatar_url, '#8E6CFF');
  // iPhone: once per sign-in, let the server re-check Apple plans (restore; an ended plan
  // goes back to Free). Nothing happens in Expo Go or on the web.
  useEffect(() => {
    if (!userId || isDemo) return;
    syncApple().then((plan) => {
      if (plan) reloadProfile();
    });
  }, [userId, isDemo, reloadProfile]);
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const reload = useCallback(async () => {
    if (!userId) return;
    // Demo account only (the server checks too, 016): the first time, copy the prototype's
    // sample projects and their versions, notes, activity and chats into the account.
    // Every other email starts with an empty workspace (week-12 review).
    if (isDemo) {
      const seeded = await supabase.rpc('add_sample_projects');
      const details = seeded.error ? seeded : await supabase.rpc('add_sample_details_for_me');
      if (seeded.error || details.error) {
        setError(loadError((seeded.error ?? details.error)!));
        // Already showing projects (a refresh while offline): keep them on screen.
        setStatus((s) => (s === 'ready' ? s : 'error'));
        return;
      }
    }
    // Real editors' names and photos, so projects with a real editor show them (017).
    loadMarket();
    const { data, error: fetchError } = await fetchProjects();
    if (fetchError) {
      setError(loadError(fetchError));
      setStatus((s) => (s === 'ready' ? s : 'error'));
      return;
    }
    setProjects(data ?? []);
    if (!isDemo) {
      // The real people on my projects (the creator, the editor): their names and photos.
      const ids = new Set<string>();
      for (const p of data ?? []) {
        if (p.owner_id !== userId) ids.add(p.owner_id);
        for (const k of p.editor_keys ?? []) if (isRealKey(k) && k !== userId) ids.add(k);
      }
      if (ids.size) {
        // '*' so this still works before 029 adds editor_avatar_url.
        const { data: people } = await supabase.from('profiles').select('*').in('id', [...ids]);
        const owners = new Set((data ?? []).map((p) => p.owner_id));
        for (const x of (people ?? []) as { id: string; name: string | null; avatar_url: string | null; editor_avatar_url?: string | null }[]) {
          // A creator shows their creator photo; an editor their editor photo (029).
          const ownerHere = owners.has(x.id);
          const photo = ownerHere || x.editor_avatar_url === undefined ? x.avatar_url : x.editor_avatar_url;
          rememberPerson(x.id, x.name || 'Someone', photo, ownerHere ? '#8E6CFF' : '#3D8BFF');
        }
        setPeopleN((n) => n + 1);
      }
    }
    const acts = await fetchActivity();
    setActivity(acts.data ?? []);
    setError(null);
    setStatus('ready');
  }, [userId, isDemo]);

  const reloadActivity = useCallback(async () => {
    const acts = await fetchActivity();
    if (!acts.error) setActivity(acts.data ?? []);
  }, []);

  const refreshProject = useCallback(
    async (id: string) => {
      const { data } = await supabase.from('projects').select(PROJECT_COLUMNS).eq('id', id).maybeSingle<Project>();
      if (data) {
        setProjects((list) => (list.some((p) => p.id === id) ? list.map((p) => (p.id === id ? data : p)) : [data, ...list]));
      }
      await reloadActivity();
    },
    [reloadActivity],
  );

  const setLocal = useCallback((id: string, fields: Partial<Project>) => {
    setProjects((list) => list.map((p) => (p.id === id ? { ...p, ...fields } : p)));
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      await Promise.resolve();
      if (live) await reload();
    })();
    // Back online: catch up on everything that changed meanwhile.
    const offNet = onBackOnline(() => live && reload());
    return () => {
      live = false;
      offNet();
    };
  }, [reload]);

  /* ---------- live (020): changes from the other phone show up by themselves ---------- */

  useEffect(() => {
    if (!userId) return;
    let actTimer: ReturnType<typeof setTimeout> | null = null;
    let allTimer: ReturnType<typeof setTimeout> | null = null;
    const soonActivity = () => {
      if (actTimer) clearTimeout(actTimer);
      actTimer = setTimeout(reloadActivity, 250);
    };
    const soonAll = () => {
      if (allTimer) clearTimeout(allTimer);
      allTimer = setTimeout(reload, 300);
    };
    const ch = supabase
      .channel(`home-${userId}-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, (e) => {
        if (e.eventType === 'DELETE') {
          const id = (e.old as { id?: string }).id;
          if (id) setProjects((list) => list.filter((p) => p.id !== id));
          return;
        }
        const row = e.new as Project;
        if (row.is_draft && row.owner_id !== userId) return;
        if (!projectsRef.current.some((p) => p.id === row.id)) {
          soonAll(); // a project I just joined: fetch it with its people
          return;
        }
        setProjects((list) => list.map((p) => (p.id === row.id ? { ...p, ...row, price: row.price === null ? null : Number(row.price) } : p)));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, soonAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invites' }, (e) => {
        emitLive({ kind: 'invites' });
        // For a local notification while the app is in the background (Part 5).
        const row = e.new as { id?: string; project_id?: string; editor_key?: string | null; invited_by?: string | null; status?: string };
        const old = e.old as { status?: string };
        if (!row?.id || !row.project_id) return;
        const proj = projectsRef.current.find((p) => p.id === row.project_id);
        if (e.eventType === 'INSERT' && row.status === 'pending' && row.editor_key === userId) {
          emitLive({ kind: 'alert', title: 'New invite', body: `${proj?.name ? `${proj.name} · ` : ''}tap to see the brief`, category: 'invites', url: `join/${row.id}`, as: 'editor' });
        } else if (e.eventType === 'UPDATE' && old?.status !== 'accepted' && row.status === 'accepted' && row.editor_key && row.editor_key !== userId && proj?.owner_id === userId) {
          emitLive({ kind: 'alert', title: proj.name, body: 'Your editor said yes · tap to open', category: 'invites', url: `project/${proj.id}`, as: 'creator' });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activity' }, (e) => {
        soonActivity();
        const row = e.new as { owner_id?: string; title?: string; project_id?: string | null; audience?: string; body?: string | null; tag?: string | null; action?: string | null };
        if (e.eventType === 'INSERT' && row.owner_id && row.owner_id !== userId && row.audience === 'members' && row.title) {
          emitLive({ kind: 'news', title: row.title, projectId: row.project_id ?? null, body: row.body, tag: row.tag, action: row.action });
        }
      })
      .subscribe();
    // Back from the background: read everything again (we may have missed live changes).
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        reload();
        emitLive({ kind: 'refresh' });
      }
    });
    return () => {
      if (actTimer) clearTimeout(actTimer);
      if (allTimer) clearTimeout(allTimer);
      supabase.removeChannel(ch);
      sub.remove();
    };
  }, [userId, reload, reloadActivity]);

  const update = useCallback(async (id: string, fields: Partial<Project>) => {
    const before = projectsRef.current.find((p) => p.id === id);
    if (!before) return 'Project not found.';
    setProjects((list) => list.map((p) => (p.id === id ? { ...p, ...fields } : p)));
    const { error: saveError } = await supabase.from('projects').update(fields).eq('id', id);
    if (saveError) {
      setProjects((list) => list.map((p) => (p.id === id ? before : p)));
      return humanError(saveError, 'Couldn’t save that · try again');
    }
    return null;
  }, []);

  const removeLater = useCallback((ids: string | string[], delayMs: number, onError?: (msg: string) => void) => {
    const list = Array.isArray(ids) ? ids : [ids];
    setHidden((h) => [...h, ...list]);
    const timer = setTimeout(async () => {
      for (const id of list) {
        const problem = await deleteProjectForReal(id);
        if (!problem) setProjects((all) => all.filter((p) => p.id !== id));
        else onError?.(problem);
        setHidden((h) => h.filter((x) => x !== id));
      }
    }, delayMs);
    return () => {
      clearTimeout(timer);
      setHidden((h) => h.filter((x) => !list.includes(x)));
    };
  }, []);

  const addSamples = useCallback(async () => {
    // 016 lets the samples come back after they were removed.
    const reset = await supabase.rpc('reset_sample_flags');
    const seeded = reset.error ? reset : await supabase.rpc('add_sample_projects');
    const details = seeded.error ? seeded : await supabase.rpc('add_sample_details_for_me');
    const e = details.error;
    if (e) return e.code === 'PGRST202' ? 'Run 016_sample_projects.sql in Supabase first' : loadError(e);
    await reload();
    return null;
  }, [reload]);

  const removeSamples = useCallback(async () => {
    const { error: e } = await supabase.rpc('remove_sample_data');
    if (e) return e.code === 'PGRST202' ? 'Run 016_sample_projects.sql in Supabase first' : loadError(e);
    await reload();
    return null;
  }, [reload]);

  const visible = useMemo(() => projects.filter((p) => !hidden.includes(p.id)), [projects, hidden]);

  const value = useMemo(
    () => ({ status, error, projects: visible, activity, reload, refreshProject, reloadActivity, setLocal, update, removeLater, addSamples, removeSamples }),
    [status, error, visible, activity, reload, refreshProject, reloadActivity, setLocal, update, removeLater, addSamples, removeSamples],
  );

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}
