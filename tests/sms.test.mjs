import test from 'node:test'
import assert from 'node:assert/strict'
import { deliveryStatus, discardedError, landlineError, sendErrorMessage } from '../src/lib/sms-status.ts'

test('Landlines are refused before any SMS is paid for', () => {
  for (const number of ['33612345678', '33712345678']) assert.equal(landlineError(number), null, number)
  for (const number of ['33145678901', '33299887766', '33512345678', '33812345678', '33912345678']) assert.match(landlineError(number), /fixe/, number)
  assert.equal(landlineError('447700900123'), null)
})

test('A sent SMS is never reported as refused, whatever the discarded details look like', () => {
  const number = '33612345678'
  for (const discardedNumbersDetails of [undefined, [], {}, { blacklist_stop: [], blacklist_unassigned: [], blacklist_manual: [], invalid: [] }, { '33698765432': 'blacklist_stop' }]) {
    assert.equal(discardedError({ code: 100, nbSms: 1, nbContacts: 1, invalidNumbers: '', discardedNumbersDetails }, number), null, JSON.stringify(discardedNumbersDetails))
  }
  assert.equal(discardedError({ invalidNumbers: '' }, number), null)
})

test('A number discarded by AllMySMS is explained instead of « SMS envoyé »', () => {
  const number = '33612345678'
  assert.match(discardedError({ nbSms: 0, nbContacts: 0, discardedNumbersDetails: { blacklist_stop: [{ number, date: '2026-11-02' }], invalid: [] } }, number), /STOP/)
  assert.match(discardedError({ nbContacts: 0, discardedNumbersDetails: [{ number, reason: 'blacklist_unassigned' }] }, number), /plus attribué/)
  assert.match(discardedError({ nbSms: 0, discardedNumbersDetails: { [number]: { reason: 'blacklist_manual', date: '2026-10-01' } } }, number), /liste noire/)
  assert.match(discardedError({ nbSms: 0, invalidNumbers: number }, number), /aucun mobile/)
  assert.match(discardedError({ nbContacts: 0 }, number), /écarté/)
})

test('Refusals explain the real cause, credit first', () => {
  assert.match(sendErrorMessage(401, { code: 104, description: 'insufficient credits' }), /Crédit SMS épuisé/)
  assert.match(sendErrorMessage(401, {}), /Identifiants refusés/)
  assert.match(sendErrorMessage(400, { code: 112, description: 'invalid sender' }), /Expéditeur refusé/)
  assert.match(sendErrorMessage(400, { code: 114, description: 'no valid recipient found' }), /aucun mobile/)
  assert.equal(sendErrorMessage(500, { description: 'Internal error' }), 'Envoi refusé par AllMySMS (HTTP 500 : Internal error).')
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
