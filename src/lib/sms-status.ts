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

const REASONS = ['blacklist_stop', 'blacklist_unassigned', 'blacklist_manual', 'invalid'] as const
type Reason = (typeof REASONS)[number]

const REASON_TEXT: Record<Reason, string> = {
  blacklist_stop: 'le client a répondu STOP à un SMS précédent, AllMySMS bloque donc ce numéro. Si le client le demande, retirez-le de la liste noire dans votre compte AllMySMS.',
  blacklist_unassigned: 'l’opérateur indique que ce numéro n’est plus attribué. Vérifiez le numéro avec le client.',
  blacklist_manual: 'ce numéro est dans la liste noire de votre compte AllMySMS.',
  invalid: 'ce numéro ne correspond à aucun mobile.',
}

/** Raison donnée pour ce numéro dans discardedNumbersDetails, dont la forme exacte n'est pas documentée. */
function reasonFor(details: unknown, number: string): Reason | null {
  const text = (value: unknown) => JSON.stringify(value) ?? ''
  const pick = (value: unknown) => REASONS.find((reason) => text(value).includes(reason)) ?? null
  if (!details || !text(details).includes(number)) return null
  if (Array.isArray(details)) return pick(details.find((item) => text(item).includes(number)))
  if (typeof details === 'object') {
    for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
      if ((REASONS as readonly string[]).includes(key) && text(value).includes(number)) return key as Reason
      if (key.includes(number)) return pick(value)
    }
  }
  return pick(details)
}

/**
 * Demande acceptée mais rien n'est parti vers le client : raison à afficher, ou null si le SMS est parti.
 * Le nombre de SMS envoyés fait foi ; le détail des numéros écartés sert seulement à expliquer un envoi nul.
 */
export function discardedError(
  response: { nbSms?: number; nbContacts?: number; invalidNumbers?: string; discardedNumbersDetails?: unknown },
  number: string
): string | null {
  const invalid = response.invalidNumbers?.split('|').some((n) => n.replace(/\D/g, '') === number) ?? false
  const sent = Number(response.nbSms ?? 1) > 0 && Number(response.nbContacts ?? 1) > 0
  if (sent && !invalid) return null
  const reason = reasonFor(response.discardedNumbersDetails, number) ?? (invalid ? 'invalid' : null)
  return `SMS non envoyé : ${reason ? REASON_TEXT[reason] : 'AllMySMS a écarté le numéro du client.'}`
}

const SEND_ERRORS: Record<number, string> = {
  104: 'Crédit SMS épuisé : rechargez votre compte AllMySMS, puis renvoyez le SMS.',
  110: 'Message vide ou invalide.',
  111: 'Message trop long.',
  112: 'Expéditeur refusé : ALLMYSMS_SENDER doit faire 3 à 11 lettres ou chiffres et commencer par une lettre (ou supprimez cette variable).',
  114: 'Ce numéro ne correspond à aucun mobile : vérifiez le portable du client.',
  115: 'Date d’envoi invalide.',
}

/** Message d'un envoi refusé. Le code AllMySMS passe avant le statut HTTP : un crédit épuisé répond 401 (code 104). */
export function sendErrorMessage(status: number, data: { code?: number; description?: string; invalidNumbers?: string }): string {
  const code = Number(data.code)
  if (SEND_ERRORS[code]) return SEND_ERRORS[code]
  const description = data.description?.trim()
  if (description && /credit|crédit|solde|balance/i.test(description)) return SEND_ERRORS[104]
  if (status === 401 || status === 403) return 'Identifiants refusés par AllMySMS : vérifiez ALLMYSMS_LOGIN et ALLMYSMS_API_KEY.'
  if (data.invalidNumbers) return SEND_ERRORS[114]
  const detail = [code ? `code ${code}` : `HTTP ${status}`, description].filter(Boolean).join(' : ')
  return `Envoi refusé par AllMySMS (${detail}).`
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
