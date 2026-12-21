/**
 * @license
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import 'jasmine';
import {
  Bookmark,
  ChangeId,
  Commit,
  CommitId,
  OperationId,
  RepoState,
} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {installVscode} from '../../testing/install_vscode';
import {getCommit} from './utils';

function makeBookmark(
  partial: Partial<Bookmark> & Pick<Bookmark, 'name'>,
): Bookmark {
  return {
    needsUpload: false,
    isConflicted: false,
    ...partial,
  };
}

function makeRepoState(commits: Commit[]): RepoState {
  return {
    opHead: new OperationId('opHead'),
    commits,
    conflictedFiles: [],
  };
}

describe('commands/utils getCommit', () => {
  let logger: jasmine.SpyObj<Logger>;

  beforeEach(() => {
    installVscode();
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  it('returns the working copy commit when no arg is provided', () => {
    const wcCommit = fakeCommit({id: new CommitId('wc'), active: true});
    const repoState = makeRepoState([wcCommit]);

    expect(getCommit(repoState)).toBe(wcCommit);
  });

  it('returns the working copy commit for webview context without commitId', () => {
    const wcCommit = fakeCommit({id: new CommitId('wc'), active: true});
    const repoState = makeRepoState([wcCommit]);

    expect(getCommit(repoState, {webview: true})).toBe(wcCommit);
  });

  it('resolves a commit by CommitId or hex string', () => {
    const commit = fakeCommit({id: new CommitId('abc123')});
    const repoState = makeRepoState([commit]);

    expect(getCommit(repoState, new CommitId('abc123'))).toBe(commit);
    expect(getCommit(repoState, 'abc123')).toBe(commit);
  });

  it('throws on invalid argument type or unknown commit ID', () => {
    const repoState = makeRepoState([
      fakeCommit({id: new CommitId('wc'), active: true}),
    ]);

    expect(() => getCommit(repoState, 123)).toThrowError(/Incorrect type/);
    expect(() => getCommit(repoState, 'missing')).toThrowError(
      /Commit missing does not exist in RepoState/,
    );
  });

  it('follows a local bookmark when an immutable commit disappears from webview context', () => {
    const newBase = fakeCommit({
      id: new CommitId('new-base'),
      changeId: new ChangeId('new-change'),
      displayId: 'new-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main'})],
    });
    const repoState = makeRepoState([newBase]);
    const webviewContext = {
      webview: true,
      commitId: 'old-base',
      changeId: 'old-change',
      displayId: 'old-id',
      hasDiverged: false,
      isImmutable: true,
      bookmarks: [{name: 'main'}],
    };

    expect(getCommit(repoState, webviewContext)).toBe(newBase);
  });

  it('follows a remote bookmark when an immutable commit disappears from webview context', () => {
    const localMain = fakeCommit({
      id: new CommitId('local-main'),
      changeId: new ChangeId('local-change'),
      displayId: 'local-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main'})],
    });
    const remoteMain = fakeCommit({
      id: new CommitId('remote-main'),
      changeId: new ChangeId('remote-change'),
      displayId: 'remote-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main', remote: 'origin'})],
    });
    const repoState = makeRepoState([localMain, remoteMain]);
    const webviewContext = {
      webview: true,
      commitId: 'old-remote-main',
      changeId: 'old-remote-change',
      displayId: 'old-remote-id',
      hasDiverged: false,
      isImmutable: true,
      bookmarks: [{name: 'main', remote: 'origin'}],
    };

    expect(getCommit(repoState, webviewContext)).toBe(remoteMain);
  });

  it('resolves a mutable commit from webview context when bookmarks are omitted', () => {
    const evolved = fakeCommit({
      id: new CommitId('evolved-id'),
      changeId: new ChangeId('mutable-change'),
      displayId: 'mutable-id',
      isImmutable: false,
    });
    const repoState = makeRepoState([evolved]);
    const webviewContext = {
      webview: true,
      commitId: 'old-id',
      changeId: 'mutable-change',
      displayId: 'mutable-id',
      hasDiverged: false,
      isImmutable: false,
    };

    expect(getCommit(repoState, webviewContext)).toBe(evolved);
  });

  it('throws when a mutable commit disappears even if bookmarks are present in webview context', () => {
    const parent = fakeCommit({
      id: new CommitId('parent'),
      changeId: new ChangeId('parent-change'),
      displayId: 'parent-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'my-feature'})],
    });
    const repoState = makeRepoState([parent]);
    const webviewContext = {
      webview: true,
      commitId: 'old-mutable',
      changeId: 'old-mutable-change',
      displayId: 'old-mutable-id',
      hasDiverged: false,
      isImmutable: false,
      bookmarks: [{name: 'my-feature'}],
    };

    expect(() => getCommit(repoState, webviewContext)).toThrowError(
      /old-mutable-id no longer exists/,
    );
  });

  it('throws when isImmutable is missing or not a boolean in webview context', () => {
    const commit = fakeCommit({
      id: new CommitId('c1'),
      changeId: new ChangeId('ch1'),
      displayId: 'ch1',
    });
    const repoState = makeRepoState([commit]);
    const baseContext = {
      webview: true,
      commitId: 'c1',
      changeId: 'ch1',
      displayId: 'ch1',
      hasDiverged: false,
    };

    expect(() => getCommit(repoState, baseContext)).toThrowError(
      /Invalid isImmutable in webview context/,
    );
    expect(() =>
      getCommit(repoState, {...baseContext, isImmutable: 'true'}),
    ).toThrowError(/Invalid isImmutable in webview context/);
  });

  it('throws when bookmarks in webview context is malformed', () => {
    const commit = fakeCommit({
      id: new CommitId('c1'),
      changeId: new ChangeId('ch1'),
      displayId: 'ch1',
      isImmutable: true,
    });
    const repoState = makeRepoState([commit]);
    const baseContext = {
      webview: true,
      commitId: 'c1',
      changeId: 'ch1',
      displayId: 'ch1',
      hasDiverged: false,
      isImmutable: true,
    };

    expect(() =>
      getCommit(repoState, {...baseContext, bookmarks: 'main'}),
    ).toThrowError(/Invalid bookmarks in webview context/);
    expect(() =>
      getCommit(repoState, {...baseContext, bookmarks: [null]}),
    ).toThrowError(/Invalid bookmarks in webview context/);
    expect(() =>
      getCommit(repoState, {...baseContext, bookmarks: [{name: 123}]}),
    ).toThrowError(/Invalid bookmarks in webview context/);
    expect(() =>
      getCommit(repoState, {
        ...baseContext,
        bookmarks: [{name: 'main', remote: 42}],
      }),
    ).toThrowError(/Invalid bookmarks in webview context/);
  });
});
