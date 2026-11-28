#!/usr/bin/env python3
"""Stamp every local script/style reference (…?v=…) in the HTML pages with a hash of the file's content,
so a changed asset is never served from a phone's cache under an old version number (28/11/2026: the board
showed the old language button for a day because assets/i18n.js stayed at ?v=11). Run before every deploy:
    python3 scripts/stamp-assets.py
Idempotent: unchanged files keep their stamp."""
import re, glob, hashlib, os, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
pat = re.compile(r'((?:src|href)=")(/?)((?:next/)?(?:assets/[A-Za-z0-9_./-]+|ux|config|adminbar)\.(?:js|css))\?v=[A-Za-z0-9]+(")')
changed = refs = 0
for f in glob.glob('*.html') + glob.glob('next/*.html'):
    s = open(f).read(); base = os.path.dirname(f)
    def rep(m):
        global refs
        lead, slash, path, q = m.groups()
        fs = path if slash else os.path.normpath(os.path.join(base, path))
        if not os.path.exists(fs): return m.group(0)
        refs += 1
        return f'{lead}{slash}{path}?v={hashlib.sha1(open(fs, "rb").read()).hexdigest()[:8]}{q}'
    s2 = pat.sub(rep, s)
    if s2 != s: open(f, 'w').write(s2); changed += 1
print(f'stamped {refs} references, {changed} files changed')
