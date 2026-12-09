#!/bin/bash
# Double-click to deploy the app's Edge Functions to Supabase (project tmdnakzbkwitdvxfjxpy).
# Add one line to FUNCTIONS per function. Webhooks that outside services call (Stripe, Apple…)
# go in WEBHOOKS instead: they're deployed with --no-verify-jwt (each checks its caller itself:
# Stripe signature, cron token; connect-return only forwards into the app; send-push takes
# the database's cron token, the service role key, or a signed-in person's own test).
cd "$(dirname "$0")" || exit 1

FUNCTIONS=(
  delete-account
  export-my-data
  apple-token
  upscale-4k
  pay-project
  release-payment
  dispute-payment
  connect-onboard
  connect-status
  buy-plan
  billing-portal
  verify-apple-purchase
)
WEBHOOKS=(
  upscale-webhook
  stripe-webhook
  connect-return
  release-due
  send-push
)

deploy() {
  local name="$1"; shift
  echo "▶ Deploying $name…"
  npx --yes supabase@latest functions deploy "$name" --project-ref tmdnakzbkwitdvxfjxpy --use-api --yes "$@"
}

if ! npx --yes supabase@latest projects list >/dev/null 2>&1; then
  echo
  echo "▶ Not signed in to Supabase on this Mac yet. A browser window opens: sign in and approve."
  npx --yes supabase@latest login || exit 1
fi

failed=0
for f in "${FUNCTIONS[@]}"; do deploy "$f" || failed=1; done
for f in "${WEBHOOKS[@]}"; do deploy "$f" --no-verify-jwt || failed=1; done

echo
if [ "$failed" = 1 ]; then echo "Some functions didn't deploy. Scroll up to see which."; else echo "Done. You can close this window."; fi
