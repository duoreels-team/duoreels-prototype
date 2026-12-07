import { LegalScreen } from '@/components/legal/legal-screen';
import { PRIVACY } from '@/legal/content';

export default function PrivacyPolicyScreen() {
  return <LegalScreen blocks={PRIVACY} />;
}
