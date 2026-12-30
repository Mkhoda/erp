import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { HrmModule } from './hrm/hrm.module';
import { ReportsController } from './reports.controller';
import { AssetsModule } from './assets/assets.module';
import { PermissionsModule } from './permissions/permissions.module';
import { AiSettingsModule } from './ai-settings/ai-settings.module';
import { RequestLogsModule } from './request-logs/request-logs.module';
import { ClientErrorsModule } from './client-errors/client-errors.module';
import { NavigationModule } from './navigation/navigation.module';
import { ChatHistoryModule } from './chat-history/chat-history.module';
import { TodosModule } from './todos/todos.module';
import { QuotaModule } from './quota/quota.module';
import { AttendanceModule } from './attendance/attendance.module';
import { SessionsModule } from './sessions/sessions.module';
import { AuthSettingsModule } from './auth-settings/auth-settings.module';
import { MessagingModule } from './messaging/messaging.module';
import { SystemSettingsModule } from './system-settings/system-settings.module';
import { TicketsModule } from './tickets/tickets.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PushModule } from './push/push.module';
import { WorkLogModule } from './work-log/work-log.module';
import { AiAssistantModule } from './ai-assistant/ai-assistant.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { PerformanceModule } from './performance/performance.module';
import { GamesModule } from './games/games.module';
import { SystemInfoModule } from './system-info/system-info.module';
import { LoggingInterceptor } from '../common/logging.interceptor';

@Module({
  imports: [
    PrismaModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        process.env.NODE_ENV === 'production' ? '.env.production' : '',
        '.env',
      ].filter(Boolean) as string[],
    }),
    AuthModule,
    HrmModule,
    AssetsModule,
    PermissionsModule,
    AiSettingsModule,
    RequestLogsModule,
    ClientErrorsModule,
    NavigationModule,
    ChatHistoryModule,
    TodosModule,
    QuotaModule,
    AttendanceModule,
    SessionsModule,
    AuthSettingsModule,
    SystemSettingsModule,
    MessagingModule,
    TicketsModule,
    NotificationsModule,
    PushModule,
    WorkLogModule,
    AiAssistantModule,
    AnalyticsModule,
    PerformanceModule,
    GamesModule,
    SystemInfoModule,
  ],
  controllers: [ReportsController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule {}
