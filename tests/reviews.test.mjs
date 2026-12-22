import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe, groupOf, reference, waitingFor } from '../lib/reviews.ts'
import { mergeStatus, unresolved } from '../lib/detail.ts'
import { filterQuery } from '../lib/filters.ts'

const me = { username: 'jo' }
const mr = {
  iid: '7',
  author: { username: 'alex' },
  reviewers: { nodes: [me] },
  approvedBy: { nodes: [] },
  state: 'opened',
  conflicts: false,
  draft: false,
  detailedMergeStatus: 'NOT_APPROVED',
  resolvableDiscussionsCount: 6,
  resolvedDiscussionsCount: 4
}
const review = (changes) => describe({ ...mr, ...changes }, me.username)

test('review requested until approved', () => {
  assert.equal(review().turn, true)
  assert.equal(review().threads, 2)
  assert.equal(review({ approvedBy: { nodes: [me] } }).turn, false)
})
test('author action follows mergeability', () => {
  assert.equal(review({ author: me, detailedMergeStatus: 'MERGEABLE' }).turn, true)
  assert.equal(review({ author: me, conflicts: true }).reason, 'Merge conflicts')
  assert.equal(review({ author: me, detailedMergeStatus: 'CI_STILL_RUNNING' }).turn, false)
})
test('drafts and closed items never ask for review', () => {
  for (const changes of [{ draft: true }, { state: 'merged' }, { state: 'closed' }]) {
    assert.equal(review(changes).turn, false)
  }
})
test('open requests are grouped by who has to act', () => {
  const other = { reviewers: { nodes: [] }, resolvableDiscussionsCount: 0, resolvedDiscussionsCount: 0 }
  const group = (changes) => groupOf(review({ ...other, ...changes }))
  assert.equal(groupOf(review()), 'turn')
  assert.equal(group({}), 'review')
  assert.equal(group({ detailedMergeStatus: 'CHECKING' }), 'review')
  assert.equal(group({ resolvableDiscussionsCount: 1 }), 'waiting')
  assert.equal(group({ conflicts: true }), 'waiting')
  assert.equal(group({ detailedMergeStatus: 'MERGEABLE' }), 'waiting')
  assert.equal(group({ approvedBy: { nodes: [me] } }), 'waiting')
  assert.equal(group({ author: me }), 'waiting')
  assert.equal(group({ author: me, conflicts: true }), 'turn')
  assert.equal(waitingFor(review({ ...other, author: me })), 'Your requests in review')
})
test('project references retain nested groups', () => {
  assert.equal(reference('/a/b/c/-/merge_requests/32').key, 'a/b/c!32')
  assert.equal(reference('/a/b/c/-/merge_requests/32/diffs'), undefined)
})
test('threads need a reply when someone else has the last word', () => {
  const note = {
    id: 8,
    author: { username: 'jo' },
    resolvable: true,
    resolved: false,
    system: false
  }
  const other = { ...note, author: { username: 'alex' } }
  const page = [
    { notes: [note, other] },
    { notes: [note, other, note] },
    { notes: [{ ...note, resolved: true }, other] },
    { notes: [note, { ...other, system: true }] },
    { notes: [{ ...other, id: 9 }] },
    { notes: [] }
  ]
  const replies = (own) => unresolved(page, 'jo', own).map((item) => item.reply)
  assert.deepEqual(replies(false), [true, false, false, false])
  assert.deepEqual(replies(true), [true, false, false, true])
})
test('merge status lists only what is left to do', () => {
  const approvals = { approvals_required: 2, approvals_left: 1 }
  const status = (changes, ...rest) => mergeStatus(review(changes), ...rest).map(([text]) => text)
  assert.deepEqual(status({ conflicts: true }, 'FAILED', approvals), [
    'Merge conflicts',
    'Pipeline failed',
    '1 of 2 approvals',
    '2 open threads'
  ])
  assert.deepEqual(status({ detailedMergeStatus: 'DISCUSSIONS_NOT_RESOLVED' }), ['2 open threads'])
  const clean = { resolvableDiscussionsCount: 0, resolvedDiscussionsCount: 0 }
  assert.deepEqual(status({ ...clean, detailedMergeStatus: 'MERGEABLE' }, 'SUCCESS'), ['Ready to merge'])
  assert.deepEqual(status({ ...clean, detailedMergeStatus: 'CI_MUST_PASS' }), ['Pipeline must pass'])
  assert.deepEqual(status({ state: 'merged' }, 'FAILED', approvals), [])
})
test('saved filters keep repeated labels and exclude tokens and pagination', () => {
  const values = new URLSearchParams(
    filterQuery('?label_name[]=a&label_name[]=b&page=3&private_token=x')
  )
  assert.deepEqual(
    [...values],
    [
      ['label_name[]', 'a'],
      ['label_name[]', 'b']
    ]
  )
})
