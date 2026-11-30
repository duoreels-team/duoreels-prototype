#!/usr/bin/env python3
"""Duoreels product emails.

One shell, six emails. Run:  python3 emails/build.py
Writes, for each email:
  emails/<name>/index.html   preview with sample data (open it in a browser)
  emails/<name>/plain.txt    plain-text version, sample data
and the templates the send-email function uses (placeholders like {{editor_name}}):
  app/supabase/functions/send-email/templates.ts
  app/supabase/templates/*.html   Supabase Auth templates (sign-in code, invite)

Rules (Week 11): table layout, 600px, inline styles, system fonts, one button,
readable as plain text, no tracking pixels, no exclamation points in subjects.
"""
import html, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('EMAIL_ASSET_BASE', 'https://duoreels-team.github.io/duoreels-prototype')

FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
INK, META, LINE, SOFT = '#111114', '#6B6B73', '#E6E6EA', '#F4F4F6'
VIOLET, BLUE = '#8E6CFF', '#3D8BFF'

# ── content ─────────────────────────────────────────────────────────
# Each block: ('p', text) · ('rows', [(label, value)…]) · ('steps', [(title, text)…])
# ('notes', [(time, text)…]) · ('code', text) · ('box', title, text) · ('img', path, alt) · ('small', text)
# Text may use {{placeholders}}; SAMPLE fills them for the preview.
EMAILS = {
 'invite': dict(
  title='Invite', to='editor', accent=BLUE,
  subject='{{creator_name}} added you to {{project_name}}',
  preview='${{price}} · {{rounds}} rounds · first cut due {{due}}. The footage is waiting.',
  heading='{{creator_name}} added you to {{project_name}}',
  blocks=[('p', 'Hi {{editor_first}}, {{creator_full}} wants you to edit this one on Duoreels.'),
          ('rows', [('Brief', '{{brief}}'), ('Price', '${{price}}'), ('Rounds', '{{rounds}}'),
                    ('First cut due', '{{due}}'), ('You get paid', '{{pay_split}}')])],
  button=('Open the project', '{{join_url}}'),
  after=[('small', 'The link signs you in and opens the project. Nothing to fill in.')],
  why='You’re getting this because {{creator_full}} added {{email}} to a project on Duoreels.'),

 'welcome-creator': dict(
  title='Welcome · creator', to='creator', accent=VIOLET,
  subject='Your first project takes two minutes',
  preview='Add footage, invite your editor, leave notes on the frame.',
  heading='You’re in, {{first_name}}.',
  blocks=[('p', 'Duoreels is where you and your editor make the video. You point at the frame, they fix that exact second.'),
          ('steps', [('Start a project', 'Name it and add your footage. About 2 minutes.'),
                     ('Invite your editor', 'Someone you already work with, or one from the Marketplace.'),
                     ('Leave notes on the frame', 'Draw, talk or type on the second you mean. v1 usually comes back in 2–3 days.')]),
          ('box', 'Who sees what', 'Only you and the editor you invite see your footage and notes. Delete a project and its files are gone within 30 days.')],
  button=('Start a project', '{{app_url}}/new'),
  after=[],
  why='You’re getting this because you made a Duoreels account with {{email}}.'),

 'welcome-editor': dict(
  title='Welcome · editor', to='editor', accent=BLUE,
  subject='{{creator_name}}’s footage is ready for you',
  preview='{{project_name}} · first cut due {{due}} · {{footage}}',
  heading='You’re in, {{first_name}}.',
  blocks=[('p', 'You’re on {{project_name}} with {{creator_full}}. Here’s where you are:'),
          ('rows', [('Project', '{{project_name}}'), ('Creator', '{{creator_full}}'),
                    ('First cut due', '{{due}}'), ('Footage', '{{footage}}')]),
          ('steps', [('Read the brief', 'References and terms are on the project. About 3 minutes.'),
                     ('Upload v1', 'From your phone, or on a computer at duoreels.com.'),
                     ('Fix the notes', 'Each note sits on its second. Tick it when it’s fixed. You’re paid when a round is approved.')]),
          ('box', 'Who sees what', '{{creator_name}} owns the footage and the final video. You see them while you work on the project.')],
  button=('Open {{project_name}}', '{{project_url}}'),
  after=[],
  why='You’re getting this because you joined {{project_name}} on Duoreels.'),

 'nudge-creator': dict(
  title='Nudge · creator', to='creator', accent=VIOLET,
  subject='v{{version}} of {{project_name}} is ready',
  preview='{{editor_name}} is waiting on your notes · v{{next_version}} due {{due}}',
  heading='Two minutes for {{project_name}}',
  blocks=[('img', '{{thumb_url}}', '{{project_name}}, v{{version}}'),
          ('p', '{{editor_name}} sent v{{version}} {{sent}}. Leave your notes by {{notes_by}} and v{{next_version}} still lands on {{due}}.')],
  button=('Review v{{version}}', '{{project_url}}'),
  after=[('small', 'This is the only reminder for v{{version}}.')],
  why='You’re getting this because you’re on {{project_name}}. Turn reminders off in Me › Notifications.'),

 'nudge-editor': dict(
  title='Nudge · editor', to='editor', accent=BLUE,
  subject='{{note_count}} notes from {{creator_name}} on {{project_name}}',
  preview='v{{next_version}} due {{due}} · {{fixed}} already fixed',
  heading='{{creator_name}}’s notes are in',
  blocks=[('p', '{{note_count}} notes on v{{version}}. v{{next_version}} is due {{due}}.'),
          ('notes', '{{notes}}')],
  button=('Open the notes', '{{project_url}}'),
  after=[('small', 'One email per round of notes, then quiet.')],
  why='You’re getting this because you edit {{project_name}}. Turn these off in Me › Notifications.'),

 'sign-in-code': dict(
  title='Sign-in code', to='anyone', accent=VIOLET,
  subject='Your Duoreels sign-in code',
  preview='{{code}} · it works for 10 minutes.',
  heading='Your sign-in code',
  blocks=[('p', 'Type this code in the app to sign in.'),
          ('code', '{{code}}'),
          ('p', 'It works for 10 minutes. Didn’t ask for it? Ignore this email and nothing changes.')],
  button=None, after=[],
  why='You’re getting this because someone typed {{email}} into Duoreels.'),
}

