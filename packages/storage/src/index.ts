import { mkdir, open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * 업로드 원본 저장소. 자격 증명은 서버 런타임에만 있고 브라우저에는 키도 서명 URL도 날아가지 않는다(다운로드는 API가 대신 읽어 준다).
 * get은 gzip으로 저장된 객체의 압축을 풀어 원본 바이트를 돌려주고, getStored·getStoredRange는 저장된 바이트 그대로를 다룬다.
 */
export type ObjectStore = {
  put: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  /** 압축 없이 바이트를 그대로 저장한다. 범위 다운로드가 필요한 대용량 원본과 청크 조각은 이 경로로 저장한다. */
  putRaw: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  /** 원본 바이트를 돌려준다. gzipStore는 압축을 푼다(저장된 바이트가 gzip 매직으로 시작핮 않으면 그대로다). */
  get: (key: string) => Promise<Uint8Array | undefined>;
  /** 저장된 바이트 그대로를 읽는다(압축을 풀지 않는다). putRaw 객체의 정확한 읽기와 저장 형식 감지에 쓴다. */
  getStored: (key: string) => Promise<Uint8Array | undefined>;
  /** 저장된 바이트의 [start, end] 구간을 그대로 읽는다(압축을 풀지 않는다). 범위 다운로드에 쓴다. */
  getStoredRange: (key: string, start: number, end: number) => Promise<Uint8Array | undefined>;
  delete: (key: string) => Promise<void>;
  /** 접두사로 시작하는 객체 키 목록. 청크 업로드의 조각 검사·정리에 쓴다. */
  list: (prefix: string) => Promise<string[]>;
};

const NO_SUCH_KEY = (error: unknown) => (error as { name?: string }).name === 'NoSuchKey';

export function s3Store(opts: { bucket: string; region?: string; endpoint?: string }): ObjectStore {
  const client = new S3Client({ region: opts.region ?? 'ap-northeast-2', endpoint: opts.endpoint, forcePathStyle: Boolean(opts.endpoint) });
  const putObject = async (key: string, bytes: Uint8Array, contentType: string) => {
    await client.send(new PutObjectCommand({ Bucket: opts.bucket, Key: key, Body: bytes, ContentType: contentType, ServerSideEncryption: opts.endpoint ? undefined : 'AES256' }));
  };
  const getObject = async (key: string, range?: string) => {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: opts.bucket, Key: key, Range: range }));
      return await res.Body?.transformToByteArray();
    } catch (error) {
      if (NO_SUCH_KEY(error)) return undefined;
      throw error;
    }
  };
  return {
    put: putObject,
    putRaw: putObject,
    get: (key) => getObject(key),
    getStored: (key) => getObject(key),
    getStoredRange: (key, start, end) => getObject(key, `bytes=${start}-${end}`),
    delete: async (key) => { await client.send(new DeleteObjectCommand({ Bucket: opts.bucket, Key: key })); },
    list: async (prefix) => {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const res = await client.send(new ListObjectsV2Command({ Bucket: opts.bucket, Prefix: prefix, ContinuationToken: token }));
        for (const item of res.Contents ?? []) if (item.Key) keys.push(item.Key);
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
}

/** 로컬 개발·테스트용 파일 시스템 저장소. 키가 디렉터리 밖으로 나가지 못하게 막는다. */
export function fsStore(dir: string): ObjectStore {
  const root = normalize(dir) + sep;
  const path = (key: string) => {
    const p = normalize(join(dir, key));
    if (!p.startsWith(root)) throw new Error('잘못된 저장소 키');
    return p;
  };
  return {
    put: async (key, bytes) => { await mkdir(dirname(path(key)), { recursive: true }); await writeFile(path(key), bytes); },
    putRaw: async (key, bytes) => { await mkdir(dirname(path(key)), { recursive: true }); await writeFile(path(key), bytes); },
    get: async (key) => { try { return new Uint8Array(await readFile(path(key))); } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return undefined; throw e; } },
    getStored: async (key) => { try { return new Uint8Array(await readFile(path(key))); } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return undefined; throw e; } },
    getStoredRange: async (key, start, end) => {
      let handle;
      try {
        handle = await open(path(key), 'r');
        const buffer = Buffer.alloc(Math.max(0, end - start + 1));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } catch (e) {
        if ((e as { code?: string }).code === 'ENOENT') return undefined;
        throw e;
      } finally {
        await handle?.close();
      }
    },
    delete: async (key) => { await rm(path(key), { force: true }); },
    list: async (prefix) => {
      const keys: string[] = [];
      const walk = async (target: string): Promise<void> => {
        let entries;
        try {
          entries = await readdir(target, { withFileTypes: true });
        } catch {
          return; // 없는 디렉터리는 빈 목록
        }
        for (const entry of entries) {
          const full = join(target, entry.name);
          if (entry.isDirectory()) await walk(full);
          else keys.push(full.slice(root.length).split(sep).join('/'));
        }
      };
      await walk(path(prefix));
      return keys;
    },
  };
}

const isGzip = (bytes: Uint8Array) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

/**
 * 저장 용량을 줄이려고 put으로 저장한 원본을 gzip으로 압축하고 get에서 푼다. 호출자에게는 원본 바이트만 보인다.
 * 압축 도입 전에 올린 객체는 gzip 매직 바이트가 없어 그대로 돌려준다(지원 형식은 모두 이 바이트로 시작하지 않는다).
 * putRaw로 압축 없이 저장한 객체(대용량 원본·청크 조각)는 getStored·getStoredRange로 바이트 그대로 읽는다.
 * get은 저장 바이트가 gzip 매직으로 시작하면(put 경로) 풀어 주고, 그 외에는 그대로 돌려준다.
 */
export function gzipStore(inner: ObjectStore): ObjectStore {
  return {
    put: (key, bytes, contentType) => inner.put(key, gzipSync(bytes), contentType),
    putRaw: (key, bytes, contentType) => inner.putRaw(key, bytes, contentType),
    get: async (key) => {
      const bytes = await inner.getStored(key);
      if (!bytes || !isGzip(bytes)) return bytes;
      try {
        return new Uint8Array(gunzipSync(bytes));
      } catch {
        return bytes; // gzip 매직으로 시작하는 비압축 원본은 그대로 돌려준다
      }
    },
    getStored: (key) => inner.getStored(key),
    getStoredRange: (key, start, end) => inner.getStoredRange(key, start, end),
    delete: (key) => inner.delete(key),
    list: (prefix) => inner.list(prefix),
  };
}

/** 환경 변수에서 저장소를 고른다. S3_BUCKET이 있으면 S3, FILES_DIR이 있으면 로컬, 둘 다 없으면 null(업로드는 503). 둘 다 gzip으로 감싼다. */
export function storeFromEnv(env: NodeJS.ProcessEnv = process.env): ObjectStore | null {
  if (env.S3_BUCKET) return gzipStore(s3Store({ bucket: env.S3_BUCKET, region: env.S3_REGION, endpoint: env.S3_ENDPOINT }));
  if (env.FILES_DIR) return gzipStore(fsStore(env.FILES_DIR));
  return null;
}
