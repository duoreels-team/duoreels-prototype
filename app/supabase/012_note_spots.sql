-- 012 · Notes live on the frame (prototype ec935ac / 2c64f23).
-- Where on the video you tapped, as % of the frame (0–100), so the note can be drawn
-- right there when the video is paused on it. Old notes keep null and show in the
-- middle near the top. Safe to run more than once.

alter table public.notes
  add column if not exists spot_x real check (spot_x between 0 and 100),
  add column if not exists spot_y real check (spot_y between 0 and 100);
