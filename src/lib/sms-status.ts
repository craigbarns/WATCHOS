/**
 * Lecture des réponses AllMySMS (https://doc.allmysms.com/api/fr) : numéros écartés à l'envoi
 * et accusés de réception. Sans dépendance, pour être testé directement.
 */

/** Un fixe (01 à 05, 08, 09) ne reçoit pas de SMS : seuls les 06 et 07 sont des mobiles. */
export function landlineError(number: string): string | null {
  return /^33[1-589]/.test(number)
    ? 'Ce numéro est un fixe : il ne peut pas recevoir de SMS. Enregistrez le portable du client (06 ou 07).'
    : null
}

const DISCARD_REASONS: Array<[string, string]> = [
  ['blacklist_stop', 'le client a répondu STOP à un SMS précédent, AllMySMS bloque donc ce numéro. Si le client le demande, retirez-le de la liste noire dans votre compte AllMySMS.'],
  ['blacklist_unassigned', 'l’opérateur indique que ce numéro n’est plus attribué. Vérifiez le numéro avec le client.'],
  ['blacklist_manual', 'ce numéro est dans la liste noire de votre compte AllMySMS.'],
  ['invalid', 'ce numéro ne correspond à aucun mobile.'],
]

/** Raison pour laquelle AllMySMS a écarté le numéro tout en acceptant la demande, ou null s'il est parti. */
export function discardedError(
  response: { invalidNumbers?: string; nbContacts?: number; discardedNumbersDetails?: unknown },
  number: string
): string | null {
  const details = response.discardedNumbersDetails ? JSON.stringify(response.discardedNumbersDetails) : ''
  const reason = DISCARD_REASONS.find(([key]) => details.includes(key))
  if (reason) return `SMS non envoyé : ${reason[1]}`
  if (response.invalidNumbers?.split('|').some((n) => n.replace(/\D/g, '') === number)) {
    return 'SMS non envoyé : ce numéro ne correspond à aucun mobile.'
  }
  if (response.nbContacts !== undefined && Number(response.nbContacts) === 0) {
    return 'SMS non envoyé : AllMySMS a écarté le numéro du client.'
  }
  return null
}

export type DeliveryStatus = 'delivered' | 'undelivered' | 'refused' | 'pending' | 'unknown'

/** Statut lisible d'un accusé de réception (« Delivered », « Undelivered », « Refused », « Sent »). */
export function deliveryStatus(description: string | null | undefined): { status: DeliveryStatus; label: string } {
  const text = (description ?? '').trim()
  const value = text.toLowerCase()
  if (value === 'undelivered' || value.includes('undeliver') || value.includes('not delivered')) {
    return { status: 'undelivered', label: 'Non délivré : téléphone éteint, hors réseau ou ligne inactive.' }
  }
  if (value.includes('expir')) {
    return { status: 'undelivered', label: 'Non délivré : téléphone resté éteint ou hors réseau trop longtemps.' }
  }
  if (value.includes('deliver')) return { status: 'delivered', label: 'Délivré sur le téléphone du client.' }
  if (value.includes('refus') || value.includes('reject')) return { status: 'refused', label: 'Refusé par l’opérateur du client.' }
  if (!value || value === 'sent' || value.includes('pending') || value.includes('buffer')) {
    return { status: 'pending', label: 'Envoyé, en attente de l’accusé de réception de l’opérateur.' }
  }
  return { status: 'unknown', label: `Statut AllMySMS : ${text}.` }
}
