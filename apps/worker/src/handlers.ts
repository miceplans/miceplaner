import { summarizeDoc, type LlmClient } from '@miceplans/ai';
import type { EmbedDocJob, ParseFileJob } from '@miceplans/contracts';
import { chunksMissingEmbedding, createDocPage, getFile, hasVector, listUsers, markFile, reindexDocPage, saveDocBody, setChunkEmbeddings, setFileSummary, withContext, type Pool } from '@miceplans/db';
import type { Embedder } from '@miceplans/knowledge/embed';
import { toVectorLiteral } from '@miceplans/knowledge/embed';
import { parseFile, UnsupportedFileError } from '@miceplans/knowledge/parse';
import type { ObjectStore } from '@miceplans/storage';

export type Deps = {
  pool: Pool;
  store: ObjectStore;
  /** 없으면 임베딩을 만들지 않는다. */
  embedder: Embedder | null;
  /** 파싱이 끝난 문서의 임베딩 작업을 넣는다. 임베딩이 꺼져 있으면 호출하지 않는다. */
  enqueueEmbed: (job: EmbedDocJob) => Promise<void>;
  /** 없으면 요약을 만들지 않는다. */
  llm?: LlmClient | null;
  summaryTimeoutMs?: number;
};

/** 사용자에게 보이는 실패 사유는 짧게 자른다. */
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** 원본 바이트를 행의 저장 형식대로 정확히 읽는다. 압축이면 투명하게 풀고, 아니면 바이트 그대로 읽는다. */
const readOriginal = async (store: ObjectStore, key: string, storageCompressed: boolean): Promise<Uint8Array | undefined> =>
  storageCompressed ? store.get(key) : store.getStored(key);

/**
 * 원본을 읽어 Markdown으로 바꾸고 변환 문서·색인·상태를 한 트랜잭션에서 기록한다.
 * 작업 입력의 주체(업로더) 권한으로 실행하므로 그 사이 권한을 잃었다면 파일이 보이지 않아 건너뛴다.
 */
export function parseFileHandler(deps: Deps) {
  return async ({ fileId, ctx }: ParseFileJob, { final }: { final: boolean }): Promise<void> => {
    const file = await withContext(deps.pool, ctx, (db) => getFile(db, fileId));
    if (!file || file.status === 'ready') return; // 삭제됐거나 이미 처리됨 (재시도 안전)
    const fail = (message: string) => withContext(deps.pool, ctx, (db) => markFile(db, fileId, { status: 'failed', error: message }));
    try {
      const bytes = await readOriginal(deps.store, file.storageKey, file.storageCompressed);
      if (!bytes) throw new UnsupportedFileError('저장소에 원본이 없다');
      const { markdown } = await parseFile({ name: file.name, mime: file.mime, bytes });
      const docId = await withContext(deps.pool, ctx, async (db) => {
        const page = file.docId
          ? await saveDocBody(db, file.docId, { bodyMd: markdown })
          : await createDocPage(db, { eventId: file.eventId, title: file.name, visibility: 'members', bodyMd: markdown });
        if (!page) throw new UnsupportedFileError('변환 문서를 저장할 수 없다');
        await reindexDocPage(db, page);
        await markFile(db, fileId, { status: 'ready', docId: page.id });
        return page.id;
      });
      if (deps.embedder) await deps.enqueueEmbed({ docId, ctx });
      await summarize(deps, { fileId, title: file.name, markdown, ctx });
    } catch (error) {
      if (error instanceof UnsupportedFileError) return fail(error.message); // 다시 해도 같은 결과라 재시도하지 않는다
      if (final) return fail(`변환에 실패했다: ${reason(error)}`);
      throw error;
    }
  };
}

/**
 * 변환이 끝난 파일의 한 문장 요약을 만들어 저장한다. 요약은 보조 정보라 실패해도 파일 상태를 바꾸거나 재시도하지 않는다
 * (재시도하면 이미 끝난 변환과 LLM 호출을 다시 하게 된다). 이름 가림에는 업로더 권한으로 보이는 직원 이름을 쓴다.
 */
async function summarize(deps: Deps, { fileId, title, markdown, ctx }: { fileId: string; title: string; markdown: string; ctx: ParseFileJob['ctx'] }): Promise<void> {
  if (!deps.llm || !markdown.trim()) return;
  try {
    const names = await withContext(deps.pool, ctx, async (db) => (await listUsers(db)).map((u) => u.name));
    const summary = await summarizeDoc(deps.llm, { title, markdown, names, signal: AbortSignal.timeout(deps.summaryTimeoutMs ?? 30_000) });
    if (summary) await withContext(deps.pool, ctx, (db) => setFileSummary(db, fileId, summary));
  } catch (error) {
    console.warn(`파일 요약 실패 (${fileId}): ${reason(error)}`);
  }
}

/** 문서에서 임베딩이 비어 있는 청크만 채운다. 본문이 다시 색인되면 청크가 새로 생겨 다음 작업이 다시 채운다. */
export function embedDocHandler(deps: Pick<Deps, 'pool' | 'embedder'>) {
  return async ({ docId, ctx }: EmbedDocJob): Promise<void> => {
    if (!deps.embedder) return;
    const pending = await withContext(deps.pool, ctx, async (db) => ((await hasVector(db)) ? chunksMissingEmbedding(db, docId) : []));
    if (pending.length === 0) return;
    const vectors = await deps.embedder(pending.map((c) => `${c.heading}\n${c.content}`.trim()));
    await withContext(deps.pool, ctx, (db) => setChunkEmbeddings(db, pending.map((c) => c.id), vectors.map(toVectorLiteral)));
  };
}
