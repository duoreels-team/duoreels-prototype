#!/usr/bin/env python3
"""Duoreels product emails → the templates the send-email function uses.

Copy is 1:1 with Figma "🟦 Week 11 · Marketing touchpoints" › "Step 1 · Product emails"
(node 10281:64). The shell (600 px table, inline styles, black header + stripes) is
Vicky's emails/build.py; this copy writes into the app so the repo-root prototype
stays untouched.

Run from the app folder:   npm run build:emails
Writes:
  supabase/functions/_shared/emails/<name>.html   one HTML template per email ({{placeholders}})
  supabase/functions/_shared/emails/<name>.txt    its plain-text twin
  supabase/functions/_shared/emails/templates.ts  the same, for the Edge Function (generated)
  supabase/templates/sign-in-code.html            paste into Supabase Auth (uses {{ .Token }})
Set EMAIL_PREVIEW_DIR=/some/folder to also write previews filled with sample data.

Conditional parts: <!--if:key-->…<!--endif:key--> is dropped when data[key] is empty.
"""
import html, json, os, re

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(APP, 'supabase', 'functions', '_shared', 'emails')
ASSETS = 'https://duoreels-team.github.io/duoreels-prototype'  # logo + stripes (emails/assets) and sample photos (img/)

# Geist / Big Shoulders where the mail app loads web fonts (Apple Mail, iOS Mail); Helvetica/Arial elsewhere.
FONT = "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
MONO = "'Geist Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
DISP = "'Big Shoulders Display',Impact,'Arial Narrow',Arial,sans-serif"
# Light by default, dark when the phone is in dark mode (Apple Mail, iOS Mail, Outlook.com: the
# @media block below). Gmail ignores that and inverts colours itself, so the black header + logo is
# ONE image (app/assets/email/header-*.png): images are never inverted, the logo always shows.
INK, META, LINE, SOFT = '#111114', '#6B6B73', '#E6E6EA', '#F4F4F6'
PAGE, CARD, FOOT = SOFT, '#FFFFFF', META
# dark mode (CLAUDE.md tokens): Black · Surface · Control · text · Text 2 · Meta · lines
D_PAGE, D_CARD, D_SOFT, D_INK, D_META, D_FOOT, D_LINE = '#000000', '#1C1C1E', '#2C2C30', '#F2F2F5', '#B0B0B8', '#8A8A92', '#3A3A40'
HEADER_BASE = 'https://duoreels-team.github.io/duoreels-prototype/app/assets/email'
VIOLET, BLUE = '#8E6CFF', '#3D8BFF'
FOOT_TAIL = 'hello@duoreels.com'

