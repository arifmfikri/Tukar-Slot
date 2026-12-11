import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export type Mail = { to: string; subject: string; text: string }
type Mailer = (mail: Mail) => Promise<void>

export function createMailer(localAllowed: boolean, env = process.env): Mailer | undefined {
  if (env.MAIL_TRANSPORT === 'inbox' && localAllowed && env.MAIL_INBOX_DIR) {
    const directory = resolve(env.MAIL_INBOX_DIR)
    return async mail => {
      await mkdir(directory, { recursive: true, mode: 0o700 })
      await writeFile(join(directory, randomUUID() + '.json'), JSON.stringify(mail),
        { flag: 'wx', mode: 0o600 })
    }
  }
  if (env.MAIL_TRANSPORT === 'resend' && env.RESEND_API_KEY && env.MAIL_FROM) {
    const key = env.RESEND_API_KEY
    const from = env.MAIL_FROM
    return async mail => {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(2500),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: [mail.to], subject: mail.subject, text: mail.text,
        }),
      })
      if (!response.ok) throw new Error('Resend menolak pengiriman.')
    }
  }
}

export function accountMail(origin: URL, to: string, purpose: 'verify' | 'reset', token: string): Mail {
  const link = new URL(purpose === 'verify' ? '/verifikasi-email' : '/reset-kata-sandi', origin)
  link.hash = new URLSearchParams({ token }).toString()
  if (purpose === 'verify') {
    return {
      to, subject: 'Verifikasi email TukarSlot',
      text: 'Jika Anda mendaftar di TukarSlot, buka tautan ini untuk memverifikasi alamat email. ' +
        'Tautan berlaku 24 jam. Abaikan pesan ini jika Anda tidak memintanya.\n\n' + link.href,
    }
  }
  return {
    to, subject: 'Atur ulang kata sandi TukarSlot',
    text: 'Buka tautan ini untuk mengatur kata sandi baru. Tautan berlaku 30 menit dan hanya dapat dipakai sekali. ' +
      'Abaikan pesan ini jika Anda tidak memintanya.\n\n' + link.href,
  }
}
