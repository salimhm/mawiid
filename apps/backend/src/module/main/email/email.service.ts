import nodemailer, { type SendMailOptions, type Transporter } from 'nodemailer';
import { lib_error } from '@lib/error.lib';
import {
  template_email,
  type email_feedback,
  type email_link,
} from '@module/main/email/email.template';

type email_message = email_link & {
  user_email: string;
};

export function create_email_client(): Transporter {
  const port = Number(process.env.SMTP_PORT);
  if (
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_FROM ||
    !process.env.GOOGLE_APP_PASSWORD ||
    ![465, 587].includes(port)
  ) {
    throw lib_error.email_unavailable;
  }
  return nodemailer.createTransport(
    {
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.GOOGLE_APP_PASSWORD.replace(/\s/g, ''),
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    },
    { from: process.env.SMTP_FROM },
  );
}

async function email_send(
  email: Pick<Transporter, 'sendMail'>,
  message: SendMailOptions,
) {
  try {
    const result = await email.sendMail(message);
    if (result.rejected?.length) throw lib_error.email_unavailable;
    return { message_id: result.messageId };
  } catch {
    throw lib_error.email_unavailable;
  }
}

export const service_email = {
  async create_notification(
    user_email: string,
    email: Pick<Transporter, 'sendMail'> = create_email_client(),
  ) {
    return await email_send(email, {
      to: user_email,
      ...template_email.password_changed(),
    });
  },

  async create_feedback(
    feedback: email_feedback,
    email: Pick<Transporter, 'sendMail'> = create_email_client(),
  ) {
    const recipient = process.env.FEEDBACK_EMAIL || process.env.SMTP_FROM;
    if (!recipient) throw lib_error.email_unavailable;
    return await email_send(email, {
      to: recipient,
      replyTo: feedback.user_email ?? undefined,
      ...template_email.feedback(feedback),
    });
  },

  async create(
    body: email_message,
    email: Pick<Transporter, 'sendMail'> = create_email_client(),
  ) {
    const { user_email, ...link } = body;
    return await email_send(email, {
      to: user_email,
      ...template_email.link(link),
    });
  },
};
