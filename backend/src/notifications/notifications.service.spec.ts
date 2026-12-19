import * as http from 'node:http';
import { Logger } from '@nestjs/common';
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
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_API_BASE_URL;
    sendMailMock = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    service = new NotificationsService();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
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

  describe('Brevo HTTP API transport', () => {
    let server: http.Server;
    let baseUrl: string;
    let receivedRequests: Array<{
      method?: string;
      url?: string;
      headers: http.IncomingHttpHeaders;
      body: any;
    }>;
    let handler: (req: http.IncomingMessage, res: http.ServerResponse, body: any) => void;

    beforeAll(async () => {
      server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          const parsed = raw ? JSON.parse(raw) : null;
          receivedRequests.push({
            method: req.method,
            url: req.url,
            headers: req.headers,
            body: parsed,
          });
          handler(req, res, parsed);
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${address.port}`;
    });

    beforeEach(() => {
      receivedRequests = [];
      process.env.NODE_ENV = 'test';
      process.env.BREVO_API_KEY = 'test-brevo-key';
      process.env.BREVO_API_BASE_URL = `${baseUrl}/`;
      process.env.MAIL_FROM = '"Redeco" <sender@example.com>';
      handler = (_req, res) => {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messageIds: ['m-1', 'm-2'] }));
      };
    });

    afterAll(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    });

    it('sends group emails via POST /v3/smtp/email using deduplicated messageVersions without root to', async () => {
      (nodemailer.createTransport as jest.Mock).mockClear();
      const brevoService = new NotificationsService();
      expect(nodemailer.createTransport).not.toHaveBeenCalled();

      await brevoService.handleBuyGroupConsolidatedEvent({
        emails: ['vecino1@example.com', 'VECINO1@EXAMPLE.COM', 'vecino2@example.com'],
        groupName: 'Yerba Orgánica',
      });

      expect(receivedRequests).toHaveLength(1);
      const req = receivedRequests[0];
      expect(req.method).toBe('POST');
      expect(req.url).toBe('/v3/smtp/email');
      expect(req.headers['api-key']).toBe('test-brevo-key');
      expect(req.body.sender).toEqual({ name: 'Redeco', email: 'sender@example.com' });
      expect(req.body.to).toBeUndefined();
      expect(req.body.messageVersions).toEqual([
        { to: [{ email: 'vecino1@example.com' }] },
        { to: [{ email: 'vecino2@example.com' }] },
      ]);
      expect(req.body.textContent).toContain('Yerba Orgánica');
      expect(req.body.htmlContent).toContain('Yerba Orgánica');
    });

    it('sends single direct emails and handles bare and invalid MAIL_FROM values', async () => {
      handler = (_req, res) => {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messageId: 'single-msg-1' }));
      };
      process.env.MAIL_FROM = 'bare-sender@example.com';
      const bareService = new NotificationsService();

      await bareService.handleBuyGroupRetrievedEvent({
        email: 'solo@example.com',
        groupName: 'Arroz',
      });

      expect(receivedRequests[0].body.sender).toEqual({ email: 'bare-sender@example.com' });
      expect(receivedRequests[0].body.to).toEqual([{ email: 'solo@example.com' }]);
      expect(receivedRequests[0].body.messageVersions).toBeUndefined();

      process.env.MAIL_FROM = '"Invalid" <not-an-email>';
      const fallbackAngleService = new NotificationsService();
      await fallbackAngleService.handleBuyGroupRetrievedEvent({
        email: 'solo2@example.com',
        groupName: 'Fideos',
      });
      expect(receivedRequests[1].body.sender).toEqual({ email: 'no-reply@redeco.com.ar' });

      process.env.MAIL_FROM = 'invalid-sender';
      const fallbackBareService = new NotificationsService();
      await fallbackBareService.handleBuyGroupRetrievedEvent({
        email: 'solo3@example.com',
        groupName: 'Harina',
      });
      expect(receivedRequests[2].body.sender).toEqual({ email: 'no-reply@redeco.com.ar' });
    });

    it('handles Brevo HTTP errors, non-JSON 200 responses, and network failures without throwing or leaking api key', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const brevoService = new NotificationsService();

      handler = (_req, res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'unauthorized', message: 'Key rejected' }));
      };
      await expect(
        brevoService.handleBuyGroupShippedEvent({
          emails: ['a@example.com'],
          groupName: 'Aceite',
        }),
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Brevo email API failed (HTTP 401)'),
      );
      expect(errorSpy.mock.calls.flat().join(' ')).not.toContain('test-brevo-key');

      handler = (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
      };
      await expect(
        brevoService.handleBuyGroupShippedEvent({
          emails: ['b@example.com'],
          groupName: 'Leche',
        }),
      ).resolves.toBeUndefined();

      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Connection reset'));
      await expect(
        brevoService.handleBuyGroupShippedEvent({
          emails: ['c@example.com'],
          groupName: 'Azúcar',
        }),
      ).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error sending email via Brevo API: Connection reset'),
      );
    });

    it('does not warn in production when BREVO_API_KEY is set without MAIL_HOST and ignores BREVO_API_BASE_URL', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      (nodemailer.createTransport as jest.Mock).mockClear();

      process.env.NODE_ENV = 'production';
      delete process.env.MAIL_HOST;
      process.env.BREVO_API_KEY = 'prod-brevo-key';
      process.env.BREVO_API_BASE_URL = 'https://evil.example.com';

      const prodService = new NotificationsService();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(nodemailer.createTransport).not.toHaveBeenCalled();
      expect((prodService as any).brevoApiBaseUrl).toBe('https://api.brevo.com');
    });

    it('rejects non-loopback or non-http BREVO_API_BASE_URL overrides in NODE_ENV=test', () => {
      process.env.NODE_ENV = 'test';
      process.env.BREVO_API_BASE_URL = 'http://example.com';
      expect(() => new NotificationsService()).toThrow(/BREVO_API_BASE_URL/);

      process.env.BREVO_API_BASE_URL = 'https://127.0.0.1:9999';
      expect(() => new NotificationsService()).toThrow(/BREVO_API_BASE_URL/);
    });
  });
});
