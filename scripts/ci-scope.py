#!/usr/bin/env python3
"""Hosted CI tooling (AWAI-4687): which jobs of a workflow a pull request can touch.

  python3 -I scripts/ci-scope.py --workflow native-shared --event "$GITHUB_EVENT_NAME" >> "$GITHUB_OUTPUT"

It prints one `name=value` line per output. A job is `true` or `false`; a lane
group is the JSON list for `strategy.matrix.include`. Only the event
`pull_request` leaves anything out, by comparing the merge commit under test
with its first parent (the base branch), so its checkout needs `fetch-depth: 2`.
Every other event, the merge queue included, gets every job. A pull request
whose change cannot be read gets every job too. It selects jobs; it
gives no verdict about native code.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def changed_files(root):
    """The files the pull request changes, or None when that cannot be read."""
    parents = subprocess.run(['git', '-C', str(root), 'rev-list', '--parents', '-n', '1', 'HEAD'],
                             capture_output=True, text=True)
    if parents.returncode != 0 or len(parents.stdout.split()) != 3:
        return None  # not the merge commit GitHub makes for a pull request
    # --no-renames: a file moved out of a directory counts as a change there
    diff = subprocess.run(['git', '-C', str(root), 'diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'],
                          capture_output=True, text=True)
    return [f for f in diff.stdout.split('\0') if f] if diff.returncode == 0 else None


def touches(paths, changed):
    return any(f == p or f.startswith(p + '/') for p in paths for f in changed)


def scope(table, event, changed):
    everything = event != 'pull_request' or changed is None or touches(table['always'], changed)
    out = {job: 'true' if everything or touches(paths, changed) else 'false'
           for job, paths in table.get('jobs', {}).items()}
    for group, lanes in table.get('lanes', {}).items():
        out[group] = json.dumps([{'lane': x['lane'], 'paths': x['paths']} for x in lanes
                                 if everything or touches(x['scripts'] + x['paths'].split(), changed)],
                                separators=(',', ':'))
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--workflow', required=True)
    p.add_argument('--event', required=True)
    a = p.parse_args()
    table = json.loads((ROOT / 'scripts/ci-scope.json').read_text())[a.workflow]
    changed = changed_files(ROOT) if a.event == 'pull_request' else None
    if changed is not None:
        print('changed files: %d' % len(changed), file=sys.stderr)
    for name, value in scope(table, a.event, changed).items():
        print(f'{name}={value}')
        print(f'{name}={value}', file=sys.stderr)


if __name__ == '__main__':
    main()
