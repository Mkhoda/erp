import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { DepartmentsController } from './departments.controller';
import { TimesheetsController } from './timesheets.controller';
import { HrmController } from './hrm.controller';
import { UsersService } from './users.service';
import { DepartmentsService } from './departments.service';
import { TimesheetsService } from './timesheets.service';
import { AttendanceModule } from '../attendance/attendance.module';
import { SessionsModule } from '../sessions/sessions.module';

@Module({
  imports: [AttendanceModule, SessionsModule],
  controllers: [UsersController, DepartmentsController, TimesheetsController, HrmController],
  providers: [UsersService, DepartmentsService, TimesheetsService],
})
export class HrmModule {}