SAMPLE = {
 'creator_name': 'Maya', 'creator_full': 'Maya Chen', 'editor_name': 'Leo', 'editor_first': 'Leo',
 'first_name': 'Maya', 'project_name': 'Street food tour', 'price': '85', 'rounds': '3', 'due': '12.4',
 'brief': 'Reels, 30–45 s. Fast cuts, warm grade, captions on. Start on the sizzle.',
 'pay_split': '25% to start · 25% at first cut · 50% on approval',
 'join_url': 'https://duoreels.com/join/K7Q2M', 'app_url': 'https://duoreels.com',
 'project_url': 'https://duoreels.com/p/morning-routine', 'email': 'leo@parkcuts.com',
 'footage': '6 clips · 2.4 GB', 'version': '3', 'next_version': '4', 'sent': 'yesterday',
 'notes_by': '11.25', 'thumb_url': BASE + '/img/mr.jpg', 'note_count': '3', 'fixed': '2',
 'notes': '0:05|Hold the hook text one beat longer.\n0:12|Slow down the coffee pour, hold 2 s longer.\n0:31|Use this kind of ending shot.',
 'code': '482913',
}
PER = {  # per-email sample overrides
 'welcome-creator': {'email': 'maya@studio.com'},
 'welcome-editor': {'first_name': 'Leo', 'email': 'leo@parkcuts.com'},
 'nudge-creator': {'project_name': 'Morning routine', 'due': '11.27', 'email': 'maya@studio.com'},
 'nudge-editor': {'project_name': 'Morning routine', 'due': '11.27'},
 'sign-in-code': {'email': 'maya@studio.com'},
}

