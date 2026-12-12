import Database from 'better-sqlite3'
import { expect, test } from 'vitest'

test('better-sqlite3 loads under electron node', () => {
  expect(new Database(':memory:').prepare('select 1 as x').get()).toEqual({ x: 1 })
})
