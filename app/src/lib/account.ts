/**
 * Is this the team's demo account? Only the server knows (private.demo_accounts, 016);
 * the answer comes with your profile. Demo content (sample chats, Leo's page, Demo buttons)
 * shows only when this is true. Every other email gets its own empty workspace.
 */
import { useAuth } from '@/providers/auth-provider';

export function useIsDemo() {
  return useAuth().profile?.is_demo === true;
}
