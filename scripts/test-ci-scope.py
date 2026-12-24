#!/usr/bin/env python3
"""Checks scripts/ci-scope.py and its table. Hosted CI tooling (AWAI-4687)."""
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ci_scope', ROOT / 'scripts/ci-scope.py')
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)
TABLE = json.loads((ROOT / 'scripts/ci-scope.json').read_text())
SHARED = TABLE['native-shared']


def lanes(out, group):
    return [x['lane'] for x in json.loads(out[group])]


def every(table):
    return ci.scope(table, 'merge_group', None)


class Scope(unittest.TestCase):
    def test_every_listed_path_exists(self):
        for name in ('ci', 'native-shared'):
            t = TABLE[name]
            paths = t['always'] + [p for ps in t['jobs'].values() for p in ps]
            for group in t.get('lanes', {}).values():
                for lane in group:
                    paths += lane['scripts'] + lane['paths'].split()
            for p in paths:
                self.assertTrue((ROOT / p).exists(), p)

    def test_other_events_get_everything_even_with_an_unrelated_change(self):
        for event in ('merge_group', 'push', 'schedule', 'workflow_dispatch'):
            out = ci.scope(SHARED, event, ['README.md'])
            self.assertEqual(lanes(out, 'arm64'), ['pq-kat', 'broker', 'wycheproof', 'dom'])
            self.assertEqual(lanes(out, 'x86_base'), ['base-secure-channel', 'base-dom', 'base-owner-c0'])
            self.assertEqual(lanes(out, 'x86_authority'), ['authority-f3'])
            self.assertNotIn('false', out.values())
            self.assertNotIn('false', ci.scope(TABLE['ci'], event, ['README.md']).values())

    def test_unrelated_pull_request_gets_nothing(self):
        out = ci.scope(SHARED, 'pull_request', ['README.md', 'lib/kotoba.webgl/src/a.kotoba', 'lib/kotoba.hataX/a'])
        self.assertEqual(set(out.values()), {'false', '[]'})
        self.assertEqual(set(ci.scope(TABLE['ci'], 'pull_request', ['README.md']).values()), {'false'})

    def test_a_change_selects_its_readers(self):
        out = ci.scope(SHARED, 'pull_request', ['lib/kotoba.domGpu/src/a.kotoba'])
        self.assertEqual((lanes(out, 'arm64'), lanes(out, 'x86_base'), lanes(out, 'x86_authority')), (['dom'], ['base-dom'], []))
        out = ci.scope(SHARED, 'pull_request', ['lib/kotoba.hata/scripts/native_gate.py'])
        self.assertEqual(lanes(out, 'arm64'), ['pq-kat', 'broker', 'wycheproof', 'dom'])
        self.assertEqual(ci.scope(TABLE['ci'], 'pull_request', ['lib/kotoba.sql/src/x'])['native'], 'true')

    def test_unreadable_change_or_changed_ci_gets_everything(self):
        self.assertEqual(ci.scope(SHARED, 'pull_request', None), every(SHARED))
        for p in SHARED['always']:
            self.assertEqual(ci.scope(SHARED, 'pull_request', [p]), every(SHARED))

    def test_changed_files_of_a_merge_commit(self):
        with tempfile.TemporaryDirectory() as d:
            def git(*a):
                subprocess.run(['git', '-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid',
                                '-c', 'commit.gpgsign=false', *a], check=True, capture_output=True)
            git('init', '-q', '-b', 'main')
            (Path(d) / 'lib').mkdir()
            (Path(d) / 'lib/a').write_text('same bytes\n' * 20)
            git('add', '.'); git('commit', '-qm', 'base')
            self.assertIsNone(ci.changed_files(d))  # one parent less than a pull request's merge commit
            git('checkout', '-qb', 'change'); git('mv', 'lib/a', 'moved'); git('commit', '-qm', 'move')
            git('checkout', '-q', 'main'); (Path(d) / 'base-only').write_text('x'); git('add', '.'); git('commit', '-qm', 'main moves on')
            git('merge', '-q', '--no-ff', '-m', 'merge', 'change')
            self.assertEqual(sorted(ci.changed_files(d)), ['lib/a', 'moved'])

    def test_workflows_read_only_outputs_that_exist(self):
        for workflow, table in (('ci', TABLE['ci']), ('native-shared', SHARED)):
            text = (ROOT / f'.github/workflows/{workflow}.yml').read_text()
            used = set(re.findall(r'(?:steps\.scope|needs\.scope|needs\.native-selfhost)\.outputs\.(\w+)', text))
            self.assertEqual(used, set(every(table)))


if __name__ == '__main__':
    unittest.main()
