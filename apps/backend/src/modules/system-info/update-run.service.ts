import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';

// "Run update now" from the admin settings page. Starts ./update.sh detached (it restarts this
// very backend, so it must not be a child that dies with it) and reports progress by parsing the
// run log, which update.sh writes its @@STEP_* / @@UPDATE_DONE markers into.

const LOG_NAME = '.update-run.log';
// Steps of the native (non-docker) path in update.sh: Git pull, npm install, Prisma generate,
// Backend build, Prisma migrate, Frontend build, Free ports, Start backend, Start frontend, Nginx.
const TOTAL_STEPS = 10;
const STALE_MS = 20 * 60 * 1000; // no end marker and no output for this long → the run died
const TAIL_BYTES = 512 * 1024;
const LOG_LINES = 250;
const ANSI = /\x1b\[[0-9;]*m/g;

export type UpdateStepState = 'running' | 'ok' | 'fail';
export type UpdateStatus = {
  state: 'idle' | 'running' | 'success' | 'failed' | 'stale';
  startedAt: string | null;
  finishedAt: string | null;
  percent: number;
  totalSteps: number;
  steps: { name: string; status: UpdateStepState }[];
  log: string[];
};

@Injectable()
export class UpdateRunService {
  constructor(private prisma: PrismaService) {}

  private root() { return process.env.ERP_REPO_ROOT || process.cwd(); }
  private logPath() { return path.join(this.root(), LOG_NAME); }

  async start(adminId: string, ip?: string, userAgent?: string) {
    if (process.platform !== 'linux') {
      throw new BadRequestException('اجرای آپدیت از این پنل فقط روی سرور لینوکسی ممکن است');
    }
    const root = this.root();
    if (!fs.existsSync(path.join(root, 'update.sh'))) {
      throw new NotFoundException('فایل update.sh در ریشه پروژه پیدا نشد');
    }
    if (this.read().state === 'running') {
      throw new ConflictException('یک آپدیت هم‌اکنون در حال اجراست');
    }

    const fd = fs.openSync(this.logPath(), 'w');
    fs.writeSync(fd, `@@RUN_START|${new Date().toISOString()}|${adminId}\n`);
    const child = spawn('bash', ['-c', 'bash ./update.sh; echo "@@UPDATE_DONE|$?"'], {
      cwd: root,
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    child.on('error', () => { /* reported through the log on the next status poll */ });
    child.unref();
    fs.closeSync(fd);

    await this.prisma.auditLog.create({
      data: {
        adminId,
        action: 'SYSTEM_UPDATE_RUN',
        ipAddress: ip ?? null,
        userAgent: userAgent ?? null,
        details: {},
      },
    }).catch(() => { /* audit failure must not block the run */ });

    return { started: true };
  }

  status(): UpdateStatus {
    return this.read();
  }

  private read(): UpdateStatus {
    const empty: UpdateStatus = {
      state: 'idle', startedAt: null, finishedAt: null, percent: 0, totalSteps: TOTAL_STEPS, steps: [], log: [],
    };
    const p = this.logPath();
    if (!fs.existsSync(p)) return empty;

    const st = fs.statSync(p);
    const len = Math.min(st.size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(p, 'r');
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);

    let lines = buf.toString('utf8').replace(ANSI, '').split('\n');
    if (st.size > len) lines = lines.slice(1); // first line may be cut in the middle

    let startedAt: string | null = null;
    let doneRc: string | null = null;
    const steps: UpdateStatus['steps'] = [];
    for (const line of lines) {
      if (line.startsWith('@@RUN_START|')) startedAt = line.split('|')[1] ?? null;
      else if (line.startsWith('@@STEP_START|')) steps.push({ name: line.slice(13), status: 'running' });
      else if (line.startsWith('@@STEP_DONE|')) this.mark(steps, line.slice(12), 'ok');
      else if (line.startsWith('@@STEP_FAIL|')) this.mark(steps, line.slice(12), 'fail');
      else if (line.startsWith('@@UPDATE_DONE|')) doneRc = line.slice(14).trim();
    }

    let state: UpdateStatus['state'];
    if (doneRc !== null) state = doneRc === '0' ? 'success' : 'failed';
    else if (Date.now() - st.mtimeMs > STALE_MS) state = 'stale';
    else state = 'running';

    const okCount = steps.filter(s => s.status === 'ok').length;
    const percent = state === 'success' ? 100 : Math.min(95, Math.round((okCount / TOTAL_STEPS) * 100));
    const visible = lines.filter(l => !l.startsWith('@@')).slice(-LOG_LINES);

    return {
      state,
      startedAt,
      finishedAt: doneRc !== null ? st.mtime.toISOString() : null,
      percent,
      totalSteps: TOTAL_STEPS,
      steps,
      log: visible,
    };
  }

  private mark(steps: UpdateStatus['steps'], name: string, status: UpdateStepState) {
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].name === name && steps[i].status === 'running') { steps[i].status = status; return; }
    }
    steps.push({ name, status });
  }
}
