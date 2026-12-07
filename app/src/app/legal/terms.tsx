import { LegalScreen } from '@/components/legal/legal-screen';
import { TERMS } from '@/legal/content';

export default function TermsOfServiceScreen() {
  return <LegalScreen blocks={TERMS} />;
}