# ── shell ───────────────────────────────────────────────────────────
e = lambda s: html.escape(s, quote=True)

def block_html(b, accent):
    k = b[0]
    if k == 'p':
        return f'<p style="margin:0 0 16px;font:16px/1.5 {FONT};color:{INK}">{e(b[1])}</p>'
    if k == 'small':
        return f'<p style="margin:16px 0 0;font:14px/1.45 {FONT};color:{META}">{e(b[1])}</p>'
    if k == 'rows':
        rows = ''.join(
            f'<tr><td style="padding:11px 14px;border-top:1px solid {LINE};font:14px/1.4 {FONT};color:{META};width:120px;vertical-align:top">{e(a)}</td>'
            f'<td style="padding:11px 14px;border-top:1px solid {LINE};font:600 14px/1.4 {FONT};color:{INK}">{e(v)}</td></tr>'
            for a, v in b[1])
        rows = rows.replace(f'border-top:1px solid {LINE};', 'border-top:0;', 2)
        return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:{SOFT};border-radius:12px;margin:0 0 20px">{rows}</table>'
    if k == 'steps':
        out = ''
        for i, (t, d) in enumerate(b[1], 1):
            out += (f'<tr><td style="width:34px;vertical-align:top;padding:0 0 14px"><div style="width:24px;height:24px;border-radius:12px;background:{accent};color:#000;font:700 13px/24px {FONT};text-align:center">{i}</div></td>'
                    f'<td style="vertical-align:top;padding:2px 0 14px"><div style="font:600 15px/1.35 {FONT};color:{INK}">{e(t)}</div><div style="font:14px/1.45 {FONT};color:{META};margin-top:2px">{e(d)}</div></td></tr>')
        return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 8px">{out}</table>'
    if k == 'notes':
        return '{{NOTES_TABLE}}'
    if k == 'code':
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td align="center" style="background:{SOFT};border-radius:12px;padding:22px 0;'
                f'font:600 34px/1 {MONO};letter-spacing:8px;color:{INK}">{e(b[1])}</td></tr></table>')
    if k == 'box':
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-left:3px solid {accent};padding:2px 0 2px 14px">'
                f'<div style="font:600 14px/1.4 {FONT};color:{INK}">{e(b[1])}</div><div style="font:14px/1.5 {FONT};color:{META};margin-top:2px">{e(b[2])}</div></td></tr></table>')
    if k == 'img':
        return (f'<img src="{e(b[1])}" width="160" alt="{e(b[2])}" style="display:block;width:160px;height:213px;object-fit:cover;border-radius:12px;margin:0 0 18px;border:0">')
    raise ValueError(k)

def notes_table(raw, accent):
    rows = ''
    for line in raw.split('\n'):
        t, txt = line.split('|', 1)
        rows += (f'<tr><td style="width:56px;padding:10px 0;border-top:1px solid {LINE};font:600 13px/1.4 {MONO};color:{accent};vertical-align:top">{e(t)}</td>'
                 f'<td style="padding:10px 0;border-top:1px solid {LINE};font:15px/1.45 {FONT};color:{INK}">{e(txt)}</td></tr>')
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">{rows}</table>'

