import path from 'node:path';
import type { Attachment } from 'nodemailer/lib/mailer';

export type email_link_purpose = 'email_verification' | 'password_reset';

export type email_link = {
  purpose: email_link_purpose;
  link: string;
  expires_in: number;
};

export type email_feedback = {
  user_id: number;
  user_name: string;
  user_email: string | null;
  feedback_rating: number;
  feedback_rating_label: string;
  feedback_tags: string[];
  feedback_comment: string | null;
  room_uid: string | null;
};

export type email_content = {
  subject: string;
  text: string;
  html: string;
  attachments: Attachment[];
};

type email_layout = {
  title: string;
  preheader: string;
  eyebrow: string;
  content: string;
  footer: string;
};

const color = {
  black: '#000000',
  white: '#FFFFFF',
  blue: '#2346FA',
  blue_soft: '#EEF1FF',
  red: '#FF0F13',
  red_soft: '#FFF1F1',
  dark_red: '#8D3221',
  dark_gray: '#414141',
  light_gray: '#717171',
  bar_off: '#3A3A3A',
  line: '#E6E6E9',
  surface: '#F7F7F9',
  canvas: '#F2F2F4',
};

const font = {
  heading: "'Montserrat', 'Segoe UI', Helvetica, Arial, sans-serif",
  body: "'Inter', 'Segoe UI', Helvetica, Arial, sans-serif",
  mono: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
};

const logo_cid = 'mawiid-logo';

const logo: Attachment = {
  filename: 'mawiid-logo.png',
  path: path.join(import.meta.dir, 'assets', 'mawiid-logo.png'),
  cid: logo_cid,
  contentDisposition: 'inline',
};

const wave_bars = [
  { height: 44, bottom: 0 },
  { height: 20, bottom: 6 },
  { height: 20, bottom: 15 },
  { height: 20, bottom: 6 },
  { height: 44, bottom: 0 },
];

const link_template: Record<
  email_link_purpose,
  { subject: string; eyebrow: string; title: string; action: string; button: string }
> = {
  email_verification: {
    subject: 'Verify your Mawiid email',
    eyebrow: 'Account',
    title: 'Verify your email',
    action: 'Verify your email address to finish creating your Mawiid account.',
    button: 'Verify my email',
  },
  password_reset: {
    subject: 'Reset your Mawiid password',
    eyebrow: 'Security',
    title: 'Reset your password',
    action: 'Use this link to choose a new password for your Mawiid account.',
    button: 'Choose a new password',
  },
};

const password_changed_template = {
  subject: 'Your Mawiid password was changed',
  title: 'Your password was changed',
  action: 'Your Mawiid password has been changed. Please sign in again.',
  warning: 'If you did not make this change, contact Mawiid support immediately.',
};

const feedback_template = {
  subject: 'Mawiid feedback',
  title: 'New meeting feedback',
  action: 'A user sent feedback after a meeting.',
};

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function duration(seconds: number) {
  return seconds % 3600 === 0
    ? `${seconds / 3600} hours`
    : `${Math.ceil(seconds / 60)} minutes`;
}

function sent_at() {
  const date = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date());
  return `${date} UTC`;
}

function paragraph(text: string, tone: 'body' | 'muted' = 'body') {
  const size = tone === 'body' ? '15px' : '13px';
  const height = tone === 'body' ? '24px' : '20px';
  const text_color = tone === 'body' ? color.dark_gray : color.light_gray;
  return `<p style="margin:0 0 16px;font-family:${font.body};font-size:${size};line-height:${height};color:${text_color};">${text}</p>`;
}

function button(label: string, href: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;border-collapse:separate;">
<tr><td align="center" bgcolor="${color.blue}" style="background-color:${color.blue};border-radius:999px;">
<a href="${escape(href)}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${font.heading};font-size:15px;line-height:20px;font-weight:700;color:${color.white};text-decoration:none;border-radius:999px;">${escape(label)}</a>
</td></tr>
</table>`;
}

function fallback_link(link: string) {
  return `<p style="margin:0 0 6px;font-family:${font.body};font-size:13px;line-height:20px;color:${color.light_gray};">If the button does not work, copy this link into your browser:</p>
<p style="margin:0 0 16px;font-family:${font.body};font-size:13px;line-height:20px;word-break:break-all;"><a href="${escape(link)}" target="_blank" style="color:${color.blue};text-decoration:underline;">${escape(link)}</a></p>`;
}

function warning(text: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px;border-collapse:separate;">
<tr><td bgcolor="${color.red_soft}" style="background-color:${color.red_soft};border-left:3px solid ${color.red};border-radius:0 8px 8px 0;padding:14px 16px;font-family:${font.body};font-size:14px;line-height:22px;font-weight:600;color:${color.dark_red};">${escape(text)}</td></tr>
</table>`;
}

