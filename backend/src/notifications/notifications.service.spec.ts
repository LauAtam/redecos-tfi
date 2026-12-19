import * as nodemailer from 'nodemailer';
import { NotificationsService } from './notifications.service';
import {
  getBuyGroupCancelledTemplate,
  getBuyGroupConsolidatedTemplate,
  getBuyGroupReadyForPickupTemplate,
  getBuyGroupRetrievedTemplate,
  getBuyGroupShippedTemplate,
} from './notifications.templates';

jest.mock('nodemailer');

describe('NotificationsService & Templates', () => {
  let sendMailMock: jest.Mock;
  let service: NotificationsService;

  beforeEach(() => {
    sendMailMock = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    service = new NotificationsService();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should send group emails via bcc to avoid leaking neighbor addresses in To header', async () => {
    await service.handleBuyGroupConsolidatedEvent({
      emails: ['vecino1@example.com', 'vecino2@example.com'],
      groupName: 'Yerba Orgánica',
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mailOptions = sendMailMock.mock.calls[0][0];
    expect(mailOptions.bcc).toEqual(['vecino1@example.com', 'vecino2@example.com']);
    expect(mailOptions.to).toBe(mailOptions.from);
  });

  it('should escape HTML in product names and never contain plural "REDECOS" in templates', () => {
    const malicious = '<script>alert("xss")</script>';
    const templates = [
      getBuyGroupConsolidatedTemplate(malicious),
      getBuyGroupShippedTemplate(malicious),
      getBuyGroupReadyForPickupTemplate(malicious),
      getBuyGroupRetrievedTemplate(malicious),
      getBuyGroupCancelledTemplate(malicious),
    ];

    for (const html of templates) {
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
      expect(html).not.toMatch(/redecos/i);
    }
  });

  it('should cover shipped, readyForPickup, retrieved, cancelled, empty recipients, ethereal preview, and errors', async () => {
    const prevEnv = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.MAIL_HOST;
      process.env.MAIL_PORT = '465';
      process.env.MAIL_USER = 'smtp-user';
      process.env.MAIL_PASS = 'smtp-pass';

      const prodService = new NotificationsService();
      await prodService.handleBuyGroupShippedEvent({
        emails: ['a@example.com'],
        groupName: 'Harina',
      });
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      process.env.NODE_ENV = 'test';
      process.env.MAIL_HOST = 'smtp.ethereal.email';
      (nodemailer.getTestMessageUrl as jest.Mock).mockReturnValue('https://ethereal.test/msg-1');

      await service.handleBuyGroupReadyForPickupEvent({
        emails: ['b@example.com'],
        groupName: 'Arroz',
      });
      await service.handleBuyGroupRetrievedEvent({
        email: 'solo@example.com',
        groupName: 'Arroz',
      });
      expect(sendMailMock.mock.calls[2][0].to).toBe('solo@example.com');

      await service.handleBuyGroupRetrievedEvent({
        groupName: 'Sin Destinatarios',
      });
      await service.handleBuyGroupCancelledEvent({
        emails: ['   '],
        groupName: 'Sin Emails',
      });
      await service.handleBuyGroupCancelledEvent({
        emails: ['c@example.com'],
        groupName: 'Fideos',
      });

      sendMailMock.mockRejectedValueOnce(new Error('SMTP timeout'));
      await expect(
        service.handleBuyGroupShippedEvent({
          emails: ['err@example.com'],
          groupName: 'Aceite',
        }),
      ).resolves.toBeUndefined();
    } finally {
      process.env = prevEnv;
    }
  });
});
