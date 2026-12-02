import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { ClientErrorsController } from './client-errors.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ClientErrorsController],
})
export class ClientErrorsModule {}
