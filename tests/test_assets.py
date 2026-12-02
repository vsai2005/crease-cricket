"""CPU-only file and Colab queue tests. No browser, credentials, or remote runtimes."""

from argparse import Namespace
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))

import colab_jobs
from validate_assets import AssetError, file_record, inspect_asset, verify_manifest


def triangle_data(indices=(0, 1, 2)):
    vertices = (0, 0, 0, 1, 0, 0, 0, 1, 0)
    raw = struct.pack('<9f3H', *vertices, *indices)
    document = {
        'asset': {'version': '2.0'},
        'buffers': [{'byteLength': len(raw)}],
        'bufferViews': [{'buffer': 0, 'byteLength': 36}, {'buffer': 0, 'byteOffset': 36, 'byteLength': 6}],
        'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3'},
                      {'bufferView': 1, 'componentType': 5123, 'count': 3, 'type': 'SCALAR'}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
        'nodes': [{'mesh': 0}, {'mesh': 0}],
    }
    return document, raw


def glb(document, raw=None):
    encoded = json.dumps(document).encode('ascii')
    encoded += b' ' * (-len(encoded) % 4)
    chunks = struct.pack('<I4s', len(encoded), b'JSON') + encoded
    if raw is not None:
        padded = raw + b'\0' * (-len(raw) % 4)
        chunks += struct.pack('<I4s', len(padded), b'BIN\0') + padded
    return struct.pack('<4sII', b'glTF', 2, len(chunks) + 12) + chunks


class AssetTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.asset = self.root / 'triangle.glb'

    def test_triangle_count_distinguishes_meshes_from_node_instances(self):
        self.asset.write_bytes(glb(*triangle_data()))
        metrics = inspect_asset(self.asset)
        self.assertEqual(metrics['triangles'], 1)
        self.assertEqual(metrics['node_triangles'], 2)
        self.assertEqual(metrics['external_files'], [])

    def test_glb_length_corrupt_buffers_and_bad_triangle_indices_are_rejected(self):
        valid = glb(*triangle_data())
        self.asset.write_bytes(valid[:-1])
        with self.assertRaisesRegex(AssetError, 'header length'):
            inspect_asset(self.asset)
        document, raw = triangle_data()
        document['bufferViews'][1]['byteLength'] = 60
        self.asset.write_bytes(glb(document, raw))
        with self.assertRaisesRegex(AssetError, 'overflows its buffer'):
            inspect_asset(self.asset)
        self.asset.write_bytes(glb(*triangle_data((0, 1, 3))))
        with self.assertRaisesRegex(AssetError, 'outside its POSITION'):
            inspect_asset(self.asset)

    def test_external_dependencies_are_local_explicit_and_complete(self):
        document, raw = triangle_data()
        document['buffers'][0]['uri'] = 'triangle.bin'
        self.asset.write_bytes(glb(document))
        with self.assertRaisesRegex(AssetError, 'external dependency'):
            inspect_asset(self.asset)
        original = self.root / 'triangle.gltf'
        original.write_text(json.dumps(document), encoding='utf-8')
        with self.assertRaisesRegex(AssetError, 'Missing asset'):
            inspect_asset(original, allow_external=True)
        (self.root / 'triangle.bin').write_bytes(raw)
        self.assertEqual(inspect_asset(original, allow_external=True)['external_files'], ['triangle.bin'])
        for uri, error in [('https://example.invalid/asset.bin', 'local dependency'),
                           ('%2E%2E/asset.bin', 'escapes its folder')]:
            document['buffers'][0]['uri'] = uri
            original.write_text(json.dumps(document), encoding='utf-8')
            with self.assertRaisesRegex(AssetError, error):
                inspect_asset(original, allow_external=True)

    def test_manifest_identifies_same_length_tampering(self):
        self.asset.write_bytes(glb(*triangle_data()))
        manifest = self.root / 'manifest.json'
        record = {
            **file_record(self.asset, self.root), 'asset_id': 'triangle', 'category': 'fixture',
            'author': 'CREASE project', 'license': 'Original', 'source_url': 'local fixture',
            'modifications': 'None', 'status': 'test fixture', 'statistics': inspect_asset(self.asset),
        }
        manifest.write_text(json.dumps([record]), encoding='utf-8')
        self.assertEqual(verify_manifest(manifest, self.root), 1)
        self.asset.write_bytes(glb(*triangle_data((0, 2, 1))))
        with self.assertRaisesRegex(AssetError, 'Wrong SHA-256'):
            verify_manifest(manifest, self.root)

    def test_project_manifest_and_preserved_skinned_character(self):
        manifest = ROOT / 'assets/manifest.json'
        self.assertGreaterEqual(verify_manifest(manifest, ROOT), 6)
        base = inspect_asset(ROOT / 'public/assets/quaternius_base.glb')
        self.assertEqual((base['skins'], base['joints'], base['weighted_primitives'], base['triangles']), (1, 65, 3, 14318))
        self.assertEqual(base['external_files'], [])


