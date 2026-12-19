import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import * as nodemailer from 'nodemailer';
import {
  getBuyGroupConsolidatedTemplate,
  getBuyGroupShippedTemplate,
  getBuyGroupReadyForPickupTemplate,
  getBuyGroupRetrievedTemplate,
  getBuyGroupCancelledTemplate,
} from './notifications.templates';

const DEFAULT_MAIL_FROM = '"Redeco" <no-reply@redeco.com.ar>';
const DEFAULT_MAIL_FROM_EMAIL = 'no-reply@redeco.com.ar';
const DEFAULT_BREVO_API_BASE_URL = 'https://api.brevo.com';
const BREVO_BATCH_SIZE = 500;
const BREVO_REQUEST_TIMEOUT_MS = 15000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly transporter?: nodemailer.Transporter;
  private readonly mailFrom: string;
  private readonly brevoApiKey: string;
  private readonly brevoApiBaseUrl: string;

  constructor() {
    const mailHost = process.env.MAIL_HOST;
    this.mailFrom = (process.env.MAIL_FROM || DEFAULT_MAIL_FROM).trim();
    this.brevoApiKey = (process.env.BREVO_API_KEY || '').trim();
    this.brevoApiBaseUrl = this.resolveBrevoApiBaseUrl();

    if (this.brevoApiKey) {
      this.logger.log('Email transport configured: Brevo Transactional HTTP API');
      return;
    }

    if (process.env.NODE_ENV === 'production' && !mailHost) {
      this.logger.warn(
        'Ni BREVO_API_KEY ni MAIL_HOST están configurados en producción; los correos no se enviarán a usuarios reales.',
      );
    }

    this.transporter = nodemailer.createTransport({
      host: mailHost || 'smtp.ethereal.email',
      port: Number(process.env.MAIL_PORT) || 587,
      secure: Number(process.env.MAIL_PORT) === 465,
      auth:
        process.env.MAIL_USER || process.env.MAIL_PASS
          ? {
              user: process.env.MAIL_USER,
              pass: process.env.MAIL_PASS,
            }
          : undefined,
    });
  }

  private resolveBrevoApiBaseUrl(): string {
    const override = (process.env.BREVO_API_BASE_URL || '').trim();
    if ((process.env.NODE_ENV || '').trim() !== 'test' || !override) {
      return DEFAULT_BREVO_API_BASE_URL;
    }

    const parsed = new URL(override);
    if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsed.hostname)) {
      throw new Error(
        `BREVO_API_BASE_URL solo permite endpoints HTTP loopback en NODE_ENV=test (recibido: ${override})`,
      );
    }

    return override.replace(/\/+$/, '');
  }

  private parseMailFrom(raw: string): { name?: string; email: string } {
    const trimmed = raw.trim();
    const angleMatch = trimmed.match(/^(.*?)<([^>]+)>$/);
    if (angleMatch) {
      const email = angleMatch[2].trim();
      const name = angleMatch[1].trim().replace(/^["']+|["']+$/g, '').trim();
      if (email.includes('@') && !/\s/.test(email)) {
        return name ? { name, email } : { email };
      }
      return { email: DEFAULT_MAIL_FROM_EMAIL };
    }

    if (trimmed.includes('@') && !/\s/.test(trimmed)) {
      return { email: trimmed };
    }

    return { email: DEFAULT_MAIL_FROM_EMAIL };
  }

  private async sendViaBrevoApi(
    recipientList: string[],
    subject: string,
    text: string,
    html?: string,
    useBcc = true,
  ) {
    const sender = this.parseMailFrom(this.mailFrom);
    const endpoint = `${this.brevoApiBaseUrl}/v3/smtp/email`;
    const isDirectSingle = !useBcc && recipientList.length === 1;

    const payloads: Array<{ count: number; body: Record<string, unknown> }> = [];
    if (isDirectSingle) {
      payloads.push({
        count: 1,
        body: {
          sender,
          to: [{ email: recipientList[0] }],
          subject,
          textContent: text,
          ...(html ? { htmlContent: html } : {}),
        },
      });
    } else {
      for (let i = 0; i < recipientList.length; i += BREVO_BATCH_SIZE) {
        const batch = recipientList.slice(i, i + BREVO_BATCH_SIZE);
        payloads.push({
          count: batch.length,
          body: {
            sender,
            subject,
            textContent: text,
            ...(html ? { htmlContent: html } : {}),
            messageVersions: batch.map((email) => ({ to: [{ email }] })),
          },
        });
      }
    }

    for (const { count, body } of payloads) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'api-key': this.brevoApiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(BREVO_REQUEST_TIMEOUT_MS),
        });

        if (!response.ok) {
          let snippet = '';
          try {
            snippet = (await response.text()).slice(0, 300);
          } catch {
            snippet = '';
          }
          this.logger.error(`Brevo email API failed (HTTP ${response.status}): ${snippet}`);
          continue;
        }

        let idSummary = 'ok';
        try {
          const data = (await response.json()) as {
            messageId?: string;
            messageIds?: string[];
          };
          if (Array.isArray(data?.messageIds) && data.messageIds.length > 0) {
            idSummary = `${data.messageIds.length} messageIds`;
          } else if (data?.messageId) {
            idSummary = data.messageId;
          }
        } catch {
          idSummary = 'ok';
        }
        this.logger.log(`Email sent via Brevo API (${count} recipients): ${idSummary}`);
      } catch (error: any) {
        this.logger.error(
          `Error sending email via Brevo API: ${error?.message || 'unknown error'}`,
        );
      }
    }
  }

  private async sendMail(
    recipients: string | string[],
    subject: string,
    text: string,
    html?: string,
    useBcc = true,
  ) {
    const rawList = (Array.isArray(recipients) ? recipients : recipients.split(','))
      .map((email) => email.trim())
      .filter(Boolean);

    const seen = new Set<string>();
    const recipientList: string[] = [];
    for (const email of rawList) {
      const normalized = email.toLowerCase();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        recipientList.push(email);
      }
    }

    if (recipientList.length === 0) {
      return;
    }

    if (this.brevoApiKey) {
      await this.sendViaBrevoApi(recipientList, subject, text, html, useBcc);
      return;
    }

    try {
      const mailOptions: nodemailer.SendMailOptions =
        useBcc || recipientList.length > 1
          ? {
              from: this.mailFrom,
              to: this.mailFrom,
              bcc: recipientList,
              subject,
              text,
              html,
            }
          : {
              from: this.mailFrom,
              to: recipientList[0],
              subject,
              text,
              html,
            };

      const info = await this.transporter!.sendMail(mailOptions);
      this.logger.log(`Email sent (${recipientList.length} recipients): ${info.messageId}`);
      if (process.env.MAIL_HOST === 'smtp.ethereal.email') {
        this.logger.log(`Preview URL: ${nodemailer.getTestMessageUrl(info)}`);
      }
    } catch (error: any) {
      this.logger.error(`Error sending email: ${error?.message || 'unknown error'}`);
    }
  }

  @OnEvent('buyGroup.consolidated')
  async handleBuyGroupConsolidatedEvent(payload: { emails: string[]; groupName: string }) {
    this.logger.log(`Handling buyGroup.consolidated for ${payload.emails.length} clients`);
    const subject = `Tu grupo de compra ${payload.groupName} se ha completado!`;
    const text = `Hola,\n\n¡Se logró! Tu grupo de compra "${payload.groupName}" completó el cupo y ya aseguramos la compra. Empezamos a preparar tu pedido.\n\nSaludos,\nEl equipo de Redeco`;
    const html = getBuyGroupConsolidatedTemplate(payload.groupName);
    await this.sendMail(payload.emails, subject, text, html, true);
  }

  @OnEvent('buyGroup.shipped')
  async handleBuyGroupShippedEvent(payload: { emails: string[]; groupName: string }) {
    const subject = `Tu pedido de ${payload.groupName} está en camino`;
    const text = `Hola,\n\nTu compra del grupo "${payload.groupName}" salió hacia el nodo. Calculamos que llega hoy o mañana.\n\nSaludos,\nEl equipo de Redeco`;
    const html = getBuyGroupShippedTemplate(payload.groupName);
    await this.sendMail(payload.emails, subject, text, html, true);
  }

  @OnEvent('buyGroup.readyForPickup')
  async handleBuyGroupReadyForPickupEvent(payload: { emails: string[]; groupName: string }) {
    const subject = `Tu pedido de ${payload.groupName} ya está en el nodo`;
    const text = `Hola,\n\nTu compra del grupo "${payload.groupName}" ya te está esperando. Acercate con tu credencial QR y tu PIN de 6 dígitos a tu nodo asignado para retirar.\n\nSaludos,\nEl equipo de Redeco`;
    const html = getBuyGroupReadyForPickupTemplate(payload.groupName);
    await this.sendMail(payload.emails, subject, text, html, true);
  }

  @OnEvent('buyGroup.retrieved')
  async handleBuyGroupRetrievedEvent(payload: {
    email?: string;
    emails?: string[];
    groupName: string;
  }) {
    const subject = `¡Gracias por tu compra en ${payload.groupName}!`;
    const text = `Hola,\n\n¡Gracias por retirar tu compra de "${payload.groupName}"! Nos alegra que seas parte de esta red de compras comunitarias.\n\nSaludos,\nEl equipo de Redeco`;
    const html = getBuyGroupRetrievedTemplate(payload.groupName);

    const recipients = payload.emails || (payload.email ? [payload.email] : []);
    if (recipients.length > 0) {
      await this.sendMail(recipients, subject, text, html, recipients.length > 1);
    }
  }

  @OnEvent('buyGroup.cancelled')
  async handleBuyGroupCancelledEvent(payload: { emails: string[]; groupName: string }) {
    const subject = `Tu grupo de compra de ${payload.groupName} no se completó`;
    const text = `Hola,\n\nQueremos informarte que el grupo de compra de "${payload.groupName}" no alcanzó a completarse. La pre-autorización o el cobro de pago ha sido liberado automáticamente.\n\nSaludos,\nEl equipo de Redeco`;
    const html = getBuyGroupCancelledTemplate(payload.groupName);
    await this.sendMail(payload.emails, subject, text, html, true);
  }
}
