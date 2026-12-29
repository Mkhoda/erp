import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body,
  Req, UseGuards, UseInterceptors, UploadedFile,
  ForbiddenException, BadRequestException,
} from '@nestjs/common';
import { ChatUploadInterceptor } from './chat-upload.interceptor';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { ConversationsService } from './conversations.service';
import { MessagesService } from './messages.service';
import { GroupsService } from './groups.service';
import { MessagingGateway } from './messaging.gateway';
import { PrismaService } from '../../prisma/prisma.service';

@Controller('messaging')
@UseGuards(JwtAuthGuard)
export class MessagingController {
  constructor(
    private convs: ConversationsService,
    private msgs: MessagesService,
    private groups: GroupsService,
    private gateway: MessagingGateway,
    private prisma: PrismaService,
  ) {}

  @Get('conversations')
  getConversations(@Req() req: any) {
    return this.convs.listForUser(req.user.userId);
  }

  @Post('conversations')
  async createConversation(@Req() req: any, @Body() body: { userId: string }) {
    if (!body.userId) throw new BadRequestException('userId required');
    const conv = await this.convs.findOrCreateDirect(req.user.userId, body.userId);
    this.gateway.joinAllSockets(req.user.userId, conv.id);
    this.gateway.joinAllSockets(body.userId, conv.id);
    return conv;
  }

  @Get('conversations/:id')
  async getConversation(@Req() req: any, @Param('id') id: string) {
    const conv = await this.convs.get(id, req.user.userId);
    if (!conv) throw new ForbiddenException();
    return conv;
  }

  @Post('groups')
  createGroup(@Req() req: any, @Body() body: { name?: string; userIds?: string[] }) {
    return this.groups.create(req.user.userId, body);
  }

  @Patch('groups/:id')
  renameGroup(@Req() req: any, @Param('id') id: string, @Body() body: { name?: string }) {
    return this.groups.rename(req.user.userId, id, body?.name);
  }

  @Post('groups/:id/members')
  addMembers(@Req() req: any, @Param('id') id: string, @Body() body: { userIds?: string[] }) {
    return this.groups.addMembers(req.user.userId, id, body?.userIds);
  }

  @Patch('groups/:id/members/:userId')
  setMemberRole(@Req() req: any, @Param('id') id: string, @Param('userId') userId: string, @Body() body: { role?: string }) {
    return this.groups.setRole(req.user.userId, id, userId, body?.role);
  }

  // Also how a member leaves the group: with their own id
  @Delete('groups/:id/members/:userId')
  removeMember(@Req() req: any, @Param('id') id: string, @Param('userId') userId: string) {
    return this.groups.removeMember(req.user.userId, id, userId);
  }

  @Post('forward')
  forward(@Req() req: any, @Body() body: { messageIds?: string[]; conversationIds?: string[] }) {
    return this.groups.forward(req.user.userId, body);
  }

  @Post('conversations/:id/messages')
  async sendMessage(
    @Req() req: any,
    @Param('id') convId: string,
    @Body() body: { content?: string; type?: string; replyToId?: string },
  ) {
    if (!(await this.convs.isMember(convId, req.user.userId))) throw new ForbiddenException();
    // SYSTEM lines are written by the server only
    if (body.type && !['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT'].includes(body.type)) throw new BadRequestException('نوع پیام نامعتبر است');
    if (!body.content?.trim() && !body.type) throw new BadRequestException('content required');
    const msg = await this.msgs.create({
      conversationId: convId,
      senderId: req.user.userId,
      content: body.content,
      type: body.type || 'TEXT',
      replyToId: body.replyToId,
    });
    this.gateway.announceMessage(convId, req.user.userId, msg);
    return msg;
  }

  @Post('conversations/:id/read')
  async markRead(@Req() req: any, @Param('id') convId: string) {
    if (!(await this.convs.isMember(convId, req.user.userId))) throw new ForbiddenException();
    await this.msgs.markRead(convId, req.user.userId);
    return { ok: true };
  }

  @Get('conversations/:id/messages')
  async getMessages(
    @Req() req: any,
    @Param('id') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    if (!(await this.convs.isMember(id, req.user.userId))) throw new ForbiddenException();
    return this.msgs.list(id, cursor, limit ? parseInt(limit, 10) : 30);
  }

  @Post('conversations/:id/upload')
  // Size limit comes from ChatSettings.maxFileSizeMb (read per request), see chat-upload.interceptor.ts
  @UseInterceptors(ChatUploadInterceptor)
  async uploadFile(
    @Req() req: any,
    @Param('id') convId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!(await this.convs.isMember(convId, req.user.userId))) throw new ForbiddenException();
    if (!file) throw new BadRequestException('No file provided');

    const type = getMsgType(file.mimetype);
    const msg = await this.msgs.create({
      conversationId: convId,
      senderId: req.user.userId,
      type,
      content: file.originalname,
      attachments: [{
        url: `/uploads/chat/${file.filename}`,
        name: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
        type,
      }],
    });
    this.gateway.announceMessage(convId, req.user.userId, msg);
    return msg;
  }

  @Get('unread')
  async getUnread(@Req() req: any) {
    const count = await this.msgs.getUnreadCount(req.user.userId);
    return { count };
  }

  @Get('users')
  getUsers(@Req() req: any) {
    return this.convs.listUsers(req.user.userId);
  }

  // Admin endpoints
  @Get('settings')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async getSettings() {
    return this.prisma.chatSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton' },
      update: {},
    });
  }

  @Patch('settings')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  async updateSettings(@Body() body: any, @Req() req: any) {
    return this.prisma.chatSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', ...body, updatedById: req.user.userId },
      update: { ...body, updatedById: req.user.userId },
    });
  }
}

function getMsgType(mime: string): string {
  if (mime.startsWith('image/')) return 'IMAGE';
  if (mime.startsWith('video/')) return 'VIDEO';
  if (mime.startsWith('audio/')) return 'AUDIO';
  return 'DOCUMENT';
}