class FakeColab:
    def __init__(self, balances):
        self.balances = iter(balances)
        self.calls = []

    def ensure_supported(self):
        pass

    def balance(self):
        self.calls.append(('usage',))
        balance = next(self.balances)
        if isinstance(balance, Exception):
            raise balance
        return balance

    def command(self, *arguments, timeout=45):
        self.calls.append(arguments)
        if arguments[0] == 'download':
            Path(arguments[-1]).write_bytes(glb(*triangle_data()))
        return 'simulated subprocess output'


class ColabQueueTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.processing = self.root / 'assets/processing'
        self.script = self.root / 'job.py'
        self.script.write_text('pass\n', encoding='utf-8')
        parameters = patch.multiple(colab_jobs, ROOT=self.root, PROCESSING=self.processing)
        parameters.start()
        self.addCleanup(parameters.stop)
        self.db = colab_jobs.connect(self.processing / 'test.sqlite3')
        self.addCleanup(self.db.close)

    def job(self, estimate='2.00', output=False):
        return colab_jobs.prepare_job(Namespace(
            category='stadium', script=self.script, estimate=estimate, accelerator='T4',
            max_seconds=30, justification='Offline test fixture only',
            output=('/content/fixture.glb', str(self.processing / 'fixture.glb')) if output else None,
        ))

    def test_official_usage_format_requires_a_known_idle_account(self):
        sample = 'Current balance: 19.51 compute units\nUsage rate: 0.00/hr\nActive assignments: 0\n'
        self.assertEqual(colab_jobs.parse_usage(sample), 1951)
        for value in ('unknown', sample.replace('0.00/hr', '0.01/hr'), sample.replace('assignments: 0', 'assignments: 1')):
            with self.assertRaises(colab_jobs.Blocked):
                colab_jobs.parse_usage(value)

    def test_monthly_budget_and_single_claim_are_persistent(self):
        colab_jobs.enqueue(self.db, self.job('30.00'))
        colab_jobs.enqueue(self.db, self.job('20.00'))
        with self.assertRaisesRegex(colab_jobs.Blocked, 'ceiling'):
            colab_jobs.enqueue(self.db, self.job('0.01'))
        colab_jobs.claim(self.db)
        other = colab_jobs.connect(self.processing / 'test.sqlite3')
        self.addCleanup(other.close)
        with self.assertRaisesRegex(colab_jobs.Blocked, 'existing job'):
            colab_jobs.claim(other)

    def test_unknown_balance_requeues_job_without_attempting_provision(self):
        colab_jobs.enqueue(self.db, self.job())
        client = FakeColab([colab_jobs.Blocked('Account balance is unknown')])
        with self.assertRaisesRegex(colab_jobs.Blocked, 'unknown'):
            colab_jobs.dispatch(self.db, client)
        self.assertEqual(client.calls, [('usage',)])
        self.assertEqual(self.db.execute('SELECT state FROM jobs').fetchone()[0], 'queued')

    def test_fake_runtime_uses_verified_commands_and_releases_before_accounting(self):
        job = self.job(output=True)
        colab_jobs.enqueue(self.db, job)
        client = FakeColab([900, 799])
        result = colab_jobs.dispatch(self.db, client)
        self.assertEqual(result['state'], 'complete')
        self.assertEqual(result['estimate'], 200)
        self.assertEqual(result['observed_delta'], 101)
        self.assertEqual([call[0] for call in client.calls], ['usage', 'new', 'exec', 'download', 'stop', 'usage'])
        self.assertEqual(inspect_asset(self.processing / 'fixture.glb')['triangles'], 1)

    def test_uncertain_cleanup_blocks_later_jobs_until_reconciled(self):
        colab_jobs.enqueue(self.db, self.job())
        client = FakeColab([900, colab_jobs.Blocked('Runtime state unknown')])
        with self.assertRaisesRegex(colab_jobs.Blocked, 'post-run balance'):
            colab_jobs.dispatch(self.db, client)
        with self.assertRaisesRegex(colab_jobs.Blocked, 'existing job'):
            colab_jobs.claim(self.db)
        recovered = colab_jobs.reconcile(self.db, FakeColab([800]))
        self.assertEqual(recovered['state'], 'failed')
        self.assertEqual(recovered['observed_delta'], 100)

    def test_native_windows_never_calls_cli_for_dispatch(self):
        with patch.object(colab_jobs.sys, 'platform', 'win32'), patch.object(colab_jobs.Colab, 'command') as command:
            with self.assertRaisesRegex(colab_jobs.Blocked, 'Linux and macOS'):
                colab_jobs.Colab().ensure_supported()
            command.assert_not_called()


if __name__ == '__main__':
    unittest.main()
