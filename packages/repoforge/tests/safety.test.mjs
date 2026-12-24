import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GitHubRepos } from '../src/core/github-repos.mjs';

describe('write and read safety', () => {
  it("refuses another owner's repo before any request", async () => {
    let calls = 0;
    const gr = new GitHubRepos({ token: '', allowedOwners: ['me'], _ghRunner: async () => { calls++; return { stdout: '{}' }; } });
    await assert.rejects(() => gr.updateRepoMetadata({ fullName: 'some-org/prod', archived: true, confirm: true }), /Refused/);
    await assert.rejects(() => gr.previewRepoUpdate({ fullName: 'some-org/prod', archived: true }), /Refused/);
    assert.equal(calls, 0);
  });

  it('reads CI logs only from pushes to the default branch', async () => {
    const seen = [];
    const gr = new GitHubRepos({
      token: '',
      _ghRunner: async (args) => {
        seen.push(args);
        if (args[0] === 'repo') return { stdout: 'trunk\n' };
        return { stdout: '[]' };
      }
    });
    await gr.getCiFailureLogs('me/app');
    const list = seen.find((a) => a[1] === 'list').join(' ');
    assert.match(list, /--branch trunk --event push/);
  });
});
