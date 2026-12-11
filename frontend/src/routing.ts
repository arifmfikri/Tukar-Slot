const accountPaths = ['/tiket-saya', '/permintaan', '/riwayat', '/akun']

export function nextPath(path: string | null): string {
  if (path && (accountPaths.includes(path) || /^\/acara\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path))) return path
  return '/tiket-saya'
}

export function loginPath(path: string) {
  return '/masuk?' + new URLSearchParams({ lanjut: nextPath(path) }).toString()
}
