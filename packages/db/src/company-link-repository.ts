import type { PoolClient } from 'pg';

export type CompanyLinkRow = { id: string; category: string; label: string; url: string };
export type CompanyLinkInput = Omit<CompanyLinkRow, 'id'>;

const COLUMNS = 'id, category, label, url';

/** 등록한 순서대로 돌려준다. 카테고리 묶음은 화면이 한다. */
export async function listCompanyLinks(client: PoolClient): Promise<CompanyLinkRow[]> {
  const { rows } = await client.query<CompanyLinkRow>(`SELECT ${COLUMNS} FROM company_links ORDER BY created_at, id`);
  return rows;
}

export async function createCompanyLink(client: PoolClient, actorId: string, link: CompanyLinkInput): Promise<CompanyLinkRow> {
  const { rows } = await client.query<CompanyLinkRow>(
    `INSERT INTO company_links (category, label, url, updated_by) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [link.category, link.label, link.url, actorId],
  );
  return rows[0]!;
}

/** 권한이 없거나 없는 바로가기면 undefined (RLS). */
export async function updateCompanyLink(client: PoolClient, actorId: string, id: string, link: CompanyLinkInput): Promise<CompanyLinkRow | undefined> {
  const { rows } = await client.query<CompanyLinkRow>(
    `UPDATE company_links SET category = $2, label = $3, url = $4, updated_by = $5, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, link.category, link.label, link.url, actorId],
  );
  return rows[0];
}

/** soft delete. 감사 로그는 DB 함수가 남긴다. */
export async function deleteCompanyLink(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ ok: boolean }>('SELECT soft_delete_company_link($1) AS ok', [id]);
  return rows[0]!.ok;
}
