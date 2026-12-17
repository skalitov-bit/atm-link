"""Verify the ATM Link Report installer archive without extracting it."""
import hashlib
import json
from pathlib import Path
import sys
import tarfile


def verify_tool(path):
    with tarfile.open(path, 'r:gz') as archive:
        names = archive.getnames()
        if len(set(names)) != len(names) or any(not item.isfile() for item in archive):
            raise ValueError('Unexpected archive member or duplicate path')
        manifest = json.load(archive.extractfile('component.json'))
        if (manifest['kind'] != 'tool' or manifest['id'] != 'atm-link-report'
                or Path(path).name != 'atm-link-report@' + manifest['version'] + '.tgz'):
            raise ValueError('Wrong tool or version')
        files = manifest['files']
        units = manifest['units']
        if sorted(f['path'] for f in files) != ['network.js', 'service.js']:
            raise ValueError('Unexpected tool files')
        if sorted(u['name'] for u in units) != ['atm-link-report.service', 'atm-link-report.socket']:
            raise ValueError('Unexpected systemd units')
        expected = ['component.json'] + ['files/' + f['path'] for f in files]
        expected.extend('units/' + u['name'] for u in units)
        if sorted(names) != sorted(expected):
            raise ValueError('Payload differs from component.json')
        for f in files:
            data = archive.extractfile('files/' + f['path']).read()
            if hashlib.sha256(data).hexdigest() != f.get('sha256'):
                raise ValueError('Missing or invalid sha256 for ' + f['path'])


if __name__ == '__main__':
    verify_tool(sys.argv[1])
    print('Verified', sys.argv[1])
