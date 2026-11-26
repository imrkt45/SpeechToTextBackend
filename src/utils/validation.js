import { badRequest } from './httpError.js';

export const SUPPORTED_LANGUAGES = ['auto', 'en', 'hi', 'mr', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur'];

export const normalizeLanguage = (value) => {
  if (value === undefined || value === null || value === '') return 'auto';
  const language = String(value).trim().toLowerCase();
  return SUPPORTED_LANGUAGES.includes(language) ? language : null;
};

export const parseId = (value) => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0 || String(id) !== String(value)) {
    throw badRequest('Invalid transcription id');
  }
  return id;
};

export const parsePagination = (queryParams) => {
  const page = Math.max(1, Number.parseInt(queryParams.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(queryParams.limit, 10) || 10));
  return { page, limit, offset: (page - 1) * limit };
};

const SORTABLE = {
  created_at: 'created_at',
  updated_at: 'updated_at',
  title: 'title',
  duration: 'duration_seconds',
};

export const parseSort = (queryParams) => {
  const column = SORTABLE[queryParams.sortBy] || 'created_at';
  const direction = String(queryParams.order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return { column, direction };
};

export const validateTranscriptionInput = (body, { partial = false } = {}) => {
  const errors = {};
  const data = {};
  const input = body && typeof body === 'object' ? body : {};

  if (input.title !== undefined || !partial) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) errors.title = 'Title is required';
    else if (title.length > 255) errors.title = 'Title must be at most 255 characters';
    else data.title = title;
  }

  if (input.content !== undefined || !partial) {
    if (typeof input.content !== 'string') errors.content = 'Content must be a string';
    else if (input.content.length > 200000) errors.content = 'Content is too long';
    else data.content = input.content.trim();
  }

  if (input.language !== undefined) {
    const language = normalizeLanguage(input.language);
    if (!language) errors.language = `Language must be one of: ${SUPPORTED_LANGUAGES.join(', ')}`;
    else data.language = language;
  } else if (!partial) {
    data.language = 'auto';
  }

  if (Object.keys(errors).length > 0) {
    throw badRequest('Validation failed', errors);
  }

  if (partial && Object.keys(data).length === 0) {
    throw badRequest('Provide at least one of: title, content, language');
  }

  return data;
};
