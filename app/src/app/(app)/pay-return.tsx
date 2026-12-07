/** Stripe comes back here (see components/return-screen). */
import * as WebBrowser from 'expo-web-browser';

import { ReturnScreen } from '@/components/return-screen';

WebBrowser.maybeCompleteAuthSession();

export default ReturnScreen;
