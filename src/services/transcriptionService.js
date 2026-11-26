import { query, withTransaction } from '../db/pool.js';

const COLUMNS = `
  id, title, content, language, detected_language, duration_seconds, source, created_at, updated_at
`;

export const listTranscriptions = async ({ search, language, source, limit, offset, sort }) => {
  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(title ILIKE $${params.length} OR content ILIKE $${params.length})`);
  }
  if (language) {
    params.push(language);
    conditions.push(`language = $${params.length}`);
  }
  if (source) {
    params.push(source);
    conditions.push(`source = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await query(`SELECT COUNT(*)::int AS total FROM transcriptions ${where}`, params);

  const listParams = [...params, limit, offset];
  const { rows } = await query(
    `SELECT ${COLUMNS} FROM transcriptions ${where}
     ORDER BY ${sort.column} ${sort.direction}, id DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams,
  );

  return { rows, total: countResult.rows[0].total };
};

export const getTranscriptionById = async (id) => {
  const { rows } = await query(`SELECT ${COLUMNS} FROM transcriptions WHERE id = $1`, [id]);
  if (rows.length === 0) return null;

  const segments = await query(
    `SELECT id, position, text, start_ms, end_ms, detected_language
     FROM transcription_segments WHERE transcription_id = $1 ORDER BY position ASC`,
    [id],
  );

  return { ...rows[0], segments: segments.rows };
};

export const createTranscription = async ({
  title,
  content,
  language = 'auto',
  detectedLanguage = null,
  durationSeconds = 0,
  source = 'manual',
  segments = [],
}) =>
  withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO transcriptions (title, content, language, detected_language, duration_seconds, source)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${COLUMNS}`,
      [title, content, language, detectedLanguage, durationSeconds, source],
    );
    const transcription = rows[0];

    if (segments.length > 0) {
      const values = [];
      const placeholders = segments.map((segment, index) => {
        const base = index * 6;
        values.push(
          transcription.id,
          index,
          segment.text,
          Math.round(segment.startMs),
          Math.round(segment.endMs),
          segment.detectedLanguage || null,
        );
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`;
      });
      await client.query(
        `INSERT INTO transcription_segments
         (transcription_id, position, text, start_ms, end_ms, detected_language)
         VALUES ${placeholders.join(', ')}`,
        values,
      );
    }

    return transcription;
  });

export const updateTranscription = async (id, data) => {
  const fields = [];
  const params = [];

  for (const [key, value] of Object.entries(data)) {
    params.push(value);
    fields.push(`${key} = $${params.length}`);
  }

  params.push(id);
  const { rows } = await query(
    `UPDATE transcriptions SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING ${COLUMNS}`,
    params,
  );
  return rows[0] || null;
};

export const deleteTranscription = async (id) => {
  const { rowCount } = await query('DELETE FROM transcriptions WHERE id = $1', [id]);
  return rowCount > 0;
};

export const getStats = async () => {
  const { rows } = await query(`
    SELECT
      COUNT(*)::int AS total,
      COALESCE(SUM(duration_seconds), 0)::float AS total_duration_seconds,
      COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7_days,
      COALESCE(SUM(array_length(regexp_split_to_array(NULLIF(trim(content), ''), '\\s+'), 1)), 0)::int AS total_words
    FROM transcriptions
  `);
  return rows[0];
};
