// The password of Setup and Config (Mission Planner's): it keeps whoever uses this computer from changing the vehicle's settings
// by mistake. It is no protection from one who knows computers.

/**
 * A password, so that it can be kept.
 *
 * @param password the password
 * @param salt what it is mixed with (default: something random)
 * @returns what is kept ('' for none)
 */
export async function sealed(password: string, salt: string = crypto.randomUUID()): Promise<string> {
  if (password === '') {
    return ''
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`)))

  return `${salt}:${[...hash].map(byte => byte.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Whether a password is the one that is kept.
 *
 * @param password the password
 * @param kept what is kept
 * @returns whether it is
 */
export async function opens(password: string, kept: string): Promise<boolean> {
  return await sealed(password, kept.split(':')[0]) === kept
}
