/**
 * Invite people to Duoreels (both sides): the phone's own share sheet (Messages, WhatsApp,
 * WeChat, Instagram DM, AirDrop, Copy), with a short line and the duoreels.app link, where
 * the iPhone beta and the web app are.
 */
import { Share } from 'react-native';

export const SITE = 'https://duoreels.app';

export async function shareDuoreels(kind: 'friend' | 'editor' | 'creator' = 'friend') {
  const line =
    kind === 'editor'
      ? 'Edit with me on Duoreels: notes land on the exact second, no more guessing. Join free:'
      : kind === 'creator'
        ? 'I edit on Duoreels. Send me your footage and leave notes right on the second. Join free:'
        : 'I’m on Duoreels: creators and editors work on the same video, notes on the exact second. Join free:';
  try {
    await Share.share({ message: `${line} ${SITE}`, url: SITE });
  } catch {
    // closed the sheet: nothing to do
  }
}
