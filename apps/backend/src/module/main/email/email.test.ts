import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import nodemailer from 'nodemailer'
import type StreamTransport from 'nodemailer/lib/stream-transport'
import { lib_error } from '@lib/error.lib'
import { create_email_client, service_email } from '@module/main/email/email.service'
import { template_email } from '@module/main/email/email.template'

const settings = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_USER: 'contact@example.com',
  SMTP_FROM: 'contact@example.com',
  GOOGLE_APP_PASSWORD: 'abcd efgh ijkl mnop',
}
const previous_env = { ...process.env }

beforeEach(() => Object.assign(process.env, settings))
afterEach(() => {
  for (const key of Object.keys(settings)) {
    if (previous_env[key] === undefined) delete process.env[key]
    else process.env[key] = previous_env[key]
  }
})

describe('SMTP configuration', () => {
  test.each([465, 587])('requires encrypted delivery on port %s', (port) => {
    process.env.SMTP_PORT = String(port)
    const transport_spy = spyOn(nodemailer, 'createTransport')
    const email = create_email_client()
    try {
      expect(transport_spy).toHaveBeenCalledWith({
        host: settings.SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: true,
        auth: { user: settings.SMTP_USER, pass: 'abcdefghijklmnop' },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 10000,
      }, { from: settings.SMTP_FROM })
    } finally {
      email.close()
      transport_spy.mockRestore()
    }
  })

  test.each(Object.keys(settings))('rejects missing %s without connecting', async (key) => {
    delete process.env[key]
    await expect(Promise.resolve().then(create_email_client)).rejects.toEqual(lib_error.email_unavailable)
  })

  test.each(['invalid', '25'])('rejects unsupported SMTP port %s', async (port) => {
    process.env.SMTP_PORT = port
    await expect(Promise.resolve().then(create_email_client)).rejects.toEqual(lib_error.email_unavailable)
  })
})

describe('auth email delivery', () => {
  test('builds a password-changed notification without a password or reset link', async () => {
    const email = nodemailer.createTransport({ streamTransport: true, buffer: true }, { from: settings.SMTP_FROM })
    const send_spy = spyOn(email, 'sendMail')
    try {
      await service_email.create_notification('user@example.com', email)
      const sent = await send_spy.mock.results[0]!.value as StreamTransport.SentMessageInfo
      const message = sent.message.toString()
      expect(message).toContain('Subject: Your Mawiid password was changed')
      expect(message).toContain('Please sign in again.')
      expect(message).toContain('contact Mawiid support immediately')
      expect(message).not.toContain('token=')
      expect(message).not.toContain('you can ignore')
    } finally {
      send_spy.mockRestore()
      email.close()
    }
  })

  test.each([
    ['email_verification', 'Verify your Mawiid email', 86400, '24 hours'],
    ['password_reset', 'Reset your Mawiid password', 1800, '30 minutes'],
  ] as const)('builds a real %s email without a network connection', async (purpose, subject, expires_in, duration) => {
    const email = nodemailer.createTransport({ streamTransport: true, buffer: true }, { from: settings.SMTP_FROM })
    const send_spy = spyOn(email, 'sendMail')
    const link = 'https://mawiid.example/auth/action?token=test-token'
    try {
      const result = await service_email.create({ user_email: 'user@example.com', purpose, link, expires_in }, email)
      const sent = await send_spy.mock.results[0]!.value as StreamTransport.SentMessageInfo
      const message = sent.message.toString()

      expect(result.message_id).toBe(sent.messageId)
      expect(sent.envelope).toEqual({ from: settings.SMTP_FROM, to: ['user@example.com'] })
      expect(message).toContain(`From: ${settings.SMTP_FROM}`)
      expect(message).toContain(`Subject: ${subject}`)
      expect(message).toContain(link)
      expect(message).toContain(`This link expires in ${duration}.`)
      expect(message).toContain('If you did not request this')
      expect(message).not.toContain(settings.GOOGLE_APP_PASSWORD)
    } finally {
      send_spy.mockRestore()
      email.close()
    }
  })

  test('returns a safe error on SMTP failure without logging provider details', async () => {
    const email = { sendMail: async () => { throw new Error('Private SMTP failure details') } }
    const error_spy = spyOn(console, 'error').mockImplementation(() => {})
    try {
      await expect(service_email.create({
        user_email: 'user@example.com', purpose: 'password_reset', link: 'https://mawiid.example/reset', expires_in: 1800,
      }, email)).rejects.toEqual(lib_error.email_unavailable)
      expect(error_spy).not.toHaveBeenCalled()
    } finally {
      error_spy.mockRestore()
    }
  })

  test('sends feedback to the app mailbox with a reply-to the user', async () => {
    const email = nodemailer.createTransport({ streamTransport: true, buffer: true }, { from: settings.SMTP_FROM })
    const send_spy = spyOn(email, 'sendMail')
    delete process.env.FEEDBACK_EMAIL
    try {
      await service_email.create_feedback({
        user_id: 12,
        user_name: 'Sara Alaoui',
        user_email: 'sara@example.com',
        feedback_rating: 4,
        feedback_rating_label: 'Very good',
        feedback_tags: ['Audio quality', 'Live translation'],
        feedback_comment: 'Great call',
        room_uid: '00000000-0000-4000-8000-000000000001',
      }, email)
      const sent = await send_spy.mock.results[0]!.value as StreamTransport.SentMessageInfo
      const message = sent.message.toString()

      expect(sent.envelope).toEqual({ from: settings.SMTP_FROM, to: [settings.SMTP_FROM] })
      expect(message).toContain('Reply-To: sara@example.com')
      expect(message).toContain('Subject: Mawiid feedback: 4/5 (Very good)')
      expect(message).toContain('What stood out: Audio quality, Live translation')
      expect(message).toContain('Great call')
      expect(message).toContain('User: Sara Alaoui (#12)')
      expect(message).toContain('Meeting: 00000000-0000-4000-8000-000000000001')
    } finally {
      send_spy.mockRestore()
      email.close()
    }
  })

  test('sends feedback to FEEDBACK_EMAIL when it is set', async () => {
    const email = nodemailer.createTransport({ streamTransport: true, buffer: true }, { from: settings.SMTP_FROM })
    const send_spy = spyOn(email, 'sendMail')
    process.env.FEEDBACK_EMAIL = 'feedback@example.com'
    try {
      await service_email.create_feedback({
        user_id: 12,
        user_name: 'Sara Alaoui',
        user_email: null,
        feedback_rating: 1,
        feedback_rating_label: 'Poor',
        feedback_tags: [],
        feedback_comment: null,
        room_uid: null,
      }, email)
      const sent = await send_spy.mock.results[0]!.value as StreamTransport.SentMessageInfo
      const message = sent.message.toString()

      expect(sent.envelope.to).toEqual(['feedback@example.com'])
      expect(message).not.toContain('Reply-To')
      expect(message).toContain('What stood out: Nothing selected')
      expect(message).toContain('No comment')
    } finally {
      if (previous_env.FEEDBACK_EMAIL === undefined) delete process.env.FEEDBACK_EMAIL
      else process.env.FEEDBACK_EMAIL = previous_env.FEEDBACK_EMAIL
      send_spy.mockRestore()
      email.close()
    }
  })

  test('treats a rejected recipient as a delivery failure', async () => {
    const email = { sendMail: async () => ({ messageId: 'test', envelope: { from: settings.SMTP_FROM, to: ['user@example.com'] }, rejected: ['user@example.com'] }) }
    await expect(service_email.create({
      user_email: 'user@example.com', purpose: 'email_verification', link: 'https://mawiid.example/verify', expires_in: 86400,
    }, email)).rejects.toEqual(lib_error.email_unavailable)
  })
})

