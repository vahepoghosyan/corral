import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { createTransport, type Transporter } from 'nodemailer';
import { AppConfig } from '../config/app-config';
import { MAIL_JOBS, QUEUES, SendMailJob } from './jobs.constants';

/** Sends email over SMTP (Mailpit in compose). Retries come from the queue's default job options. */
@Processor(QUEUES.mail)
export class MailProcessor extends WorkerHost {
  private readonly logger = new Logger(MailProcessor.name);
  private readonly transport: Transporter;

  constructor(private readonly config: AppConfig) {
    super();
    this.transport = createTransport({
      host: config.get('SMTP_HOST'),
      port: config.get('SMTP_PORT'),
      secure: false,
    });
  }

  async process(job: Job): Promise<void> {
    if (job.name !== MAIL_JOBS.send) {
      this.logger.warn(`unknown job ${job.name}`);
      return;
    }
    const { to, subject, text } = job.data as SendMailJob;
    await this.transport.sendMail({ from: this.config.get('MAIL_FROM'), to, subject, text });
    this.logger.log(`mail sent: "${subject}"`);
  }
}
