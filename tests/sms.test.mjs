import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryStatus, discardedError, landlineError } from '../src/lib/sms-status.ts'

test('Landlines are refused before any SMS is paid for', () => {
  for (const number of ['33612345678', '33712345678']) assert.equal(landlineError(number), null, number)
  for (const number of ['33145678901', '33299887766', '33512345678', '33812345678', '33912345678']) assert.match(landlineError(number), /fixe/, number)
  assert.equal(landlineError('447700900123'), null)
})

test('A number discarded by AllMySMS is reported instead of « SMS envoyé »', () => {
  const number = '33612345678'
  assert.equal(discardedError({ invalidNumbers: '', nbContacts: 1 }, number), null)
  assert.match(discardedError({ nbContacts: 0, discardedNumbersDetails: { [number]: { reason: 'blacklist_stop', date: '2026-11-02' } } }, number), /STOP/)
  assert.match(discardedError({ discardedNumbersDetails: [{ number, reason: 'blacklist_unassigned' }] }, number), /plus attribué/)
  assert.match(discardedError({ discardedNumbersDetails: [{ number, reason: 'blacklist_manual' }] }, number), /liste noire/)
  assert.match(discardedError({ invalidNumbers: `${number}`, nbContacts: 0 }, number), /aucun mobile/)
  assert.match(discardedError({ nbContacts: 0 }, number), /écarté/)
})

test('Delivery reports are translated for the shop', () => {
  assert.equal(deliveryStatus('Delivered').status, 'delivered')
  assert.equal(deliveryStatus('Undelivered').status, 'undelivered')
  assert.equal(deliveryStatus('Refused').status, 'refused')
  assert.equal(deliveryStatus('Sent').status, 'pending')
  assert.equal(deliveryStatus(null).status, 'pending')
  assert.equal(deliveryStatus('Expired').status, 'undelivered')
  assert.deepEqual(deliveryStatus('Queued at carrier'), { status: 'unknown', label: 'Statut AllMySMS : Queued at carrier.' })
})