function label(text: string) {
  return `<p style="margin:0 0 10px;font-family:${font.heading};font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${color.light_gray};">${escape(text)}</p>`;
}

function section(title: string, value: string) {
  return `<tr><td style="padding:20px 0;border-bottom:1px solid ${color.line};">${label(title)}${value}</td></tr>`;
}

function muted(text: string) {
  return `<p style="margin:0;font-family:${font.body};font-size:14px;line-height:22px;color:${color.light_gray};">${escape(text)}</p>`;
}

function wave(rating: number) {
  const bars = wave_bars
    .map(({ height, bottom }, index) => {
      const step = index + 1;
      const dot =
        step === rating
          ? `<div style="width:6px;height:6px;margin:0 auto 4px;border-radius:3px;background-color:${color.red};font-size:0;line-height:0;">&nbsp;</div>`
          : '';
      const bar_color = step <= rating ? color.white : color.bar_off;
      const spacer = bottom
        ? `<div style="height:${bottom}px;font-size:0;line-height:0;">&nbsp;</div>`
        : '';
      return `<td valign="bottom" style="vertical-align:bottom;padding:0 3px;">${dot}<div style="width:8px;height:${height}px;border-radius:4px;background-color:${bar_color};font-size:0;line-height:0;">&nbsp;</div>${spacer}</td>`;
    })
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>${bars}</tr></table>`;
}

function rating_panel(feedback: email_feedback) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 8px;border-collapse:separate;">
<tr><td bgcolor="${color.black}" style="background-color:${color.black};border-radius:12px;padding:24px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
<td valign="bottom" style="vertical-align:bottom;padding-right:24px;">${wave(feedback.feedback_rating)}</td>
<td valign="bottom" style="vertical-align:bottom;">
<p style="margin:0;font-family:${font.heading};font-size:34px;line-height:36px;font-weight:700;color:${color.white};">${feedback.feedback_rating}<span style="font-size:18px;color:${color.light_gray};">/5</span></p>
<p style="margin:4px 0 0;font-family:${font.body};font-size:14px;line-height:20px;color:#BDBDBD;">${escape(feedback.feedback_rating_label)}</p>
</td>
</tr></table>
</td></tr>
</table>`;
}

function tags(list: string[]) {
  if (list.length === 0) return muted('Nothing selected');
  return `<div style="font-size:0;line-height:0;">${list
    .map(
      (tag) =>
        `<span style="display:inline-block;margin:0 6px 6px 0;padding:7px 14px;border-radius:999px;background-color:${color.blue_soft};font-family:${font.heading};font-size:12px;line-height:16px;font-weight:600;color:${color.blue};">${escape(tag)}</span>`,
    )
    .join('')}</div>`;
}

function comment(text: string | null) {
  if (!text) return muted('No comment');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
<tr><td bgcolor="${color.surface}" style="background-color:${color.surface};border-left:3px solid ${color.blue};border-radius:0 8px 8px 0;padding:14px 16px;font-family:${font.body};font-size:15px;line-height:24px;color:${color.black};">${escape(text).replaceAll('\n', '<br>')}</td></tr>
</table>`;
}

function sender(feedback: email_feedback) {
  const name = `<p style="margin:0;font-family:${font.body};font-size:15px;line-height:22px;font-weight:600;color:${color.black};">${escape(feedback.user_name)} <span style="font-weight:400;color:${color.light_gray};">&middot; #${feedback.user_id}</span></p>`;
  const address = feedback.user_email
    ? `<p style="margin:4px 0 0;font-family:${font.body};font-size:14px;line-height:20px;"><a href="mailto:${escape(feedback.user_email)}" style="color:${color.blue};text-decoration:none;">${escape(feedback.user_email)}</a></p>`
    : `<p style="margin:4px 0 0;font-family:${font.body};font-size:14px;line-height:20px;color:${color.light_gray};">No email on this account</p>`;
  return name + address;
}

function code(text: string) {
  return `<p style="margin:0;font-family:${font.mono};font-size:13px;line-height:20px;color:${color.dark_gray};word-break:break-all;">${escape(text)}</p>`;
}

