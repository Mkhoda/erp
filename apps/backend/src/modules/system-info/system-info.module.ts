import { Module } from '@nestjs/common';
import { SystemInfoService } from './system-info.service';
import { SystemInfoController } from './system-info.controller';
import { UpdateRunService } from './update-run.service';

@Module({
  controllers: [SystemInfoController],
  providers: [SystemInfoService, UpdateRunService],
})
export class SystemInfoModule {}
