import { Router } from 'express';
import {
  createTranscription,
  deleteTranscription,
  getStats,
  getTranscriptionById,
  listTranscriptions,
  updateTranscription,
} from '../services/transcriptionService.js';
import { notFound, badRequest } from '../utils/httpError.js';
import {
  normalizeLanguage,
  parseId,
  parsePagination,
  parseSort,
  validateTranscriptionInput,
} from '../utils/validation.js';

const router = Router();
router.get('/', async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const sort = parseSort(req.query);
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  let language;
  if (req.query.language) {
    language = normalizeLanguage(req.query.language);
    if (!language) throw badRequest('Invalid language filter');
  }

  let source;
  if (req.query.source) {
    if (!['live', 'manual'].includes(req.query.source)) throw badRequest('Invalid source filter');
    source = req.query.source;
  }

  const { rows, total } = await listTranscriptions({ search, language, source, limit, offset, sort });

  res.json({
    data: rows,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

router.get('/stats', async (req, res) => {
  res.json({ data: await getStats() });
});

router.get('/:id', async (req, res) => {
  const transcription = await getTranscriptionById(parseId(req.params.id));
  if (!transcription) throw notFound('Transcription not found');
  res.json({ data: transcription });
});

router.post('/', async (req, res) => {
  const data = validateTranscriptionInput(req.body);
  const transcription = await createTranscription({ ...data, source: 'manual' });
  res.status(201).json({ data: transcription });
});

const handleUpdate = async (req, res) => {
  const id = parseId(req.params.id);
  const data = validateTranscriptionInput(req.body, { partial: true });
  const transcription = await updateTranscription(id, data);
  if (!transcription) throw notFound('Transcription not found');
  res.json({ data: transcription });
};

router.put('/:id', handleUpdate);
router.patch('/:id', handleUpdate);

router.delete('/:id', async (req, res) => {
  const deleted = await deleteTranscription(parseId(req.params.id));
  if (!deleted) throw notFound('Transcription not found');
  res.status(204).end();
});

export default router;
