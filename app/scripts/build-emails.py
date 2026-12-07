#!/usr/bin/env python3
"""Duoreels product emails → the templates the send-email function uses.

Copy and design are 1:1 with Figma "🟦 Week 11 · Marketing touchpoints" ›
"Step 1 · Product emails · FINAL" (node 10352:18691): dark, stripe header, slanted chips.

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

VIOLET, BLUE = '#8E6CFF', '#3D8BFF'
FOOT_TAIL = 'hello@duoreels.com'

# Blocks: ('p', text) · ('rows', [(label, value)…]) · ('steps', [(title, text)…]) · ('notes',)
# ('code', text) · ('box', title, text) · ('img', url, alt) · ('small', text) · ('if', key, block)
EMAILS = {
 'invite': dict(
  accent=BLUE,
  subject='{{creator_name}} added you to {{project_name}}',
  preview='{{price}} · {{rounds}} rounds · first cut due {{due}}. The footage is waiting.',
  tag='New project',
  heading='{{creator_name}} added you to {{project_name}}',
  blocks=[('p', 'Hi {{editor_first}}, {{creator_full}} wants you to edit this one on Duoreels.'),
          ('rows', [('Brief', '{{brief}}'), ('Price', '{{price}}', 'big'), ('Rounds', '{{rounds}}', 'big'),
                    ('First cut', 'due {{due}}'), ('Paid', '{{pay_split}}')])],
  button=('Open the project', '{{project_url}}'),
  after=[('small', 'The link signs you in and opens the project. Nothing to fill in.')],
  why='You’re getting this because {{creator_full}} added {{email}} to a project on Duoreels.'),

 'welcome-creator': dict(
  accent=VIOLET,
  subject='Your first project takes two minutes',
  preview='Add footage, invite your editor, leave notes on the frame.',
  tag='Welcome',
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
  tag='Footage ready',
  heading='You’re in, {{first_name}}.',
  blocks=[('p', 'You’re on {{project_name}} with {{creator_full}}. Here’s where you are:'),
          ('rows', [('Project', '{{project_name}}'), ('Creator', '{{creator_full}}'),
                    ('First cut', 'due {{due}}'), ('Footage', '{{footage}}')]),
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
  tag='Welcome',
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
  tag='v{{version}} to review',
  heading='Two minutes for {{project_name}}',
  blocks=[('if', 'thumb_url', ('thumb', '{{thumb_url}}', 'v{{version}}')),
          ('p', '{{editor_name}} sent v{{version}} {{sent}}. Leave your notes by {{notes_by}} and v{{next_version}} still lands on {{due}}.')],
  button=('Review v{{version}}', '{{project_url}}'),
  after=[('small', 'This is the only reminder for v{{version}}.')],
  why='You’re getting this because you’re on {{project_name}}. Turn reminders off in Me › Notifications.'),

 'nudge-editor': dict(
  accent=BLUE,
  subject='{{note_count}} from {{creator_name}} on {{project_name}}',
  preview='v{{next_version}} due {{due}}{{fixed_part}}',
  tag='{{note_tag}}',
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
 'notes_by': '11.25', 'thumb_url': ASSETS + '/img/mr.jpg', 'note_count': '3 notes', 'note_tag': '3 new notes', 'fixed_part': ' · 2 already fixed',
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


# ── The dark design (Figma "Step 1 · Product emails · FINAL", 10352:18691) ──────────────
# Desktop 600 and phone 375 (≤480 px media query). Stripe header + chip ends are images in the repo
# root's emails/assets/sign-in/ (scripts/email-art.py, GitHub Pages); all words are real text.
ART = 'https://duoreels-team.github.io/duoreels-prototype/emails/assets/sign-in'
DSP = "'Big Shoulders Display',Impact,'Arial Narrow Bold','Arial Narrow',sans-serif"
TXT = "Geist,-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif"
MONO_D = "'Geist Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
# Week 12: the page around the email follows the mail app — light grey in light mode, dark grey in dark mode.
PAGE_LIGHT, PAGE_DARK = '#E9E9EE', '#1A1A1D'
K_PAGE, K_CARD, K_CTRL, K_NOTE, K_BODY, K_META, K_FOOT = '#0B0B0D', '#1C1C1E', '#2C2C30', '#26262A', '#E4E4EA', '#A1A1AA', '#6A6A72'

# Gmail's iPhone app in dark mode recolours every colour in an email (dark cards turn light, white text
# turns black) but never images. So: every background is also a tiny image of that colour (BG), lines
# are 1 px image rows (LINE), and light text sits in two spans that Gmail's recolouring cancels out (T;
# CSS gw1/gw2 below, only Gmail matches "u + .body"). Black text on chips/buttons can't be protected.
BG = lambda c: f'background-color:{c};background-image:url({ART}/bg-{c[1:].lower()}.png);background-repeat:repeat;'
T = lambda t: f'<span class="gw1"><span class="gw2">{t}</span></span>'
LINE = lambda span=1: f'<tr><td colspan="{span}" height="1" style="height:1px;padding:0;font-size:0;line-height:1px;{BG(K_CTRL)}">&nbsp;</td></tr>'


def chip(text, color, h, size, track, fg, lean, pad, cls='ch'):
    """Slanted chip: left end · colour with the text · right end (fits any text)."""
    c = color.lstrip('#').lower()
    end = lambda side: (f'<td class="{cls}e" width="{lean}" style="width:{lean}px;padding:0;line-height:0;font-size:0;vertical-align:top">'
                        f'<img class="{cls}i" src="{ART}/cap-{side}-{h}-{c}.png" width="{lean}" height="{h}" alt="" style="display:block;width:{lean}px;height:{h}px;border:0"></td>')
    mid = (f'<td class="{cls}m" bgcolor="{color}" style="{BG(color)}height:{h}px;padding:0 {pad}px;font:900 {size}px/{h}px {DSP};'
           f'letter-spacing:{track}px;color:{fg};text-transform:uppercase;white-space:nowrap;mso-line-height-rule:exactly">{text}</td>')
    return f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>{end("l")}{mid}{end("r")}</tr></table>'


def stack(items, gap):
    """Children one under the other with `gap` px between (email-safe flex column)."""
    return ('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
            + ''.join(f'<tr><td style="padding:{0 if i == 0 else gap}px 0 0">{x}</td></tr>' for i, x in enumerate(items)) + '</table>')


def block_html(b, accent):
    k = b[0]
    if k == 'if':
        return f'<!--if:{b[1]}-->' + block_html(b[2], accent) + f'<!--endif:{b[1]}-->'
    if k == 'p':
        return f'<p style="margin:0;font:16px/26px {TXT};color:{K_BODY}">{T(e(b[1]))}</p>'
    if k == 'small':
        return f'<p style="margin:0;font:14px/23px {TXT};color:{K_META}">{T(e(b[1]))}</p>'
    if k == 'rows':
        out = ''
        for i, r in enumerate(b[1]):
            out += '' if i == 0 else LINE(2)
            line = ''
            val = (f'font:900 30px/36px {DSP};color:#FFFFFF' if len(r) > 2 else f'font:600 15px/24px {TXT};color:#FFFFFF')
            out += (f'<tr><td class="lab" width="132" style="width:132px;padding:16px 12px 16px 0;{line}font:500 12px/16px {MONO_D};letter-spacing:1.2px;'
                    f'text-transform:uppercase;color:{K_META};vertical-align:middle">{T(e(r[0]))}</td>'
                    f'<td style="padding:16px 0;{line}{val};vertical-align:middle">{T(e(r[1]))}</td></tr>')
        return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">{out}</table>'
    if k == 'steps':
        # Week 12: a step bar (01 in the accent = where you are, then grey) over each step;
        # three columns on a computer, stacked on a phone (fluid inline-blocks, ghost table for Outlook).
        cols = []
        for i, (t, d) in enumerate(b[1], 1):
            bar = accent if i == 1 else K_CTRL
            cols.append(f'<div class="step" style="display:inline-block;vertical-align:top;width:100%;max-width:208px;padding:0 0 24px">'
                        f'<div style="padding-right:16px">'
                        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="4" style="height:4px;padding:0;font-size:0;line-height:4px;{BG(bar)}border-radius:2px">&nbsp;</td></tr></table>'
                        f'<div style="padding-top:14px;font:900 28px/28px {DSP};color:{accent if i == 1 else K_META}">{i:02d}</div>'
                        f'<div style="padding-top:8px;font:600 16px/24px {TXT};color:#FFFFFF">{T(e(t))}</div>'
                        f'<div style="padding-top:4px;font:14px/22px {TXT};color:{K_META}">{T(e(d))}</div></div></div>')
        ghost = '<!--[if mso]></td><td width="208" valign="top"><![endif]-->'
        return ('<div style="font-size:0;line-height:0;margin-bottom:-24px"><!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="208" valign="top"><![endif]-->'
                + ghost.join(cols) + '<!--[if mso]></td></tr></table><![endif]--></div>')
    if k == 'box':
        return stack([chip(T(e(b[1])), K_CTRL, 26, 16, 0.96, '#FFFFFF', 7, 7, 'bx'),
                      f'<p style="margin:0;font:14px/23px {TXT};color:{K_META}">{T(e(b[2]))}</p>'], 15)
    if k == 'notes':
        return '{{NOTES_TABLE}}'
    if k == 'thumb':
        u = e(b[1])
        return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="150" height="206" valign="top" background="{u}" bgcolor="{K_CTRL}" '
                f'style="width:150px;height:206px;padding:10px;border-radius:12px;background-color:{K_CTRL};background-image:url({u});background-size:cover;background-position:center;background-repeat:no-repeat">'
                + chip(e(b[2]), VIOLET, 28, 18, 1.08, '#000000', 8, 4, 'vr') + '</td></tr></table>')
    raise ValueError(k)


# One note (nudge · editor): grey row, blue time chip, the note. The function fills {{t}} / {{x}}.
NOTE_TR = ('<tr><td class="nt" style="padding:0 0 15px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + K_NOTE + '" '
           'style="' + BG(K_NOTE) + 'border-radius:12px;border-collapse:separate"><tr>'
           '<td width="1" style="padding:14px 14px 14px 14px;vertical-align:middle">' + chip('{{t}}', BLUE, 28, 18, 1.08, '#000000', 8, 4, 'tm') + '</td>'
           '<td style="padding:14px 16px 14px 0;vertical-align:middle;font:15px/24px ' + TXT + ';color:#FFFFFF">' + T('{{x}}') + '</td></tr></table></td></tr>')
MORE_TR = '<tr><td style="padding:0 0 15px;font:14px/23px ' + TXT + ';color:' + K_META + '">' + T('{{more}}') + '</td></tr>'
NOTES_WRAP = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:-15px">{{rows}}</table>'


def notes_rows(notes, more, accent):
    """The note list (max 3 notes + "and N more"). The function builds the same from NOTE_TR / MORE_TR."""
    rows = ''.join(NOTE_TR.replace('{{t}}', e(t)).replace('{{x}}', e(x)) for t, x in notes)
    if more:
        rows += MORE_TR.replace('{{more}}', e(more))
    return NOTES_WRAP.replace('{{rows}}', rows)


def shell(m):
    a = m['accent']
    blue = a == BLUE
    hd, hd_phone = (f'{ART}/header-720-blue-tall.png', f'{ART}/header-351-blue-tall.png') if blue else (f'{ART}/header-720-tall.png', f'{ART}/header-351-tall.png')
    # Week 12: clear levels — intro text on black, details (rows) in their own grey card,
    # steps on black with a step bar, "Who sees what" as a quiet note. One card never holds it all.
    def card(x):
        return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{K_CARD}" style="{BG(K_CARD)}border-radius:16px;border-collapse:separate">'
                f'<tr><td class="card" style="padding:12px 28px">{x}</td></tr></table>')
    body = []
    for blk in m['blocks']:
        kind = blk[0] if blk[0] != 'if' else blk[2][0]
        h = block_html(blk, a)
        body.append(card(h) if kind == 'rows' else h)
    if m['button']:
        label, url = m['button']
        body.append(f'<table class="btt" role="presentation" cellpadding="0" cellspacing="0" border="0" style="min-width:300px"><tr><td class="bt" align="center" bgcolor="{a}" style="{BG(a)}border-radius:12px">'
                    f'<a href="{e(url)}" style="display:block;height:56px;padding:0 44px;font:900 22px/56px {DSP};letter-spacing:0.6px;color:#000000;text-decoration:none;text-transform:uppercase;text-align:center;border-radius:12px;mso-line-height-rule:exactly">{e(label)}</a></td></tr></table>')
    body += [block_html(b, a) for b in m['after']]
    tag = chip(e(m['tag']), a, 32, 20, 1.2, '#000000', 9, 8, 'tg')
    return f"""<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{e(m['subject'])}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&amp;family=Geist:wght@400;600&amp;family=Geist+Mono:wght@500&amp;display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;supported-color-schemes:light dark}}
