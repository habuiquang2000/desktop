import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  parseGitLabProjects,
  filterGitLabProjects,
  parseGitLabUser,
  isGitLabEndpoint,
} from '../../src/lib/gitlab-api'

describe('gitlab-api', () => {
  const projects = parseGitLabProjects([
    {
      id: 1,
      name: 'Repo',
      path_with_namespace: 'group/sub/repo',
      http_url_to_repo: 'https://gitlab.com/group/sub/repo.git',
      web_url: 'https://gitlab.com/group/sub/repo',
      visibility: 'private',
    },
    { id: 'bad' },
    null,
  ])

  it('parses valid projects and skips malformed ones', () => {
    assert.equal(projects.length, 1)
    assert.equal(projects[0].private, true)
    assert.equal(
      projects[0].httpUrlToRepo,
      'https://gitlab.com/group/sub/repo.git'
    )
  })

  it('returns nothing for a non-array response', () => {
    assert.deepEqual(parseGitLabProjects({ message: 'nope' }), [])
  })

  it('filters by full path, case-insensitively', () => {
    assert.equal(filterGitLabProjects(projects, 'SUB/').length, 1)
    assert.equal(filterGitLabProjects(projects, 'zzz').length, 0)
    assert.equal(filterGitLabProjects(projects, '  ').length, 1)
  })
})

describe('gitlab user helpers', () => {
  it('parses a user', () => {
    assert.deepEqual(
      parseGitLabUser({ username: 'a', name: 'A', avatar_url: 'u' }),
      {
        username: 'a',
        name: 'A',
        avatarUrl: 'u',
      }
    )
    assert.equal(parseGitLabUser({}), null)
  })

  it('detects gitlab endpoints', () => {
    assert.equal(isGitLabEndpoint('https://gitlab.com'), true)
    assert.equal(isGitLabEndpoint('https://example.com'), false)
  })
})
