import type { FileDto, StartFileUploadResult } from '@miceplans/contracts';
import { DOWNLOAD_RANGE_BYTES, MAX_FILE_BYTES } from '@miceplans/contracts/limits';
import { http } from './http';

/**
 * 4MB 초과 파일의 청크 업로드 (명세 F-10). Vercel 본문 상한 때문에 브라우저가 조각으로 쪼개
 * 세션 인증을 유지한 API 경유로 올리고, 서버가 저장소에 조립한다. 서명 URL은 쓰지 않는다.
 * 실패하면 서버의 임시 조각을 최선으로 지우고 오류를 그대로 던진다(재시도는 처음부터).
 */
export async function uploadLargeFile(eventId: string, file: File, onProgress: (sentBytes: number) => void): Promise<void> {
  const started = await http<StartFileUploadResult>(`/events/${eventId}/files/uploads`, {
    method: 'POST',
    body: JSON.stringify({ name: file.name, sizeBytes: file.size, mime: file.type }),
  });
  const token = encodeURIComponent(started.uploadToken);
  const totalParts = Math.ceil(file.size / started.chunkSizeBytes);
  try {
    for (let part = 1; part <= totalParts; part++) {
      const chunk = file.slice((part - 1) * started.chunkSizeBytes, Math.min(part * started.chunkSizeBytes, file.size));
      await http(`/files/uploads/part?token=${token}&part=${part}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: chunk,
      });
      onProgress(Math.min(part * started.chunkSizeBytes, file.size));
    }
    await http(`/files/uploads/complete`, { method: 'POST', body: JSON.stringify({ uploadToken: started.uploadToken }) });
  } catch (error) {
    await http(`/files/uploads?token=${token}`, { method: 'DELETE' }).catch(() => undefined);
    throw error;
  }
}

/** 4MB 초과 원본은 서버 응답 상한 때문에 범위 요청으로 나눠 받아 브라우저에서 이어붙인다. */
export async function downloadLargeFile(file: Pick<FileDto, 'id' | 'sizeBytes'>): Promise<Blob> {
  const parts: Blob[] = [];
  for (let start = 0; start < file.sizeBytes; start += DOWNLOAD_RANGE_BYTES) {
    const end = Math.min(start + DOWNLOAD_RANGE_BYTES, file.sizeBytes) - 1;
    parts.push(await http<Blob>(`/files/${file.id}/download`, { headers: { range: `bytes=${start}-${end}` } }));
  }
  return new Blob(parts);
}

/** 대용량 경로가 필요한 크기인지 본다. */
export const isLargeFile = (sizeBytes: number): boolean => sizeBytes > MAX_FILE_BYTES;
