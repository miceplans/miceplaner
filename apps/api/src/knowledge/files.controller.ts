import { BadRequestException, Controller, Delete, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, PayloadTooLargeException, Post, Put, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { IncomingMessage } from 'node:http';
import {
  completeFileUploadBody, fileUploadPartQuery, fileUploadTokenQuery, listFilesQuery, moveFileBody, startFileUploadBody, uploadFileFields,
  FILE_CHUNK_TOO_LARGE_MESSAGE, FILE_UPLOAD_CHUNK_BYTES,
  type CompleteFileUploadBody, type FileUploadPartQuery, type FileUploadTokenQuery, type ListFilesQuery, type MoveFileBody, type StartFileUploadBody, type StartFileUploadResult, type UploadFileFields,
} from '@miceplans/contracts';
import { Auth, type AuthUser } from '../common/auth';
import { RangeNotSatisfiableException } from '../common/http';
import { Returns } from '../common/openapi';
import { ZodBody, ZodMultipartFields, ZodQuery } from '../common/zod';
import { FilesService, type Upload } from './files.service';
import { SingleFileUpload } from './upload.interceptor';

/** express Response 중 쓰는 부분만. */
type Out = { status: (code: number) => Out; setHeader: (name: string, value: string) => void; end: (body: Buffer) => void };

@ApiTags('files')
@Controller()
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  @Post('events/:eventId/files')
  @ApiOperation({ operationId: 'uploadEventFile', summary: '파일 업로드 (PM·AM, 최대 4MB). 원본은 저장소에 두고 worker가 변환·색인한다' })
  @ApiConsumes('multipart/form-data')
  @ApiCreatedResponse({ schema: { $ref: '#/components/schemas/FileDto' } })
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, itemId: { type: 'string', format: 'uuid', nullable: true } } } })
  // 상한(4MB)을 넘으면 multer가 413으로 끊는다. 파일은 메모리에 올라오므로 상한을 작게 유지한다.
  @UseInterceptors(SingleFileUpload())
  upload(
    @Auth() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @UploadedFile() file: Upload | undefined,
    @ZodMultipartFields(uploadFileFields) fields: UploadFileFields,
  ) {
    return this.files.upload(user, eventId, file, fields.itemId ?? null);
  }

  @Post('events/:eventId/files/uploads')
  @ApiOperation({ operationId: 'startFileUpload', summary: '4MB 초과 파일 청크 업로드 시작 (PM·AM, 최대 50MB). uploadToken으로 조각을 올리고 complete로 완성한다' })
  @Returns('StartFileUploadResult', { created: true })
  startUpload(
    @Auth() user: AuthUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @ZodBody(startFileUploadBody) body: StartFileUploadBody,
  ): Promise<StartFileUploadResult> {
    return this.files.startUpload(user, eventId, body);
  }

  @Put('files/uploads/part')
  @HttpCode(200)
  @ApiOperation({ operationId: 'uploadFilePart', summary: `조각 업로드 (본문 raw, 최대 ${FILE_UPLOAD_CHUNK_BYTES / 1024 / 1024}MB). part는 1부터 시작하는 조각 번호` })
  @ApiConsumes('application/octet-stream')
  @ApiOkResponse({ schema: { $ref: '#/components/schemas/FileUploadPartResult' } })
  async uploadPart(
    @Auth() user: AuthUser,
    @ZodQuery(fileUploadPartQuery) query: FileUploadPartQuery,
    @Req() req: IncomingMessage,
  ) {
    const bytes = await readCappedBody(req, FILE_UPLOAD_CHUNK_BYTES);
    return this.files.uploadPart(user, query, bytes);
  }

  @Post('files/uploads/complete')
  @ApiOperation({ operationId: 'completeFileUpload', summary: '청크 업로드 완성. 조각을 모아 원본을 저장하고 파일을 만들며 변환 작업을 넣는다' })
  @ApiCreatedResponse({ schema: { $ref: '#/components/schemas/FileDto' } })
  completeUpload(@Auth() user: AuthUser, @ZodBody(completeFileUploadBody) body: CompleteFileUploadBody) {
    return this.files.completeUpload(user, body);
  }

  @Delete('files/uploads')
  @HttpCode(204)
  @ApiOperation({ operationId: 'abortFileUpload', summary: '청크 업로드 중단. 임시 조각을 지운다' })
  abortUpload(@Auth() user: AuthUser, @ZodQuery(fileUploadTokenQuery) query: FileUploadTokenQuery) {
    return this.files.abortUpload(user, query);
  }

  @Get('events/:eventId/files')
  @ApiOperation({ summary: '행사 파일 목록 (변환 전에는 PM·AM만, 변환 후에는 변환 문서를 볼 수 있는 사람). itemId로 특정 항목 첨부만 필터링', operationId: 'listEventFiles' })
  @ApiOkResponse({ schema: { type: 'array', items: { $ref: '#/components/schemas/FileDto' } } })
  list(@Auth() user: AuthUser, @Param('eventId', ParseUUIDPipe) eventId: string, @ZodQuery(listFilesQuery) query: ListFilesQuery) {
    return this.files.list(user, eventId, query);
  }

  @Get('files/:id')
  @ApiOperation({ summary: '파일 상태 (pending·ready·failed와 실패 사유)' })
  @Returns('FileDto')
  get(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.files.get(user, id);
  }

  @Patch('files/:id')
  @ApiOperation({ summary: '첨부 대상 항목 이동 (PM·AM). null이면 행사 루트 첨부로 옮긴다. 같은 행사의 항목이어야 한다' })
  @Returns('FileDto')
  move(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZodBody(moveFileBody) body: MoveFileBody) {
    return this.files.move(user, id, body);
  }

  @Get('files/:id/download')
  @ApiProduces('application/octet-stream')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiOperation({ operationId: 'downloadFile', summary: '원본 다운로드 (API가 저장소에서 읽어 전달한다. 저장소 자격 증명·서명 URL을 브라우저에 주지 않는다). 4MB 초과 원본은 Range 요청으로 나눠 받는다' })
  async download(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: IncomingMessage, @Res() res: Out) {
    const range = this.parseRange(req.headers.range);
    let file;
    try {
      file = await this.files.download(user, id, range);
    } catch (error) {
      // RFC 7233: 416은 Content-Range: bytes */총크기를 함께 돌려준다.
      if (error instanceof RangeNotSatisfiableException) {
        res.status(416);
        res.setHeader('content-range', `bytes */${error.totalBytes}`);
        res.setHeader('content-type', 'application/json');
        res.end(Buffer.from(JSON.stringify({ message: error.message, statusCode: 416 })));
        return;
      }
      throw error;
    }
    res.status(file.status);
    res.setHeader('content-type', file.mime);
    res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('accept-ranges', 'bytes');
    if (file.status === 206) res.setHeader('content-range', `bytes ${file.start}-${file.end}/${file.total}`);
    res.end(Buffer.from(file.bytes));
  }

  @Delete('files/:id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteFile', summary: '파일 삭제 (soft delete, PM·AM, 변환 문서·색인 제거, 감사 로그)' })
  remove(@Auth() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.files.remove(user, id);
  }

  /**
   * `Range: bytes=시작-끝` 헤더를 읽는다. 없거나 `시작-`처럼 끝이 비면 끝까지로 본다.
   * 접미사(`bytes=-500`)나 여러 구간은 지원하지 않는다(그런 요청은 통째로 받는 기본 경로로 본다).
   */
  private parseRange(header: string | undefined): { start: number; end: number } | null {
    if (!header) return null;
    const match = /^bytes=(\d+)-(\d*)$/i.exec(header.trim()); // 단위는 대소문자를 가리지 않는다(RFC 7233)
    if (!match) return null;
    return { start: Number(match[1]), end: match[2] ? Number(match[2]) : Number.MAX_SAFE_INTEGER };
  }
}

/** 조각 본문을 청크 상한까지 읽는다. 넘치면 나머지를 배수(drain)하며 413으로 응답한다(연결을 끊지 않는다). */
function readCappedBody(req: IncomingMessage, cap: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const rejectTooLarge = () => {
      reject(new PayloadTooLargeException(FILE_CHUNK_TOO_LARGE_MESSAGE));
      req.resume(); // 남은 본문을 버려서 클라이언트 쓰기 오류(EPIPE) 없이 응답을 끝낸다
    };
    const length = Number(req.headers['content-length'] ?? 0);
    if (length > cap) {
      rejectTooLarge();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > cap) {
        rejectTooLarge();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (error: Error & { code?: string }) => {
      // 클라이언트가 올리다 끊으면 500이 아니라 400으로 기록한다(모니터링 오염 방지).
      if (error.code === 'ECONNRESET' || error.code === 'ECONNABORTED') reject(new BadRequestException('[400] 업로드가 중간에 끊겼습니다. 다시 올리세요.'));
      else reject(error);
    });
  });
}
