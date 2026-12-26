import {
  BadRequestException, CallHandler, ExecutionContext, Injectable, NestInterceptor, PayloadTooLargeException,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import multer = require('multer');
import { extname } from 'path';
import { PrismaService } from '../../prisma/prisma.service';

// Hard ceiling even if the admin enters more (nginx also allows 100M).
export const CHAT_UPLOAD_HARD_MAX_MB = 100;
const DEFAULT_MAX_MB = 100; // default when ChatSettings.maxFileSizeMb is not set

/**
 * Multer with the size limit read from ChatSettings.maxFileSizeMb at request time.
 * The file is rejected while it is being received (before it is kept on disk).
 */
@Injectable()
export class ChatUploadInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const row = await this.prisma.chatSettings.findUnique({ where: { id: 'singleton' }, select: { maxFileSizeMb: true } });
    const mb = Math.min(CHAT_UPLOAD_HARD_MAX_MB, Math.max(1, row?.maxFileSizeMb ?? DEFAULT_MAX_MB));
    const upload = multer({
      storage: multer.diskStorage({
        destination: './uploads/chat',
        filename: (_, file, cb) => {
          const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
          cb(null, `${unique}${extname(file.originalname)}`);
        },
      }),
      limits: { fileSize: mb * 1024 * 1024 },
    }).single('file');

    const ctx = context.switchToHttp();
    await new Promise<void>((resolve, reject) =>
      upload(ctx.getRequest(), ctx.getResponse(), (err: any) => {
        if (!err) return resolve();
        if (err.code === 'LIMIT_FILE_SIZE') return reject(new PayloadTooLargeException(`حجم فایل بیش از ${mb} مگابایت است`));
        reject(new BadRequestException('دریافت فایل ناموفق بود'));
      }),
    );
    return next.handle();
  }
}
