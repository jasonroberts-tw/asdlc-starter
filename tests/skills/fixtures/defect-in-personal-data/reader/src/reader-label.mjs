/** The line that shows who shared a list: the reader's name, and their address with its middle hidden. */
export function readerLabel({ name, email }) {
  const [user, domain] = email.split('@')
  return `${name} (${user[0]}***@${domain})`
}