describe('html templates', () => {
  const feedback = {
    user_id: 12,
    user_name: 'Sara <b>Alaoui</b>',
    user_email: 'sara@example.com',
    feedback_rating: 4,
    feedback_rating_label: 'Very good',
    feedback_tags: ['Audio quality', 'Live translation'],
    feedback_comment: 'Line one\n<script>alert(1)</script>',
    room_uid: '00000000-0000-4000-8000-000000000001',
  }

  test.each([
    ['verification', template_email.link({ purpose: 'email_verification', link: 'https://mawiid.example/verify?token=a&b=1', expires_in: 86400 })],
    ['password reset', template_email.link({ purpose: 'password_reset', link: 'https://mawiid.example/reset?token=a&b=1', expires_in: 1800 })],
    ['password changed', template_email.password_changed()],
    ['feedback', template_email.feedback(feedback)],
  ])('%s uses the Mawiid layout with an inline logo', (_name, content) => {
    expect(content.html).toStartWith('<!doctype html>')
    expect(content.html).toContain('src="cid:mawiid-logo"')
    expect(content.html).toContain('#2346FA')
    expect(content.text.length).toBeGreaterThan(0)
    expect(content.attachments).toEqual([expect.objectContaining({ cid: 'mawiid-logo', contentDisposition: 'inline' })])
    expect(Bun.file(String(content.attachments[0]!.path)).size).toBeGreaterThan(0)
  })

  test('link emails put the link in a button and as a copyable fallback', () => {
    const content = template_email.link({ purpose: 'password_reset', link: 'https://mawiid.example/reset?token=a&b=1', expires_in: 1800 })

    expect(content.html).toContain('Choose a new password')
    expect(content.html.split('href="https://mawiid.example/reset?token=a&amp;b=1"').length - 1).toBe(2)
    expect(content.html).toContain('This link expires in 30 minutes.')
  })

  test('password changed email shows the warning without a link', () => {
    const content = template_email.password_changed()

    expect(content.html).toContain('contact Mawiid support immediately')
    expect(content.html).not.toContain('token=')
  })

  test('feedback email escapes what the user typed', () => {
    const content = template_email.feedback(feedback)

    expect(content.html).not.toContain('<script>')
    expect(content.html).not.toContain('<b>Alaoui</b>')
    expect(content.html).toContain('Line one<br>&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(content.html).toContain('Sara &lt;b&gt;Alaoui&lt;/b&gt;')
  })

  test('feedback email shows the rating, tags, sender and a reply button', () => {
    const content = template_email.feedback(feedback)

    expect(content.html).toContain('Very good')
    expect(content.html).toContain('Audio quality')
    expect(content.html).toContain('Live translation')
    expect(content.html).toContain('href="mailto:sara@example.com?subject=Re%3A%20Your%20Mawiid%20feedback"')
    expect(content.html).toContain('00000000-0000-4000-8000-000000000001')
    expect(content.html.match(/background-color:#FFFFFF;font-size:0/g)).toHaveLength(4)
  })

  test('feedback email without an email address has no reply button', () => {
    const content = template_email.feedback({ ...feedback, user_email: null, feedback_tags: [], feedback_comment: null, room_uid: null })

    expect(content.html).not.toContain('mailto:')
    expect(content.html).toContain('Nothing selected')
    expect(content.html).toContain('No comment')
    expect(content.html).toContain('No email on this account')
  })
})