# Blocks: ('p', text) · ('rows', [(label, value)…]) · ('steps', [(title, text)…]) · ('notes',)
# ('code', text) · ('box', title, text) · ('img', url, alt) · ('small', text) · ('if', key, block)
EMAILS = {
 'invite': dict(
  accent=BLUE,
  subject='{{creator_name}} added you to {{project_name}}',
  preview='{{price}} · {{rounds}} rounds · first cut due {{due}}. The footage is waiting.',
  heading='{{creator_name}} added you to {{project_name}}',
  blocks=[('p', 'Hi {{editor_first}}, {{creator_full}} wants you to edit this one on Duoreels.'),
          ('rows', [('Brief', '{{brief}}'), ('Price', '{{price}}'), ('Rounds', '{{rounds}}'),
                    ('First cut due', '{{due}}'), ('You get paid', '{{pay_split}}')])],
  button=('Open the project', '{{project_url}}'),
  after=[('small', 'The link signs you in and opens the project. Nothing to fill in.')],
  why='You’re getting this because {{creator_full}} added {{email}} to a project on Duoreels.'),

 'welcome-creator': dict(
  accent=VIOLET,
  subject='Your first project takes two minutes',
  preview='Add footage, invite your editor, leave notes on the frame.',
  heading='You’re in, {{first_name}}.',
  blocks=[('p', 'Show your editor exactly what to change, right on the video. Here’s how your first project goes:'),
          ('steps', [('Start a project', 'Name it and add your footage. About 2 minutes.'),
                     ('Invite your editor', 'Someone you already work with, or one from the Marketplace.'),
                     ('Leave notes on the frame', 'Draw, talk or type on the second you mean. v1 usually comes back in 2–3 days.')]),
          ('box', 'Who sees what', 'Only you and the editor you invite see your footage and notes. Delete a project and its files are gone within 30 days.')],
  button=('Start a project', '{{project_url}}'),
  after=[],
  why='You’re getting this because you made a Duoreels account with {{email}}.'),

 'welcome-editor': dict(
  accent=BLUE,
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

 # Not in Figma: an editor who signs up before anyone adds them to a project.
 # Same layout as Welcome · editor, without the project rows.
 'welcome-editor-new': dict(
  accent=BLUE,
  subject='You’re in, {{first_name}}',
  preview='When a creator adds you to a project, it opens right here.',
  heading='You’re in, {{first_name}}.',
  blocks=[('p', 'When a creator adds you to a project, here’s how it goes:'),
          ('steps', [('Read the brief', 'References and terms are on the project. About 3 minutes.'),
                     ('Upload v1', 'From your phone, or on a computer at duoreels.com.'),
                     ('Fix the notes', 'Each note sits on its second. Tick it when it’s fixed. You’re paid when a round is approved.')]),
          ('box', 'Who sees what', 'The creator owns the footage and the final video. You see them while you work on the project.')],
  button=('Open Duoreels', '{{project_url}}'),
  after=[],
  why='You’re getting this because you made a Duoreels account with {{email}}.'),

 'nudge-creator': dict(
  accent=VIOLET,
  subject='v{{version}} of {{project_name}} is ready',
  preview='{{editor_name}} is waiting on your notes · v{{next_version}} due {{due}}',
  heading='Two minutes for {{project_name}}',
  blocks=[('if', 'thumb_url', ('img', '{{thumb_url}}', '{{project_name}}, v{{version}}')),
          ('p', '{{editor_name}} sent v{{version}} {{sent}}. Leave your notes by {{notes_by}} and v{{next_version}} still lands on {{due}}.')],
  button=('Review v{{version}}', '{{project_url}}'),
  after=[('small', 'This is the only reminder for v{{version}}.')],
  why='You’re getting this because you’re on {{project_name}}. Turn reminders off in Me › Notifications.'),

 'nudge-editor': dict(
  accent=BLUE,
  subject='{{note_count}} from {{creator_name}} on {{project_name}}',
  preview='v{{next_version}} due {{due}}{{fixed_part}}',
  heading='{{creator_name}}’s notes are in',
  blocks=[('p', '{{note_count}} on v{{version}}. v{{next_version}} is due {{due}}.'),
          ('notes',)],
  button=('Open the notes', '{{project_url}}'),
  after=[('small', 'One email per round of notes, then quiet.')],
  why='You’re getting this because you edit {{project_name}}. Turn these off in Me › Notifications.'),

 'sign-in-code': dict(
  accent=VIOLET,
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
 'first_name': 'Maya', 'project_name': 'Street food tour', 'price': '$85', 'rounds': '3', 'due': '12.4',
 'brief': 'Reels, 30–45 s. Fast cuts, warm grade, captions on. Start on the sizzle.',
 'pay_split': '25% to start · 25% at first cut · 50% on approval',
 'project_url': 'https://duoreels-team.github.io/duoreels-prototype/app-web/', 'email': 'leo@parkcuts.com',
 'settings_url': 'https://duoreels-team.github.io/duoreels-prototype/app-web/?open=notifications',
 'footage': '6 clips · 2.4 GB', 'version': '3', 'next_version': '4', 'sent': 'yesterday',
 'notes_by': '11.25', 'thumb_url': ASSETS + '/img/mr.jpg', 'note_count': '3 notes', 'fixed_part': ' · 2 already fixed',
 'code': '482913',
 'NOTES': [('0:05', 'Hold the hook text one beat longer.'), ('0:12', 'Slow down the coffee pour, hold 2 s longer.'), ('0:31', 'Use this kind of ending shot.')],
}
PER = {
 'welcome-creator': {'email': 'maya@studio.com'},
 'welcome-editor': {'first_name': 'Leo'},
 'welcome-editor-new': {'first_name': 'Leo'},
 'nudge-creator': {'project_name': 'Morning routine', 'due': '11.27', 'email': 'maya@studio.com'},
 'nudge-editor': {'project_name': 'Morning routine', 'due': '11.27'},
 'sign-in-code': {'email': 'maya@studio.com'},
}

e = lambda s: html.escape(s, quote=True)


def block_html(b, accent):
    k = b[0]
    if k == 'if':
        return f'<!--if:{b[1]}-->' + block_html(b[2], accent) + f'<!--endif:{b[1]}-->'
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
        return (f'<img src="{e(b[1])}" width="160" height="213" alt="{e(b[2])}" style="display:block;width:160px;height:213px;object-fit:cover;border-radius:12px;margin:0 0 18px;border:0">')
    raise ValueError(k)


NOTE_TR = (f'<tr><td style="width:56px;padding:10px 0;border-top:1px solid {LINE};font:600 13px/1.4 {MONO};color:{{{{accent}}}};vertical-align:top">{{{{t}}}}</td>'
           f'<td style="padding:10px 0;border-top:1px solid {LINE};font:15px/1.45 {FONT};color:{INK}">{{{{x}}}}</td></tr>')
MORE_TR = f'<tr><td></td><td style="padding:10px 0;border-top:1px solid {LINE};font:14px/1.45 {FONT};color:{META}">{{{{more}}}}</td></tr>'
NOTES_WRAP = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px">{{rows}}</table>'


def notes_rows(notes, more, accent):
    """The note table (max 3 notes + "and N more"). The function builds the same from NOTE_TR / MORE_TR."""
    rows = ''.join(NOTE_TR.replace('{{accent}}', accent).replace('{{t}}', e(t)).replace('{{x}}', e(x)) for t, x in notes)
    if more:
        rows += MORE_TR.replace('{{more}}', e(more))
    return NOTES_WRAP.replace('{{rows}}', rows)


def shell(m):
    a = m['accent']
    body = ''.join(block_html(b, a) for b in m['blocks'])
    btn = ''
    if m['button']:
        label, url = m['button']
        btn = (f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0"><tr><td bgcolor="{a}" style="border-radius:10px;background:{a}">'
               f'<a href="{e(url)}" style="display:inline-block;padding:14px 26px;font:700 16px/1 {FONT};color:#000000;text-decoration:none;border-radius:10px">{e(label)}</a></td></tr></table>')
    after = ''.join(block_html(b, a) for b in m['after'])
    stripe = 'blue' if a == BLUE else 'violet'
    return f'''<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{e(m['subject'])}</title>
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&amp;family=Geist:wght@400;600;700&amp;family=Geist+Mono:wght@600&amp;display=swap" rel="stylesheet">
<style>
  body{{margin:0;padding:0}}
  @media (max-width:620px){{ .wrap{{width:100%!important}} .pad{{padding:24px 20px!important}} h1{{font-size:24px!important}} }}
  :root{{color-scheme:light dark;supported-color-schemes:light dark}}
  @media (prefers-color-scheme:dark){{
    body,.bg{{background:{D_PAGE}!important}} .card{{background:{D_CARD}!important}} .card td{{border-color:{D_LINE}!important}}
    .card p,.card div,.card td,.card h1{{color:{D_INK}!important}}
    .card [style*="color:{META}"]{{color:{D_META}!important}}
    .card [style*="color:{VIOLET}"]{{color:{VIOLET}!important}} .card [style*="color:{BLUE}"]{{color:{BLUE}!important}}
    .card div[style*="color:#000;"]{{color:#000000!important}}
    .card td[style*="solid {VIOLET}"]{{border-left-color:{VIOLET}!important}} .card td[style*="solid {BLUE}"]{{border-left-color:{BLUE}!important}}
    .card td[style*="{SOFT}"],.card table[style*="{SOFT}"]{{background:{D_SOFT}!important}}
    .foot,.foot a{{color:{D_FOOT}!important}}
  }}
  [data-ogsc] .card{{background:{D_CARD}!important}}
  [data-ogsc] .card p,[data-ogsc] .card div,[data-ogsc] .card td,[data-ogsc] .card h1{{color:{D_INK}!important}}
</style>
</head>
<body style="margin:0;padding:0;background:{PAGE}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">{e(m['preview'])}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" bgcolor="{PAGE}" style="background:{PAGE}">
<tr><td align="center" style="padding:24px 12px">
 <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px">
  <tr><td style="padding:0;line-height:0;font-size:0"><img src="{HEADER_BASE}/header-{stripe}.png" width="600" height="69" alt="DUOREELS" style="display:block;width:100%;max-width:600px;height:auto;border:0;font:900 26px/69px {DISP};color:{INK}"></td></tr>
  <tr><td class="card pad" bgcolor="{CARD}" style="background:{CARD};border-radius:0 0 16px 16px;padding:36px 32px 32px">
   <h1 style="margin:0 0 18px;font:700 28px/1.2 {FONT};color:{INK}">{e(m['heading'])}</h1>
   {body}{btn}{after}
  </td></tr>
  <tr><td class="foot" style="padding:20px 32px 8px;font:13px/1.5 {FONT};color:{FOOT}">
   Duoreels · Make the video together.<br>{e(m['why'])}<br>
   <a href="{{{{settings_url}}}}" style="color:{FOOT}">Notification settings</a> · {FOOT_TAIL}
  </td></tr>
 </table>
</td></tr></table>
</body></html>'''


def plain(m):
    out = [m['heading'], '']
    for b in m['blocks']:
        k = b[0]
        if k == 'if':
            continue  # pictures aren't in the text version
        if k in ('p', 'small'): out += [b[1], '']
        elif k == 'rows': out += [f'{a}: {v}' for a, v in b[1]] + ['']
        elif k == 'steps': out += [f'{i}. {t} — {d}' for i, (t, d) in enumerate(b[1], 1)] + ['']
        elif k == 'notes': out += ['{{NOTES_TEXT}}', '']
        elif k == 'code': out += [b[1], '']
        elif k == 'box': out += [f'{b[1]}: {b[2]}', '']
    if m['button']: out += [f'{m["button"][0]}: {m["button"][1]}', '']
    for b in m['after']: out += [b[1], '']
    out += ['—', 'Duoreels · Make the video together.', m['why'], 'Notification settings: {{settings_url}}', FOOT_TAIL]
    return '\n'.join(out) + '\n'


def fill(s, data, accent, is_html):
    if '{{NOTES_TABLE}}' in s:
        s = s.replace('{{NOTES_TABLE}}', notes_rows(data['NOTES'], '', accent))
    if '{{NOTES_TEXT}}' in s:
        s = s.replace('{{NOTES_TEXT}}', '\n'.join(f'{t}  {x}' for t, x in data['NOTES']))
    s = re.sub(r'<!--if:(\w+)-->(.*?)<!--endif:\1-->', lambda mo: mo.group(2) if data.get(mo.group(1)) else '', s, flags=re.S)
    return re.sub(r'\{\{(\w+)\}\}', lambda mo: (e if is_html else str)(data.get(mo.group(1), mo.group(0))), s)


def main():
    os.makedirs(OUT, exist_ok=True)
    preview_dir = os.environ.get('EMAIL_PREVIEW_DIR')
    tpl = {}
    for name, m in EMAILS.items():
        assert '!' not in m['subject'], name
        h, t = shell(m), plain(m)
        if name != 'sign-in-code':
            open(os.path.join(OUT, f'{name}.html'), 'w').write(h)
            open(os.path.join(OUT, f'{name}.txt'), 'w').write(t)
            tpl[name] = {'subject': m['subject'], 'preview': m['preview'], 'html': h, 'text': t, 'accent': m['accent']}
        if preview_dir:
            d = dict(SAMPLE, **PER.get(name, {}))
            os.makedirs(preview_dir, exist_ok=True)
            open(os.path.join(preview_dir, f'{name}.html'), 'w').write(fill(h, d, m['accent'], True))
            open(os.path.join(preview_dir, f'{name}.txt'), 'w').write(fill(t, d, m['accent'], False))
    open(os.path.join(OUT, 'templates.ts'), 'w').write(
        '// Generated by app/scripts/build-emails.py (npm run build:emails). Do not edit by hand.\n'
        'export type Template = { subject: string; preview: string; html: string; text: string; accent: string };\n'
        f'export const TEMPLATES: Record<string, Template> = {json.dumps(tpl, ensure_ascii=False, indent=1)};\n'
        f'export const NOTE_TR = {json.dumps(NOTE_TR)};\n'
        f'export const MORE_TR = {json.dumps(MORE_TR)};\n'
        f'export const NOTES_WRAP = {json.dumps(NOTES_WRAP)};\n')
    # Supabase Auth → Email Templates → Magic Link (Go template: {{ .Token }}, {{ .Email }})
    code = EMAILS['sign-in-code']
    auth = fill(shell(code), {'code': '{{ .Token }}', 'email': '{{ .Email }}', 'settings_url': SAMPLE['settings_url']}, VIOLET, False)
    open(os.path.join(APP, 'supabase', 'templates', 'sign-in-code.html'), 'w').write(auth)
    print('built', len(tpl), 'templates →', os.path.relpath(OUT, APP), '+ supabase/templates/sign-in-code.html')


if __name__ == '__main__':
    main()
