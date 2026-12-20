import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { ChatHistoryService } from './chat-history.service';
import { ArtifactsService } from './artifacts/artifacts.service';

@UseGuards(JwtAuthGuard)
@Controller('chat-history')
export class ChatHistoryController {
  constructor(private readonly svc: ChatHistoryService, private readonly artifacts: ArtifactsService) {}

  private uid(req: any): string {
    return req.user?.sub || req.user?.userId || req.user?.id;
  }

  // ── Conversations ──────────────────────────────────────────────
  @Get('conversations')
  list(@Req() req: any, @Query("q") q?: string) { return this.svc.listConversations(this.uid(req), q); }

  // A file or image the assistant made for this user (owner only).
  @Get('artifacts/:file')
  artifact(@Req() req: any, @Param('file') file: string, @Query('name') name: string, @Res() res: any) {
    const a = this.artifacts.read(this.uid(req), file);
    const fname = (name || file).replace(/["\r\n]/g, '').slice(0, 150);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(a.buf);
  }

  @Get('conversations/recent')
  recent(@Req() req: any, @Query('limit') limit?: string) {
    return this.svc.getRecentConversations(this.uid(req), limit ? +limit : 5);
  }

  @Post('conversations')
  create(@Req() req: any, @Body() body: { provider: string; model?: string }) {
    return this.svc.createConversation(this.uid(req), body.provider, body.model);
  }

  @Get('conversations/:id')
  get(@Req() req: any, @Param('id') id: string) {
    return this.svc.getConversation(this.uid(req), id);
  }

  @Delete('conversations/:id')
  delete(@Req() req: any, @Param('id') id: string) {
    return this.svc.deleteConversation(this.uid(req), id);
  }

  @Patch('conversations/:id/archive')
  archive(@Req() req: any, @Param('id') id: string) {
    return this.svc.archiveConversation(this.uid(req), id);
  }

  @Patch('conversations/:id/rename')
  rename(@Req() req: any, @Param('id') id: string, @Body() body: { title: string }) {
    return this.svc.renameConversation(this.uid(req), id, body.title);
  }

  @Patch('conversations/:id/settings')
  settings(@Req() req: any, @Param('id') id: string, @Body() body: { systemPrompt?: string | null; pinned?: boolean; model?: string }) {
    return this.svc.updateSettings(this.uid(req), id, body);
  }

  /** Show another branch: the one containing `messageId`. */
  @Patch('conversations/:id/current')
  current(@Req() req: any, @Param('id') id: string, @Body() body: { messageId: string }) {
    return this.svc.selectBranch(this.uid(req), id, body.messageId);
  }

  @Post('conversations/:id/fork')
  fork(@Req() req: any, @Param('id') id: string, @Body() body: { messageId?: string }) {
    return this.svc.forkConversation(this.uid(req), id, body?.messageId);
  }

  @Delete('conversations/:id/messages/:messageId')
  deleteBranch(@Req() req: any, @Param('id') id: string, @Param('messageId') messageId: string) {
    return this.svc.deleteBranch(this.uid(req), id, messageId);
  }

  // ── Messaging ────────────────────────────────────────────────
  @Post('conversations/:id/send')
  send(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { content: string; safeMode?: boolean; providerId?: string },
  ) {
    return this.svc.sendMessage(this.uid(req), id, body.content, body.safeMode ?? false, body.providerId);
  }

  /**
   * Streaming reply (Server-Sent Events): `start` (the stored user message), then `reasoning` / `delta`
   * text chunks as the model produces them, then `done` (or `error`). Closing the connection stops the model.
   */
  @Post('conversations/:id/stream')
  async stream(
    @Req() req: any,
    @Res() res: any,
    @Param('id') id: string,
    @Body() body: { content?: string; attachmentIds?: string[]; safeMode?: boolean; providerId?: string; regenerate?: boolean; regenerateOf?: string; editOf?: string; model?: string; reasoning?: boolean },
  ) {
    const userId = this.uid(req);
    const ctx = await this.svc.beginStream(userId, id, body); // validation errors are ordinary HTTP errors
    // No abort on client disconnect: the reply finishes and is saved even if the user logs out or leaves the page.
    const ctl = this.svc.beginRun(userId, id);
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    const emit = (event: string, data: any) => { if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    const beat = setInterval(() => { if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n'); }, 15000);
    try {
      emit('start', { userMessage: ctx.userMsg, parentId: ctx.replyParentId, model: ctx.provider.model, provider: ctx.provider.name });
      await this.svc.runStream(ctx, userId, emit, ctl.signal);
    } catch (e: any) {
      emit('error', { message: e?.message || 'خطای ناشناخته' });
    } finally {
      clearInterval(beat);
      this.svc.endRun(userId, id, ctl);
      if (!res.writableEnded) res.end();
    }
  }

  // The Stop button: aborts the reply in progress (a plain disconnect does not).
  @Post('conversations/:id/stop')
  stopReply(@Req() req: any, @Param('id') id: string) {
    return { stopped: this.svc.stopRun(this.uid(req), id) };
  }

  @Post('conversations/:id/compact')
  compact(@Req() req: any, @Param('id') id: string) {
    return this.svc.compactConversation(this.uid(req), id);
  }

  @Post('conversations/:id/extract-memories')
  extractMemories(@Req() req: any, @Param('id') id: string) {
    return this.svc.extractMemories(this.uid(req), id);
  }

  // ── Memory ───────────────────────────────────────────────────
  @Get('memory')
  getMemory(@Req() req: any) { return this.svc.getMemories(this.uid(req)); }

  @Post('memory')
  addMemory(@Req() req: any, @Body() body: { content: string }) {
    return this.svc.addMemory(this.uid(req), body.content);
  }

  @Patch('memory/:id')
  updateMemory(@Req() req: any, @Param('id') id: string, @Body() body: { content: string }) {
    return this.svc.updateMemory(this.uid(req), id, body.content);
  }

  @Delete('memory/:id')
  deleteMemory(@Req() req: any, @Param('id') id: string) {
    return this.svc.deleteMemory(this.uid(req), id);
  }
}
