/**
 * Apple In-App Purchase on iPhone (expo-iap): Creator VIP / Studio SVIP (monthly) and
 * 50 AI credits. The Apple product ids live here; App Store Connect must have the same ones.
 * After Apple says "bought", the server (verify-apple-purchase) checks with Apple and gives
 * the plan or credits; only then the transaction is finished.
 *
 * Expo Go and the web have no StoreKit: everything here answers "soon" there instead of
 * crashing. Editor plans and "Top for 7 days" aren't on Apple yet ("soon" too).
 */
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/** Apple product ids (App Store Connect → Duoreels → Monetization). */
export const APPLE_PRODUCTS = {
  vip: { sku: 'app.duoreels.vip.monthly', type: 'subs' as const },
  svip: { sku: 'app.duoreels.svip.monthly', type: 'subs' as const },
  credits_50: { sku: 'app.duoreels.credits50', type: 'in-app' as const },
};
export type AppleProduct = keyof typeof APPLE_PRODUCTS;
export const isAppleProduct = (p: string): p is AppleProduct => p in APPLE_PRODUCTS;

type Iap = typeof import('expo-iap');
type Purchase = Parameters<Parameters<Iap['purchaseUpdatedListener']>[0]>[0];

let mod: Iap | null | undefined;
/** The native module, or null where there's none (Expo Go, web). */
function iap(): Iap | null {
  if (mod !== undefined) return mod;
  if (Platform.OS !== 'ios') return (mod = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('expo-iap') as Iap;
  } catch {
    mod = null;
  }
  return mod;
}

let connected: Promise<boolean> | null = null;
function connect() {
  const m = iap();
  if (!m) return Promise.resolve(false);
  connected ??= m.initConnection().then(
    () => true,
    () => {
      connected = null;
      return false;
    },
  );
  return connected;
}

/** Ask the server to check these Apple transactions and give what they bought. */
async function verify(ids: string[]): Promise<{ plan?: string; credits?: number } | null> {
  const { data, error } = await supabase.functions.invoke<{ plan: string; credits: number }>('verify-apple-purchase', { body: { transactions: ids } });
  if (error || !data) return null;
  return data;
}

export type AppleOutcome = 'done' | 'cancelled' | 'soon' | 'failed';

/**
 * Buy on Apple. Resolves once Apple answers and the server has checked it:
 * 'done' (given), 'cancelled', 'soon' (product not set up in App Store Connect yet, or no
 * StoreKit here), 'failed'.
 */
export async function buyOnApple(product: AppleProduct, userId: string): Promise<AppleOutcome> {
  const m = iap();
  if (!m || !(await connect())) return 'soon';
  const { sku, type } = APPLE_PRODUCTS[product];
  try {
    const found = await m.fetchProducts({ skus: [sku], type });
    if (!found?.length) return 'soon';
  } catch {
    return 'soon';
  }

  return new Promise<AppleOutcome>((resolve) => {
    let settled = false;
    const finish = (o: AppleOutcome) => {
      if (settled) return;
      settled = true;
      ok.remove();
      bad.remove();
      resolve(o);
    };
    const ok = m.purchaseUpdatedListener(async (p: Purchase) => {
      if (p.productId !== sku) return;
      const res = await verify([p.id]);
      if (!res) return finish('failed'); // stays unfinished: Apple replays it next launch
      await m.finishTransaction({ purchase: p, isConsumable: type === 'in-app' }).catch(() => {});
      finish('done');
    });
    const bad = m.purchaseErrorListener((e) => {
      finish(m.isUserCancelledError(e) ? 'cancelled' : 'failed');
    });
    m.requestPurchase({ request: { apple: { sku, appAccountToken: userId } }, type }).catch((e: unknown) => {
      finish(m.isUserCancelledError(e as never) ? 'cancelled' : 'failed');
    });
  });
}

/**
 * Restore / sync: send every purchase Apple still holds for this Apple ID to the server,
 * which sets the plan (and back to Free once an Apple plan has ended). Runs on launch and
 * from Manage plan. Returns the plan the server settled on, or null.
 */
export async function syncApple(): Promise<string | null> {
  const m = iap();
  if (!m || !(await connect())) return null;
  try {
    const held = await m.getAvailablePurchases();
    const res = await verify(held.map((p) => p.id));
    // Anything bought but not finished yet (app closed mid-purchase): finish it now.
    if (res) for (const p of held) await m.finishTransaction({ purchase: p, isConsumable: p.productId === APPLE_PRODUCTS.credits_50.sku }).catch(() => {});
    return res?.plan ?? null;
  } catch {
    return null;
  }
}

/** iPhone: Apple's own subscriptions page (change plan, cancel). */
export async function openAppleSubscriptions() {
  const m = iap();
  if (m) {
    try {
      await m.deepLinkToSubscriptions({});
      return true;
    } catch {}
  }
  return false;
}