@media (prefers-color-scheme:dark){{body,.page{{background:{PAGE_DARK} !important}}}}
[data-ogsc] .page,[data-ogsb] .page{{background:{PAGE_DARK} !important}}
body{{margin:0;padding:0;background:{PAGE_LIGHT}}}
a{{color:{K_META};text-decoration:none}}
u + .body .gw1{{background:#000;mix-blend-mode:screen;display:inline-block;vertical-align:top}}
u + .body .gw2{{background:#000;mix-blend-mode:difference;display:block}}
u + .body .hw{{line-height:78px;margin:-10px 0}}
@media (max-width:480px){{
  u + .body .hw{{line-height:53px !important;margin:-7.5px 0 !important}}
  .outer{{padding:12px !important}}
  .hd{{height:220px !important;background-image:url({hd_phone}) !important;background-size:351px 340px !important}}
  .hdin{{padding:20px 20px 24px !important}}
  .wm{{font-size:26px !important;line-height:31px !important}}
  .tgw{{padding-top:45px !important}}
  .tge,.tgi{{width:8px !important;height:30px !important}}
  .tgm{{height:30px !important;font-size:18px !important;line-height:30px !important;letter-spacing:1.08px !important}}
  .h1{{font-size:42px !important;line-height:38px !important;padding-top:12px !important}}
  .bd{{padding:16px 20px 36px !important}}
  .card{{padding:8px 18px !important}}
  .lab{{width:96px !important}}
  .step{{max-width:none !important}}
  .ft{{padding:20px 20px 28px !important}}
  .btt{{width:100% !important;min-width:0 !important}}
  .bt a{{height:52px !important;font-size:20px !important;line-height:52px !important;padding:0 !important}}
}}
@media (min-width:481px) and (max-width:700px){{
  .bd{{padding:20px 28px 36px !important}}
  .hdin{{padding:28px 28px 26px !important}}
}}
</style>
</head>
<body class="body" style="margin:0;padding:0;background:{PAGE_LIGHT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">{e(m['preview'])}&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;</div>
<table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{PAGE_LIGHT}" style="background-color:{PAGE_LIGHT}">
<tr><td class="outer" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="720" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="max-width:720px;width:100%;{BG('#000000')}border-radius:16px;overflow:hidden;border-collapse:separate">
<tr><td class="hd" height="290" valign="top" background="{hd}" bgcolor="#000000" style="height:290px;padding:0;background-color:#000000;background-image:url({hd});background-position:left top;background-size:720px 440px;background-repeat:no-repeat;border-radius:16px 16px 0 0">
<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:720px;height:290px"><v:fill type="frame" src="{hd}" color="#000000"/><v:textbox inset="0,0,0,0" style="mso-fit-shape-to-text:true"><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="hdin" style="padding:32px 48px 28px">
<div class="wm" style="font:900 32px/38px {DSP};color:#FFFFFF">{T('DUOREELS')}</div>
<div class="tgw" style="padding-top:56px">{tag}</div>
<div class="h1" role="heading" aria-level="1" style="padding-top:16px;font:900 64px/58px {DSP};color:#FFFFFF;text-transform:uppercase;mso-line-height-rule:exactly"><!--hw-->{e(m['heading'])}<!--/hw--></div>
</td></tr></table>
<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->
</td></tr>
<tr><td class="bd" style="padding:20px 48px 44px">{stack(body, 28)}</td></tr>
{LINE()}
<tr><td class="ft" style="padding:24px 48px 32px">
<div style="font:900 18px/22px {DSP};color:{K_FOOT}">{T('DUOREELS')}</div>
<div style="padding-top:6px;font:13px/20px {TXT};color:{K_META}">{T(e(m['why']))}</div>
<div style="padding-top:6px;font:13px/20px {TXT};color:{K_META}">{T(f'<a href="{{{{settings_url}}}}" style="color:{K_META};text-decoration:none">Notification settings</a> · {FOOT_TAIL}')}</div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
"""


def plain(m):
    out = [m['heading'], '']
    for b in m['blocks']:
        k = b[0]
        if k == 'if':
            continue  # pictures aren't in the text version
        if k in ('p', 'small'): out += [b[1], '']
        elif k == 'rows': out += [f'{r[0]}: {r[1]}' for r in b[1]] + ['']
        elif k == 'steps': out += [f'{i}. {t} — {d}' for i, (t, d) in enumerate(b[1], 1)] + ['']
        elif k == 'notes': out += ['{{NOTES_TEXT}}', '']
        elif k == 'code': out += [b[1], '']
        elif k == 'box': out += [f'{b[1]}: {b[2]}', '']
    if m['button']: out += [f'{m["button"][0]}: {m["button"][1]}', '']
    for b in m['after']: out += [b[1], '']
    out += ['—', 'Duoreels · Make the video together.', m['why'], 'Notification settings: {{settings_url}}', FOOT_TAIL]
    return '\n'.join(out) + '\n'


HW = '<span class="gw1 hw"><span class="gw2">{w}</span></span>'


def headline_words(s):
    """<!--hw-->Maya added you…<!--/hw--> → one protected box per word (send-email does the same)."""
    return re.sub(r'<!--hw-->(.*?)<!--/hw-->', lambda mo: ' '.join(HW.replace('{w}', w) for w in mo.group(1).split()), s, flags=re.S)


def fill(s, data, accent, is_html):
    if '{{NOTES_TABLE}}' in s:
        s = s.replace('{{NOTES_TABLE}}', notes_rows(data['NOTES'], '', accent))
    if '{{NOTES_TEXT}}' in s:
        s = s.replace('{{NOTES_TEXT}}', '\n'.join(f'{t}  {x}' for t, x in data['NOTES']))
    s = re.sub(r'<!--if:(\w+)-->(.*?)<!--endif:\1-->', lambda mo: mo.group(2) if data.get(mo.group(1)) else '', s, flags=re.S)
    s = re.sub(r'\{\{(\w+)\}\}', lambda mo: (e if is_html else str)(data.get(mo.group(1), mo.group(0))), s)
    return headline_words(s) if is_html else s


# ── Sign-in code: its own dark design (Figma 10352:19324 "Email · Sign-in code") ──────
# Desktop 600 (10352:19346) and phone 375 (10352:19401, used at ≤480 px). Images come from
# scripts/email-art.py → repo root emails/assets/sign-in/ (GitHub Pages). Text stays real text.
SIGNIN_ART = 'https://duoreels-team.github.io/duoreels-prototype/emails/assets/sign-in'
S_DISP = "'Big Shoulders Display',Impact,'Arial Narrow Bold','Arial Narrow',sans-serif"
S_FONT = "Geist,-apple-system,BlinkMacSystemFont,Helvetica,Arial,sans-serif"
S_PAGE, S_CARD, S_BOX, S_BODY, S_LINE, S_FOOT, S_META = '#0B0B0D', '#1C1C1E', '#2C2C30', '#E4E4EA', '#2C2C30', '#5A5A62', '#8A8A92'


def signin_html(digits, email, preview):
    """digits: 6 strings (one per box). email/preview: text or Supabase template tags."""
    W = lambda t: f'<span class="gw1"><span class="gw2">{t}</span></span>'   # stays white in Gmail iOS dark
    def box(dg, last):
        cell = (f'<td class="dg" width="68" height="72" align="center" valign="middle" background="{SIGNIN_ART}/slant-68.png" bgcolor="{S_BOX}" '
                f'style="width:68px;height:72px;padding:0;background-color:{S_BOX};background-image:url({SIGNIN_ART}/slant-68.png);background-position:center;background-size:70px 74px;background-repeat:no-repeat;'
                f'font:900 46px/72px {S_DISP};letter-spacing:2.76px;color:#FFFFFF;text-align:center;mso-line-height-rule:exactly">{W(dg)}</td>')
        return cell + ('' if last else '<td class="gap" width="8" style="width:8px;font-size:0;line-height:0">&nbsp;</td>')
    boxes = ''.join(box(d, i == len(digits) - 1) for i, d in enumerate(digits))
    hd = f'{SIGNIN_ART}/header-600.png'
    p = f'margin:0;font:16px/1.62 {S_FONT};color:{S_BODY}'
    return f'''<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Your Duoreels sign-in code</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@900&amp;family=Geist:wght@400&amp;display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;supported-color-schemes:light dark}}
@media (prefers-color-scheme:dark){{body,.page{{background:{PAGE_DARK} !important}}}}
[data-ogsc] .page,[data-ogsb] .page{{background:{PAGE_DARK} !important}}
body{{margin:0;padding:0;background:{PAGE_LIGHT}}}
a{{color:{S_META};text-decoration:none}}
/* Gmail iOS dark mode: keep white text white */
u + .body .gw1{{background:#000;mix-blend-mode:screen;display:inline-block}}
u + .body .gw2{{background:#000;mix-blend-mode:difference;display:inline-block}}
@media (max-width:480px){{
  .outer{{padding:12px !important}}
  .hd{{height:220px !important;background-image:url({SIGNIN_ART}/header-351.png) !important;background-size:351px 220px !important}}
  .hdin{{padding:20px 20px 0 !important}}
  .wm{{font-size:26px !important}}
  .h1{{font-size:42px !important;padding-top:45px !important}}
  .bd{{padding:16px 20px 36px !important}}
  .card{{padding:24px 18px !important}}
  .dg{{width:41px !important;height:48px !important;font-size:30px !important;line-height:48px !important;letter-spacing:1.8px !important;background-image:url({SIGNIN_ART}/slant-41.png) !important;background-size:43px 50px !important}}
  .gap{{width:2px !important}}
  .ft{{padding:20px 20px 28px !important}}
}}
</style>
</head>
<body class="body" style="margin:0;padding:0;background:{PAGE_LIGHT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">{preview}&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;&#8202;&zwnj;&nbsp;</div>
<table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{PAGE_LIGHT}" style="background-color:{PAGE_LIGHT}">
<tr><td class="outer" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="max-width:600px;width:100%;background:#000000;background-image:linear-gradient(#000,#000);border-radius:16px;overflow:hidden;border-collapse:separate">
<tr><td class="hd" height="250" valign="top" background="{hd}" bgcolor="#000000" style="height:250px;padding:0;background-color:#000000;background-image:url({hd});background-position:left top;background-size:600px 250px;background-repeat:no-repeat;border-radius:16px 16px 0 0">
<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:600px;height:250px"><v:fill type="frame" src="{hd}" color="#000000"/><v:textbox inset="0,0,0,0"><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="hdin" style="padding:26px 36px 0">
<div class="wm" style="font:900 30px/1.2 {S_DISP};color:#FFFFFF;letter-spacing:0">{W('DUOREELS')}</div>
<div class="h1" role="heading" aria-level="1" style="padding-top:46px;font:900 54px/0.9 {S_DISP};color:#FFFFFF;mso-line-height-rule:exactly">{W('YOUR SIGN-IN CODE')}</div>
</td></tr></table>
<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->
</td></tr>
<tr><td class="bd" style="padding:16px 36px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{S_CARD}" style="background:{S_CARD};background-image:linear-gradient({S_CARD},{S_CARD});border-radius:16px;border-collapse:separate">
<tr><td class="card" style="padding:32px 28px">
<p style="{p}">Type this code in the app to sign in.</p>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:26px auto"><tr>{boxes}</tr></table>
<p style="{p}">It works for 10 minutes. Didn’t ask for it? Ignore this email and nothing changes.</p>
</td></tr></table>
</td></tr>
<tr><td class="ft" style="padding:20px 36px 28px;border-top:1px solid {S_LINE}">
<div style="font:900 18px/1.2 {S_DISP};color:{S_FOOT}">DUOREELS</div>
<div style="padding-top:6px;font:13px/1.5 {S_FONT};color:{S_META}">You’re getting this because someone typed <span style="color:{S_META}">{email}</span> into Duoreels.</div>
<div style="padding-top:6px;font:13px/1.5 {S_FONT};color:{S_META}"><a href="{SAMPLE['settings_url']}" style="color:{S_META};text-decoration:none">Notification settings</a> · hello@duoreels.com</div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>
'''


def main():
    os.makedirs(OUT, exist_ok=True)
    preview_dir = os.environ.get('EMAIL_PREVIEW_DIR')
    tpl = {}
    sample = signin_html(list(SAMPLE['code']), 'maya@studio.com', SAMPLE['code'] + ' · it works for 10 minutes.')
    global SIGNIN_SAMPLE_MAIL
    SIGNIN_SAMPLE_MAIL = {'subject': '[Test] Your Duoreels sign-in code', 'html': sample,
                          'text': 'Type this code in the app to sign in.\n\n482913\n\nIt works for 10 minutes. Didn’t ask for it? Ignore this email and nothing changes.\n\nDuoreels · hello@duoreels.com\n'}
    global SAMPLES_MAIL
    SAMPLES_MAIL = {}
    for name, m in EMAILS.items():
        assert '!' not in m['subject'], name
        if name != 'sign-in-code':
            d = dict(SAMPLE, **PER.get(name, {}))
            SAMPLES_MAIL[name] = {'subject': '[Test] ' + fill(m['subject'], d, m['accent'], False),
                                  'html': fill(shell(m), d, m['accent'], True), 'text': fill(plain(m), d, m['accent'], False)}
        h, t = (shell(m) if name != 'sign-in-code' else ''), plain(m)
        if name != 'sign-in-code':
            open(os.path.join(OUT, f'{name}.html'), 'w').write(h)
            open(os.path.join(OUT, f'{name}.txt'), 'w').write(t)
            tpl[name] = {'subject': m['subject'], 'preview': m['preview'], 'html': h, 'text': t, 'accent': m['accent']}
        if preview_dir:
            d = dict(SAMPLE, **PER.get(name, {}))
            os.makedirs(preview_dir, exist_ok=True)
            if h:
                open(os.path.join(preview_dir, f'{name}.html'), 'w').write(fill(h, d, m['accent'], True))
            open(os.path.join(preview_dir, f'{name}.txt'), 'w').write(fill(t, d, m['accent'], False))
    open(os.path.join(OUT, 'templates.ts'), 'w').write(
        '// Generated by app/scripts/build-emails.py (npm run build:emails). Do not edit by hand.\n'
        'export type Template = { subject: string; preview: string; html: string; text: string; accent: string };\n'
        f'export const TEMPLATES: Record<string, Template> = {json.dumps(tpl, ensure_ascii=False, indent=1)};\n'
        f'export const NOTE_TR = {json.dumps(NOTE_TR)};\n'
        f'export const MORE_TR = {json.dumps(MORE_TR)};\n'
        f'export const NOTES_WRAP = {json.dumps(NOTES_WRAP)};\n'
        f'export const HEADLINE_WORD = {json.dumps(HW)};\n'
        '// The new sign-in code email with sample code 482913 (event test-sign-in: a preview before it goes live).\n'
        f'export const SIGNIN_SAMPLE = {json.dumps(SIGNIN_SAMPLE_MAIL, ensure_ascii=False)};\n'
        '// Every product email filled with the sample data (event test-email: a preview in your inbox).\n'
        f'export const SAMPLES: Record<string, {{ subject: string; html: string; text: string }}> = {json.dumps(SAMPLES_MAIL, ensure_ascii=False)};\n')
    # Supabase Auth → Email Templates → Magic Link (Go template: {{ .Token }}, {{ .Email }})
    # Go templates can slice a string: {{ slice .Token 0 1 }} is the first digit (OTP length must stay 6).
    auth = signin_html([f'{{{{ slice .Token {i} {i + 1} }}}}' for i in range(6)], '{{ .Email }}', '{{ .Token }} · it works for 10 minutes.')
    open(os.path.join(APP, 'supabase', 'templates', 'sign-in-code.html'), 'w').write(auth)
    # Backup: the whole code in one box, in case Supabase ever refuses `slice`.
    one = signin_html(['{{ .Token }}'], '{{ .Email }}', '{{ .Token }} · it works for 10 minutes.').replace(
        'width="68" height="72"', 'height="72"').replace('width:68px;height:72px', 'height:72px;padding:0 24px')
    one = re.sub(r' background="[^"]*slant-68.png"|background-image:url\([^)]*slant-68.png\);', '', one)
    open(os.path.join(APP, 'supabase', 'templates', 'sign-in-code-one-box.html'), 'w').write(one)
    # Preview with the sample code, in the repo root's emails/ (GitHub Pages).
    open(os.path.join(os.path.dirname(APP), 'emails', 'sign-in-code.html'), 'w').write(sample)
    if preview_dir:
        open(os.path.join(preview_dir, 'sign-in-code.html'), 'w').write(sample)
    print('built', len(tpl), 'templates →', os.path.relpath(OUT, APP), '+ supabase/templates/sign-in-code.html + ../emails/sign-in-code.html')


if __name__ == '__main__':
    main()
