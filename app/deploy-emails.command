#!/bin/bash
# Double-click to deploy the email sender (send-email) to Supabase.
# Run it again after changing the email templates (npm run build:emails).
cd "$(dirname "$0")" || exit 1
echo "▶ Deploying send-email to Supabase (project tmdnakzbkwitdvxfjxpy)…"
if ! npx --yes supabase@latest functions deploy send-email --project-ref tmdnakzbkwitdvxfjxpy --no-verify-jwt --use-api --yes; then
  echo
  echo "▶ Not signed in to Supabase on this Mac yet. A browser window opens: sign in and approve."
  npx --yes supabase@latest login && npx --yes supabase@latest functions deploy send-email --project-ref tmdnakzbkwitdvxfjxpy --no-verify-jwt --use-api --yes
fi
echo
echo "Done. You can close this window."