def shell(m):
    a = m['accent']
    body = ''.join(block_html(b, a) for b in m['blocks'])
    btn = ''
    if m['button']:
        label, url = m['button']
        btn = (f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0"><tr><td bgcolor="{a}" style="border-radius:10px;background:{a}">'
               f'<a href="{e(url)}" style="display:inline-block;padding:14px 26px;font:700 16px/1 {FONT};color:#000000;text-decoration:none;border-radius:10px">{e(label)}</a></td></tr></table>')
    after = ''.join(block_html(b, a) for b in m['after'])
    return f'''<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{e(m['subject'])}</title>
<style>
  body{{margin:0;padding:0}}
  @media (max-width:620px){{ .wrap{{width:100%!important}} .pad{{padding:24px 20px!important}} h1{{font-size:24px!important}} }}
  @media (prefers-color-scheme:dark){{
    body,.bg{{background:#000000!important}} .card{{background:#1C1C1E!important}} .card td{{border-color:#3A3A40!important}}
    .card p,.card div,.card td,.card h1{{color:#F2F2F5!important}}
    .card td[style*="{SOFT}"],.card table[style*="{SOFT}"]{{background:#2C2C30!important}}
    .foot,.foot a{{color:#8A8A92!important}}
  }}
  [data-ogsc] .card{{background:#1C1C1E!important}}
  [data-ogsc] .card p,[data-ogsc] .card div,[data-ogsc] .card td,[data-ogsc] .card h1{{color:#F2F2F5!important}}
</style>
</head>
<body style="margin:0;padding:0;background:#F4F4F6">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">{e(m['preview'])}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F4F4F6" style="background:#F4F4F6">
<tr><td align="center" style="padding:24px 12px">
 <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px">
  <tr><td bgcolor="#000000" style="background:#000000;border-radius:16px 16px 0 0;padding:20px 32px">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td><img src="{BASE}/emails/assets/wordmark.png" width="132" height="24" alt="Duoreels" style="display:block;border:0;color:#ffffff;font:900 22px {FONT}"></td>
    <td align="right"><img src="{BASE}/emails/assets/stripe-{('blue' if a == BLUE else 'violet')}.png" width="96" height="24" alt="" style="display:block;border:0"></td>
   </tr></table>
  </td></tr>
  <tr><td class="card pad" bgcolor="#FFFFFF" style="background:#FFFFFF;border-radius:0 0 16px 16px;padding:36px 32px 32px">
   <h1 style="margin:0 0 18px;font:700 28px/1.2 {FONT};color:{INK}">{e(m['heading'])}</h1>
   {body}{btn}{after}
  </td></tr>
  <tr><td class="foot" style="padding:20px 32px 8px;font:13px/1.5 {FONT};color:{META}">
   Duoreels · Make the video together.<br>{e(m['why'])}<br>
   <a href="{{{{settings_url}}}}" style="color:{META}">Notification settings</a> · <a href="mailto:hello@duoreels.com" style="color:{META}">hello@duoreels.com</a>
  </td></tr>
 </table>
</td></tr></table>
</body></html>'''

def plain(m):
    out = [m['heading'], '']
    for b in m['blocks']:
        k = b[0]
        if k in ('p', 'small'): out += [b[1], '']
        elif k == 'rows': out += [f'{a}: {v}' for a, v in b[1]] + ['']
        elif k == 'steps': out += [f'{i}. {t} — {d}' for i, (t, d) in enumerate(b[1], 1)] + ['']
        elif k == 'notes': out += ['{{NOTES_TEXT}}', '']
        elif k == 'code': out += [b[1], '']
        elif k == 'box': out += [f'{b[1]}: {b[2]}', '']
    if m['button']: out += [f'{m["button"][0]}: {m["button"][1]}', '']
    for b in m['after']: out += [b[1], '']
    out += ['—', 'Duoreels · Make the video together.', m['why'], 'Notification settings: {{settings_url}}', 'hello@duoreels.com']
    return '\n'.join(out) + '\n'

def fill(s, data, accent, is_html):
    data = dict(data)
    data.setdefault('settings_url', 'https://duoreels.com/me/notifications')
    if '{{NOTES_TABLE}}' in s:
        s = s.replace('{{NOTES_TABLE}}', notes_table(data['notes'], accent))
    if '{{NOTES_TEXT}}' in s:
        s = s.replace('{{NOTES_TEXT}}', '\n'.join(f'{t}  {x}' for t, x in (l.split('|', 1) for l in data['notes'].split('\n'))))
    def sub(mo):
        v = data.get(mo.group(1), mo.group(0))
        return html.escape(v, quote=True) if is_html else v
    return re.sub(r'\{\{(\w+)\}\}', sub, s)

