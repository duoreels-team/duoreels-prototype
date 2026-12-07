/**
 * "No editor yet" → Invite (020): the same "Who edits?" sheet as New project, for a project
 * that already exists. Never yourself (the database checks too).
 */
import { router } from 'expo-router';

import { PickEditorSheet, typedWho } from '@/components/new-project/sheets';
import { isRealKey, myId, person } from '@/lib/people';
import { type Project } from '@/lib/projects';
import { supabase } from '@/lib/supabase';
import { useOverlay } from '@/providers/overlay-provider';
import { useProjects } from '@/providers/projects-provider';

export function useInviteEditor(project: Project | null) {
  const { openSheet, closeSheet, toast } = useOverlay();
  const { projects, refreshProject } = useProjects();
  return () => {
    if (!project) return;
    const me = myId();
    const past = [...new Set(projects.filter((p) => p.owner_id === me).flatMap((p) => p.editor_keys.filter((k) => isRealKey(k) && k !== me)))];
    openSheet(
      <PickEditorSheet
        selected={project.editor_keys[0] ?? 'E'}
        past={past}
        laterLabel="Not now"
        onMarketplace={() => {
          closeSheet();
          router.navigate('/market');
        }}
        onPick={async (k) => {
          closeSheet();
          if (k === 'E') return;
          const typed = typedWho(k);
          let res: { error: { message: string } | null; data?: unknown };
          if (typed !== null) res = await supabase.rpc('invite_editor', { p_project: project.id, p_who: typed });
          else if (isRealKey(k)) res = await supabase.rpc('invite_market_editor', { p_project: project.id, p_editor: k });
          else res = await supabase.from('projects').update({ editor_keys: [k] }).eq('id', project.id);
          if (res.error) {
            toast(/own editor|username|email|taking work|That is you/i.test(res.error.message) ? res.error.message : "Couldn't send the invite · check your connection", undefined);
            return;
          }
          await refreshProject(project.id);
          const name = typed !== null ? ((res.data as { name?: string } | null)?.name ?? typed) : person(k).name;
          toast(`Invite sent to ${name}`);
        }}
      />,
    );
  };
}
