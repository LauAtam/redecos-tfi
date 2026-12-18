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

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private transporter: nodemailer.Transporter;
  private readonly mailFrom: string;

  constructor() {
    const mailHost = process.env.MAIL_HOST;
    this.mailFrom = process.env.MAIL_FROM || '"Redeco" <no-reply@redeco.com.ar>';

    if (process.env.NODE_ENV === 'production' && !mailHost) {
      this.logger.warn(
        'MAIL_HOST no está configurado en producción; los correos no se enviarán a usuarios reales.',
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

  private async sendMail(
    recipients: string | string[],
    subject: string,
    text: string,
    html?: string,
    useBcc = true,
  ) {
    const recipientList = (Array.isArray(recipients) ? recipients : recipients.split(','))
      .map((email) => email.trim())
      .filter(Boolean);

    if (recipientList.length === 0) {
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

      const info = await this.transporter.sendMail(mailOptions);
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
