import { Controller, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AttachmentDto } from '@corral/shared';
import { Auth, type AuthContext } from '../../common/auth-context';
import { ZodPipe } from '../../common/zod';
import { ChatAccess, ChatAccessGuard } from '../chats/chat-access.guard';
import { uuidParam } from '../chats/dto/chats.dto';
import { AttachmentsService } from './attachments.service';
import { contentDisposition } from './file-type';

@Controller()
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  /** (2.6.2) Upload button and paste both end here: multipart with one `file` field. */
  @Post('chats/:chatId/attachments')
  @UseGuards(ChatAccessGuard)
  @ChatAccess('post')
  upload(@Auth() auth: AuthContext, @Param('chatId', new ZodPipe(uuidParam)) chatId: string, @Req() req: Request): Promise<AttachmentDto> {
    return this.attachments.upload(auth.userId, chatId, req);
  }

  /**
   * Authorized download (never static serving). Images are shown inline; everything else
   * is a download. `nosniff` + a sandbox CSP keep uploaded HTML/SVG from running as our origin.
   */
  @Get('attachments/:id')
  async download(@Auth() auth: AuthContext, @Param('id', new ZodPipe(uuidParam)) id: string, @Res() res: Response) {
    const { row, stream } = await this.attachments.open(auth.userId, id);
    res.setHeader('Content-Type', row.isImage ? row.mimeType : 'application/octet-stream');
    res.setHeader('Content-Length', String(row.sizeBytes));
    res.setHeader('Content-Disposition', contentDisposition(row.isImage ? 'inline' : 'attachment', row.originalName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // Short, private caching: access can be revoked (2.6.4).
    res.setHeader('Cache-Control', 'private, max-age=60');
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
}