def main():
    out_dir = os.path.join(ROOT, 'emails')
    tpl = {}
    index_rows = []
    for name, m in EMAILS.items():
        d = dict(SAMPLE, **PER.get(name, {}))
        h, t = shell(m), plain(m)
        os.makedirs(os.path.join(out_dir, name), exist_ok=True)
        open(os.path.join(out_dir, name, 'index.html'), 'w').write(fill(h, d, m['accent'], True))
        open(os.path.join(out_dir, name, 'plain.txt'), 'w').write(fill(t, d, m['accent'], False))
        tpl[name] = {'subject': m['subject'], 'preview': m['preview'], 'html': h, 'text': t, 'accent': m['accent']}
        index_rows.append((name, m['title'], fill(m['subject'], d, m['accent'], False), fill(m['preview'], d, m['accent'], False), m['to']))
        assert '!' not in m['subject'], name
    # gallery page
    cards = ''.join(f'<div class="c"><span class="k">{e(ti)} · to {e(to)}</span><b>{e(su)}</b><span>{e(pr)}</span><div class="l"><a href="{n}/">Open the email</a><a href="{n}/plain.txt">Plain text</a></div></div>' for n, ti, su, pr, to in index_rows)
    open(os.path.join(out_dir, 'index.html'), 'w').write(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Duoreels · product emails</title>
<style>body{{margin:0;background:#000;color:#fff;font:15px/1.45 {FONT}}}main{{max-width:760px;margin:0 auto;padding:48px 20px}}h1{{font:900 56px/1 'Big Shoulders Display',{FONT};margin:0 0 8px;letter-spacing:.01em}}p{{color:#B0B0B8}}
.c{{display:block;background:#1C1C1E;border-radius:16px;padding:18px 20px;margin:12px 0;color:#fff;text-decoration:none}}.l{{margin-top:10px;display:flex;gap:18px}}.l a{{color:#8E6CFF;font-weight:600;text-decoration:none}}.c .k{{display:block;font:600 12px {MONO};letter-spacing:.1em;text-transform:uppercase;color:#8A8A92}}.c b{{display:block;font-size:18px;margin:6px 0 2px}}.c span{{color:#B0B0B8}}.c i{{font-style:normal;color:#8E6CFF;font-weight:600}}.t{{color:#8E6CFF}}</style>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&display=swap" rel="stylesheet"></head>
<body><main><h1>PRODUCT EMAILS</h1><p>The six emails Duoreels sends to do its job. One shell, 600 px, system fonts, one button, plain-text twin, no tracking. Violet for creators, blue for editors, like the app.</p>{cards}</main></body></html>''')
    # templates for the edge function
    fn_dir = os.path.join(ROOT, 'app', 'supabase', 'functions', 'send-email')
    os.makedirs(fn_dir, exist_ok=True)
    open(os.path.join(fn_dir, 'templates.ts'), 'w').write(
        '// Generated by emails/build.py. Do not edit by hand: change build.py and run it again.\n'
        'export type Template = { subject: string; preview: string; html: string; text: string; accent: string };\n'
        f'export const TEMPLATES: Record<string, Template> = {json.dumps(tpl, ensure_ascii=False, indent=1)};\n')
    # Supabase Auth templates (Go template syntax)
    sb = os.path.join(ROOT, 'app', 'supabase', 'templates')
    os.makedirs(sb, exist_ok=True)
    code = fill(shell(EMAILS['sign-in-code']), dict(SAMPLE, code='{{ .Token }}', email='{{ .Email }}', settings_url='https://duoreels.com/me/notifications'), VIOLET, False)
    open(os.path.join(sb, 'sign-in-code.html'), 'w').write(code)
    print('built', len(EMAILS), 'emails →', out_dir)

if __name__ == '__main__':
    main()