function layout(email: email_layout) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${escape(email.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Montserrat:wght@600;700&display=swap" rel="stylesheet">
<style>
body { margin:0; padding:0; background-color:${color.canvas}; }
@media (max-width: 620px) {
  .mawiid-container { width:100% !important; }
  .mawiid-pad { padding-left:24px !important; padding-right:24px !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background-color:${color.canvas};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escape(email.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${color.canvas}" style="background-color:${color.canvas};">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" class="mawiid-container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-collapse:separate;">
<tr><td class="mawiid-pad" bgcolor="${color.black}" style="background-color:${color.black};border-radius:16px 16px 0 0;padding:28px 40px;">
<img src="cid:${logo_cid}" width="132" height="29" alt="Mawiid" style="display:block;width:132px;height:auto;border:0;outline:none;text-decoration:none;">
</td></tr>
<tr><td bgcolor="${color.blue}" style="background-color:${color.blue};height:4px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="mawiid-pad" bgcolor="${color.white}" style="background-color:${color.white};padding:40px 40px 24px;">
<p style="margin:0 0 12px;font-family:${font.heading};font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${color.blue};">${escape(email.eyebrow)}</p>
<h1 style="margin:0 0 16px;font-family:${font.heading};font-size:26px;line-height:34px;font-weight:700;color:${color.black};">${escape(email.title)}</h1>
${email.content}
</td></tr>
<tr><td class="mawiid-pad" bgcolor="${color.white}" style="background-color:${color.white};border-top:1px solid ${color.line};border-radius:0 0 16px 16px;padding:20px 40px 28px;">
<p style="margin:0;font-family:${font.body};font-size:12px;line-height:18px;color:${color.light_gray};">${email.footer}</p>
</td></tr>
</table>
<p style="margin:20px 0 0;font-family:${font.body};font-size:11px;line-height:16px;color:${color.light_gray};">&copy; ${new Date().getUTCFullYear()} Mawiid</p>
</td></tr>
</table>
</body>
</html>`;
}

export const template_email = {
  link(email: email_link): email_content {
    const template = link_template[email.purpose];
    const expiry = `This link expires in ${duration(email.expires_in)}.`;
    const ignore = 'If you did not request this, you can ignore this email.';
    return {
      subject: template.subject,
      text: `${template.action}\n\n${email.link}\n\n${expiry}\n\n${ignore}`,
      html: layout({
        title: template.title,
        preheader: `${template.action} ${expiry}`,
        eyebrow: template.eyebrow,
        content: [
          paragraph(escape(template.action)),
          button(template.button, email.link),
          paragraph(escape(expiry), 'muted'),
          fallback_link(email.link),
        ].join('\n'),
        footer: escape(ignore),
      }),
      attachments: [logo],
    };
  },

  password_changed(): email_content {
    const template = password_changed_template;
    return {
      subject: template.subject,
      text: `${template.action} ${template.warning}`,
      html: layout({
        title: template.title,
        preheader: template.action,
        eyebrow: 'Security',
        content: [paragraph(escape(template.action)), warning(template.warning)].join('\n'),
        footer: 'You received this email because the password of your Mawiid account changed.',
      }),
      attachments: [logo],
    };
  },

  feedback(feedback: email_feedback): email_content {
    const template = feedback_template;
    const rating = `${feedback.feedback_rating}/5 (${feedback.feedback_rating_label})`;
    const received = sent_at();
    const first_name = feedback.user_name.split(' ')[0] || feedback.user_name;
    const reply = feedback.user_email
      ? button(
          `Reply to ${first_name}`,
          `mailto:${feedback.user_email}?subject=${encodeURIComponent('Re: Your Mawiid feedback')}`,
        )
      : '';
    return {
      subject: `${template.subject}: ${rating}`,
      text: [
        template.action,
        '',
        `Rating: ${rating}`,
        `What stood out: ${feedback.feedback_tags.join(', ') || 'Nothing selected'}`,
        'Comment:',
        feedback.feedback_comment ?? 'No comment',
        '',
        `User: ${feedback.user_name} (#${feedback.user_id})`,
        `Email: ${feedback.user_email ?? 'Not set'}`,
        `Meeting: ${feedback.room_uid ?? 'Not provided'}`,
        `Sent: ${received}`,
      ].join('\n'),
      html: layout({
        title: template.title,
        preheader: `${rating}. ${feedback.user_name} shared how their meeting went.`,
        eyebrow: 'User feedback',
        content: [
          paragraph(`<strong style="color:${color.black};">${escape(feedback.user_name)}</strong> rated a meeting and left this feedback.`),
          rating_panel(feedback),
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">`,
          section('What stood out', tags(feedback.feedback_tags)),
          section('Comment', comment(feedback.feedback_comment)),
          section('From', sender(feedback)),
          section('Meeting', feedback.room_uid ? code(feedback.room_uid) : muted('Not provided')),
          section('Sent', muted(received)),
          '</table>',
          reply,
        ].join('\n'),
        footer: feedback.user_email
          ? `Replying to this email answers ${escape(feedback.user_name)} directly.`
          : 'This user has no email address, so this feedback cannot be answered by email.',
      }),
      attachments: [logo],
    };
  },
};
