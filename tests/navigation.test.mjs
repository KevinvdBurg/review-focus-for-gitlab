import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  stateUrl,
  personUrl,
  reviewUrl,
  reviewFilter,
  listArguments,
  namespace
} from '../lib/navigation.ts'
import { summarize } from '../lib/contributors.ts'

const list =
  'https://gitlab.example/team/app/-/merge_requests?sort=updated_desc&label_name[]=web&label_name[]=ui&first_page_size=100&page_after=cursor'
test('the tab split only applies to open requests and keeps filters and page size', () => {
  const drafts = new URL(stateUrl(list, 'drafts'))
  assert.equal(drafts.searchParams.get('draft'), 'yes')
  assert.equal(drafts.searchParams.has('page_after'), false)
  assert.equal(drafts.searchParams.get('first_page_size'), '100')
  assert.deepEqual(drafts.searchParams.getAll('label_name[]'), ['web', 'ui'])
  assert.equal(new URL(stateUrl(drafts.href, 'opened')).searchParams.get('draft'), 'no')
  for (const name of ['closed', 'merged', 'all']) {
    const url = new URL(stateUrl(drafts.href, name))
    assert.equal(url.searchParams.get('state'), name)
    assert.equal(url.searchParams.has('draft'), false)
  }
})
test('contributor links keep the other role and clear on a second click', () => {
  const author = personUrl(list, 'author', 'sam')
  const both = personUrl(author, 'reviewer', 'jo')
  assert.equal(personUrl(both, 'reviewer', 'jo'), author)
  assert.equal(new URL(both).searchParams.has('page_after'), false)
})
test('not reviewed excludes my own work and clearing it preserves other filters', () => {
  const url = reviewUrl(list + '&not[author_username][]=bot', 'jo', 'not-reviewed')
  assert.equal(reviewFilter(url, 'jo'), 'not-reviewed')
  assert.deepEqual(new URL(url).searchParams.getAll('not[author_username][]'), ['bot', 'jo'])
  const yes = reviewUrl(url, 'jo', 'reviewed')
  assert.equal(reviewFilter(yes, 'jo'), 'reviewed')
  assert.deepEqual(new URL(yes).searchParams.getAll('not[author_username][]'), ['bot'])
  assert.equal(reviewFilter(reviewUrl(yes, 'jo'), 'jo'), undefined)
})
test('count queries translate labels and quote user-supplied values', () => {
  assert.equal(namespace(list), 'project(fullPath:"team/app")')
  assert.equal(namespace(list.replace('/team/', '/groups/team/')), 'group(fullPath:"team/app")')
  assert.equal(
    listArguments(list + '&search=' + encodeURIComponent('a"b')),
    'search:' + JSON.stringify('a"b') + ',labelName:["web","ui"]'
  )
})
test('sidebar groups by role, ranks by workload and counts statuses', () => {
  const a = { username: 'alex' },
    b = { username: 'bea' }
  const items = [
    { creator: a, people: [b], label: 'Ready' },
    { creator: b, people: [a, b], label: 'Blocked' },
    { creator: a, people: [], label: 'Blocked' }
  ]
  const authors = summarize(items, 'author')
  assert.equal(authors[0].username, 'alex')
  assert.equal(authors[0].counts.get('Ready'), 1)
  assert.equal(authors[0].counts.get('Blocked'), 1)
  assert.equal(summarize(items, 'reviewer')[0].username, 'bea')
})
