// The user's secrets.
import { expect, it } from 'vitest'
import { type Sealer, secret } from './secrets'

const sealer: Sealer = {
  isEncryptionAvailable: () => true,
  encryptString: text => Buffer.from([...text].reverse().join('')),
  decryptString: sealed => {
    if (sealed.length === 0) {
      throw new Error('not sealed')
    }

    return [...sealed.toString()].reverse().join('')
  },
}

it('seals secrets and opens them', () => {
  const sealed = secret(sealer, { what: 'seal', text: 'abc' })
  expect(sealed).toBe(Buffer.from('cba').toString('base64'))
  expect(secret(sealer, { what: 'open', text: sealed })).toBe('abc')
  expect(secret(sealer, { what: 'open', text: '' })).toBeNull()
})

it('does neither when nothing safe keeps the key, or what is asked is nonsense', () => {
  const asked = { what: 'seal', text: 'abc' }
  expect(secret({ ...sealer, isEncryptionAvailable: () => false }, asked)).toBeNull()
  expect(secret({ ...sealer, getSelectedStorageBackend: () => 'basic_text' }, asked)).toBeNull()
  expect([null, { what: 'x', text: '' }, { what: 'seal', text: 1 }].map(raw => secret(sealer, raw))).toEqual([null, null, null])
})
